// «План-факт» месяца (показатель 70 вкладки «Финансы»): план расходов по отчётам и «Платежам», факт — тот же, что в P&L (№60), и «оплачено деньгами».
// Чистые функции без React; «сегодня» передаётся снаружи. Расчёты P&L здесь не повторяются: итоги берутся из finMonth, записи — из monthParts (fin.ts),
// finLines (logic.ts) и статей отчёта (settings/finance.hist). Сумма записей по строкам сверяется с итогом P&L: разница — в поле rest, в «Прочее» не прячется.
// Свои плановые суммы — отдельный документ settings/planfact { [месяц]: { [строка]: сумма } }.
import type { Data, PayItem } from "../../lib/types";
import type { Ctx, FinHist } from "./cost";
import { taxPctOf } from "./cost";
import { finLines, histOf, plConf } from "./logic";
import { finKind, mgrWordsOf, type FinKind } from "./finWords";
import { FIN_FROM, finMonth, HIST_TOL, monthParts, type MonthParts } from "./fin";
import { beCfgOf, beRates, type BeArtRes } from "../plan/beLogic";
import { addM, inRange, isOn, list, matcher, todayTash } from "../pay/logic";
import { masterByPoint } from "../pay/masterLogic";
import { monthEnd, normS } from "./util";

const R = Math.round;

// ---------- строки ----------
/** строки 3–11: из них складываются «Расходы всего» */
export type PfOpKey = "salary" | "rent" | "ads" | "transport" | "service" | "house" | "cargo" | "taxes" | "other";
export type PfKey = "rev" | "cogs" | PfOpKey | "turnover" | "credit" | "mgr";
export type PfRowKey = PfKey | "noarts" | "opex" | "gap" | "before" | "profit";
export const PF_LABEL: Record<PfRowKey, string> = {
  rev: "Выручка", cogs: "Себестоимость", salary: "Зарплаты и выплаты персоналу", rent: "Аренда", ads: "Реклама и врачи", transport: "Такси, доставка, обеды",
  service: "Связь, программы, касса, банк, коммунальные", house: "Хозрасходы и ремонт", cargo: "Карго", taxes: "Налоги и отчисления", other: "Прочее",
  turnover: "Налог с оборота", credit: "Кредит", mgr: "Менеджеру", noarts: "Расходы (без статей)", opex: "Расходы всего", gap: "В отчёте не сходится",
  before: "Прибыль до выплаты менеджеру", profit: "Собственнику",
};
export const PF_OP: PfOpKey[] = ["salary", "rent", "ads", "transport", "service", "house", "cargo", "taxes", "other"];
/** строки, у которых можно задать свою плановую сумму (выручка — в разделе «План»; выплата менеджеру зависит от прибыли — плана у неё нет) */
export const PF_EDIT: PfKey[] = ["cogs", ...PF_OP, "turnover", "credit"];
const isOp = (k: string): k is PfOpKey => (PF_OP as string[]).includes(k);

// ---------- классификатор ----------
/** слово с начала (окончание любое): «такси», «таксисту»; e — слово целиком */
const w = (s: string) => new RegExp("(?:^|[^a-zа-я0-9])(?:" + s + ")"), e = (s: string) => new RegExp("(?:^|[^a-zа-я0-9])(?:" + s + ")(?![a-zа-я0-9])");
/** комиссии и услуги банка: проверяются раньше всего прочего и раньше слов поиска платежей («комиссия за перевод аренды» — банк, а не аренда).
 *  Одного слова «банк» мало: оно бывает в назначении любого платежа. Одного «комиссия» тоже: «комиссия продавцу» — зарплата */
const STAFF = "(?:продавц|сотрудник|персонал)", BANK = "(?:банк|эквайр|перевод|обслуж)";
const FEE = w(`комисси(?![а-я]*\\s+${STAFF})(?=.*${BANK})|${BANK}.*комисси(?![а-я]*\\s+${STAFF})|эквайр|обслуживан[а-я]*\\s+(?:[а-я]+\\s+)?счет(?!чик)|выпуск[а-я]*\\s+(?:[а-я]+\\s+)?карт(?!он|ин)|подключ[а-я]*\\s+(?:[а-я]+\\s+)?касс(?!ир)`);
/** Слова названий расходов → группа. Одна таблица на всё: при совпадении нескольких групп — первая по порядку. Название приводится к нижнему регистру, «ё» → «е».
 *  Имён людей и названий контрагентов здесь быть не должно: зарплатные строки с именем узнаются по словам поиска платежа (settings «Платежей»), см. pfGroup.
 *  Порядок: выплаты врачам (до налогов: «отчисления врачам») → комиссии (до аренды) → налоги («НДФЛ с аренды», «налог на зарплату») → зарплата → аренда →
 *  коммунальные (до транспорта: «холодная вода») → реклама → транспорт и обеды → связь и свет → хозрасходы → карго → слабые слова зарплаты («аванс», «доплата»,
 *  «мастер»: решают, только когда ничего точнее нет — «аванс за рекламу» — реклама, «стол для оптометриста» — хозрасходы; «доплата за …» — покупка) */
const PF_WORDS: { g: PfOpKey; re: RegExp[]; weak?: boolean }[] = [
  { g: "ads", re: [w("(?:бонус|отчислен|выплат|аванс)[а-я]*\\s+(?:врач|доктор|окулист)|(?:врачам|докторам|окулистам)\\s+за(?![а-я])")] },
  { g: "service", re: [FEE] },
  { g: "taxes", re: [w("налог|ндфл|инпс|пенсионн|отчислени|соцстрах|соцотчисл|соцналог|соц\\.?\\s*(?:налог|страх|отчисл|взнос)|социальн[а-я]*\\s+(?:налог|страх|отчисл|взнос)|soliq"), e("ндс|соц(?!\\.?\\s*сет)")] },
  { g: "salary", re: [w("зарплат|заработн|оклад|(?:бонус|процент|комисси)[а-я]*\\s+" + STAFF + "|oylik|ish\\s*haq"), e("заплат[ауы]|зп|з\\s?/\\s?п|з\\.\\s?п\\.?|преми[яию]|kpi|кпи")] },
  { g: "rent", re: [w("аренд|ijara|arenda|ижара")] },
  { g: "service", re: [w("коммунал")] },
  { g: "ads", re: [w("реклам|реклащ|reklam|таргет|блогер|маркетинг|соц\\.?\\s*сет|социальн[а-я]*\\s+сет|инстаграм|instagram|баннер|вывеск|листовк|наклейк|пригласит|диктор|шоколад|яндекс[\\s.]*директ"), e("smm|смм")] },
  { g: "transport", re: [w("такси|taksi|taxi|яндекс|достав|yetkaz|курьер|бензин|проезд|перевоз|поездк|поедк|й[ўу]лкира|yo.?lkira|обед|питани[а-я]*\\s+(?:для\\s+)?(?:сотрудник|персонал|продавц)|питьев|coffee"), e("кофе|вод[ауы]|водой|suv|еда|еду|дорог[ауие]")] },
  { g: "service", re: [w("интернет|телефон|мобильн|billz|биллз|терминал|фискальн|водоснаб|водоканал|канализац|электросет|электроэнерг|эл\\.?\\s*энерг|электричеств|elektr|отоплен|подписк|хостинг|программ|мусор|услуг[аи]?\\s+связи"), e("связь|ккм|свет[ауо]?м?|svet|газ|жэк|жкх|домен|сервер")] },
  { g: "house", re: [w("хоз(?!яин|яев|яйк)|ремонт|уборк|уборщ|моющ|салфет|стакан|мебел|витрин|экран|моноблок|кондиционер|украшен|декор|краск|красок|покраск|канц|светильник|лампоч|инструмент|сантехн|стройматер|столик|столешн"), e("стол(?:а|у|ы|ом|ов)?|электрик(?:а|у|и|ом|ов|ам)?|санки|санок|3[dд]")] },
  { g: "cargo", re: [w("карго|cargo")] },
  { g: "salary", weak: true, re: [w("аванс|avans|доплат(?![а-я]*[^а-яa-z0-9]+за(?![а-я]))|персонал|сотрудник|продавц|оптометрист|мас\\."), e("мастер(?:а|у|ом|ов)?")] },
];
/** группа по таблице слов; null — слов не нашлось; strong — без слабых слов */
function wordGroup(name: string, strong = false): PfOpKey | null {
  const n = normS(name);
  for (const x of PF_WORDS) if (!(strong && x.weak) && x.re.some((r) => r.test(n))) return x.g;
  return null;
}
/** группа по категории платежа: «Сервисы» с налогом в названии — налоги; «Прочее» и «Долги» ничего не говорят — решают слова */
function catGroup(name: string, cat?: string): PfKey | null {
  if (cat === "salary" || cat === "rent" || cat === "credit") return cat;
  if (cat === "tax") return "taxes";
  if (cat === "utility") return "service";
  if (cat === "service") return wordGroup(name) === "taxes" ? "taxes" : "service";
  return null;
}
/** Группа расхода по названию: 1) класс finKind (менеджер, карго, налог с оборота, кредит: «аванс менеджеру» — не зарплата, «доставка из Китая» — карго);
 *  2) комиссия банка; 3) категория платежа cat, чьи слова поиска нашлись в названии; 4) таблица слов; неизвестное и пустое — «Прочее» */
export function pfGroup(name: string, opts: { cls?: FinKind; cat?: string } = {}): PfKey {
  const cls = opts.cls ?? finKind(name, "", "current");
  if (cls === "mgr" || cls === "cargo" || cls === "credit") return cls;
  if (cls === "tax") return "turnover";
  if (FEE.test(normS(name))) return "service";
  return catGroup(name, opts.cat) ?? wordGroup(name) ?? "other";
}
/** то же внутри операционных расходов (строки 3–11): менеджер, кредит и налог с оборота здесь — не свои строки, а статья расходов */
function opGroup(name: string, opts: { cls?: FinKind; cat?: string }): PfOpKey {
  const g = pfGroup(name, opts);
  return isOp(g) ? g : g === "turnover" ? "taxes" : wordGroup(name, true) ?? "other";
}
/** категория платежа, чьи слова поиска есть в названии (так имена сотрудников остаются в данных, а не в коде): сначала действующие в месяце, потом остальные */
function matchCat(d: Data, M: string): (name: string) => string | undefined {
  const live = (it: PayItem) => isOn(it) && inRange(it, M);
  const cs = list(d).map((it) => ({ it, has: matcher(it) })).filter((x) => x.has && x.it.cat !== "other" && x.it.cat !== "debt").sort((a, b) => +live(b.it) - +live(a.it));
  return (name) => { const x = cs.find(({ has }) => has!(name)); return x && (x.it.cat === "service" && wordGroup(x.it.name) === "taxes" ? "tax" : x.it.cat); };
}

// ---------- свои плановые суммы (settings/planfact) ----------
export type PfOwn = Partial<Record<PfKey, number>>;
export const PF_MAX = 1e10;
const okOwn = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= PF_MAX;
/** свои суммы месяца из settings/planfact; неизвестные строки и битые числа пропускаются */
export function pfOwnOf(raw: unknown, M: string): PfOwn {
  const m = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[M] : null, out: PfOwn = {};
  if (m && typeof m === "object") for (const k of PF_EDIT) { const v = (m as Record<string, unknown>)[k]; if (okOwn(v)) out[k] = v; }
  return out;
}
/** Документ для записи: на свежепрочитанный raw накладываются только изменённые строки ch месяца M (число — своя сумма, null — убрать), остальные строки
 *  и месяцы остаются как в базе: правка другой строки из второй вкладки не теряется. Нет своих сумм — месяц убирается. errors — что не так с числами */
export function pfMerge(raw: unknown, M: string, ch: Partial<Record<PfKey, number | null>>): { doc: Record<string, unknown>; errors: string[] } {
  const doc: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}, own = pfOwnOf(raw, M), errors: string[] = [];
  for (const k of PF_EDIT) {
    const v = ch[k]; if (v === undefined) continue;
    if (v === null) delete own[k]; else if (!okOwn(v)) errors.push(`${PF_LABEL[k]}: целое число от 0 до 10 000 000 000`); else own[k] = v;
  }
  if (Object.keys(own).length) doc[M] = own; else delete doc[M];
  return { doc, errors };
}
export const PF_ERR = { num: "Впишите сумму цифрами целиком, например 1\u00a0500\u00a0000", max: "не больше 10 млрд" };
/** сумма из поля формы: цифры и пробелы (любые, и неразрывные); копейки в конце («5 000 000,00») отбрасываются, только когда целая часть не короче
 *  4 цифр: «1,5» — это, скорее всего, полтора миллиона, а не один сум; пусто — null (считать самой); «1,5», буквы, минус, «млн», «1e5» — err */
export function pfParse(s: string): { v: number | null; err?: string } {
  const t = String(s ?? "").replace(/\s/g, ""); if (!t) return { v: null };
  const m = /^(\d+)$/.exec(t) || /^([1-9]\d{3,})[.,]\d{1,2}$/.exec(t); if (!m) return { v: null, err: PF_ERR.num };
  const v = Number(m[1]); return v > PF_MAX ? { v: null, err: PF_ERR.max } : { v };
}

// ---------- результат ----------
/** запись, из которой сложилась сумма: pay — начисление из «Платежей» (за весь месяц сразу); part — часть строки «Зарплаты» */
export interface PfItem { n: string; a: number; d?: string; s?: string; pay?: boolean; part?: string }
export type PfTone = "plus" | "minus" | null;
export interface PfRow {
  key: PfRowKey; label: string;
  /** план месяца (своя сумма важнее расчёта); auto — расчёт без своей суммы; parts — из чего план; null — плана нет;
   *  ref — справочно: сколько по этой строке в отчётах в среднем (оклады и аренда: план по ним берётся из «Платежей», не из отчётов) */
  plan: number | null; auto: number | null; own: boolean; parts: { n: string; a: number }[]; ref?: number;
  /** состав среднего по отчётам: сумма строки и её статьи в каждом отчёте */
  avg?: PfAvg[];
  /** сервисы и налоги: план — большее из двух, начислений «Платежей» (pay) и среднего по отчётам (avg); took — что взято */
  pick?: PfPick;
  /** себестоимость и налог с оборота зависят от выручки: сравниваются долей от неё, а не суммой */
  shares?: { plan: number; fact: number };
  /** идущий месяц: план × доля прошедших рабочих дней; null — месяц закрыт или строка разовая (once: оклады, аренда, сервисы и кредит начислены сразу за месяц;
   *  до конца месяца у неё красится только перерасход против полного плана) */
  planToday: number | null; once: boolean;
  /** факт «по месяцу», как в P&L; null — считать не из чего; forecast — прогноз до конца месяца (выручка и итоги: начисления за весь месяц
   *  против неполной выручки дали бы ложный убыток, поэтому итоги идущего месяца сравниваются с планом по прогнозу) */
  fact: number | null; forecast: number | null;
  /** оплачено деньгами в месяце (null — у строки такого понятия нет) */
  paid: number | null;
  /** факт − план (у равномерных строк идущего месяца — минус план на сегодня, у строк с shares — минус плановая доля от фактической выручки);
   *  pct — доля от того же плана; times — вместо процента «в N раз» (отклонение больше 200 % или план мельче 1 % расходов);
   *  tone — «плюс» хорошо, «минус» плохо, null — нейтрально, и тогда why — почему без цвета */
  diff: number | null; pct: number | null; times: number | null; tone: PfTone; why?: string;
  note?: string; items: PfItem[]; paidItems: PfItem[];
}
export interface PfPick { pay: number; avg: number; took: "pay" | "avg" }
/** строка в одном отчёте среднего: месяц, сумма и статьи */
export interface PfAvg { M: string; a: number; l: PfItem[] }
export interface PlanFact {
  M: string; live: boolean; mode: "hist" | "month" | "none";
  /** rows — строки без итогов; before — «Прибыль до выплаты менеджеру» (её и сравниваем), profit — «Собственнику», как в P&L; table — всё по порядку показа */
  rows: PfRow[]; opex: PfRow; before: PfRow; profit: PfRow; table: PfRow[];
  /** «Расходы всего» по P&L − сумма записей по строкам: 0 с точностью до округления (HIST_TOL); больше — показывается строкой под таблицей */
  rest: number;
  /** то же у «Оплачено деньгами»: расходы «по деньгам» (№60) − сумма строк; null — расчёта по деньгам нет */
  paidRest: number | null;
  /** доля прошедших рабочих дней (с сегодняшним) и сами дни; у закрытого месяца — 1 */
  share: number; elapsed: number; work: number;
  /** payPlan — оклады, аренда и кредит плана взяты из «Платежей» (зарплаты месяца ведутся по сотрудникам), сервисы и налоги — большее из «Платежей» и
   *  среднего; иначе — всё среднее по отчётам */
  payPlan: boolean;
  /** отчёты, из которых взято среднее (по возрастанию); planRev — плановая выручка; ownN — своих сумм; closed — закрытые точки, чьи расходы есть в среднем */
  base: string[]; planRev: number | null; ownN: number; closed: string[];
}

// ---------- отчёт месяца по строкам ----------
/** статьи отчёта без процентов по кредиту: при credit.inOpex проценты сидят статьёй внутри расходов — её сумма уходит в «Кредит» (interest).
 *  Статья ищется по слову; не нашлась — по совпадению суммы, и это помечается: так можно забрать чужую статью */
function histItems(h: FinHist): { l: PfItem[]; interest: PfItem | null } {
  const l: PfItem[] = h.opexArts.map((x) => ({ n: x.n, a: x.a, s: "по отчёту" })), i = h.credit && h.credit.inOpex ? h.credit.interest : 0;
  if (!(i > 0) || !l.length) return { l, interest: null };
  const word = (x: PfItem) => /кредит|процент/i.test(x.n), same = (x: PfItem) => Math.abs(x.a - i) <= HIST_TOL;
  const k = [l.findIndex((x) => word(x) && same(x)), l.findIndex((x) => word(x) && x.a >= i), l.findIndex(same)].find((x) => x >= 0);
  if (k == null) return { l, interest: null };
  const interest = { n: l[k].n, a: i, s: word(l[k]) ? "статья расходов отчёта" : "статья расходов отчёта — найдена по совпадению суммы, а не по названию: проверьте" };
  if (same(l[k])) l.splice(k, 1); else l[k] = { ...l[k], n: l[k].n + " (без процентов)", a: l[k].a - i };
  return { l, interest };
}
/** расходы отчёта без процентов — как шаг «Расходы» в №60 */
const histOp = (h: FinHist) => h.opex - (h.credit && h.credit.inOpex ? h.credit.interest : 0);
type Groups = Record<PfOpKey, PfItem[]>;
const emptyGroups = (): Groups => Object.fromEntries(PF_OP.map((k) => [k, []])) as unknown as Groups;
const sumI = (l: PfItem[]) => l.reduce((a, x) => a + x.a, 0);
/** статьи отчёта месяца, разложенные по строкам 3–11 */
function histGroups(c: Ctx, M: string, h: FinHist): Groups {
  const g = emptyGroups(), cat = matchCat(c.d, M), mw = mgrWordsOf(c.finCfg);
  for (const x of histItems(h).l) g[opGroup(x.n, { cls: finKind(x.n, "", "current", mw), cat: cat(x.n) })].push(x);
  return g;
}

// ---------- факт месяца без отчёта ----------
/** группа ручной суммы статьи «Окупаемости» (settings/breakeven): записей у неё нет, статья говорит сама */
const ART_G: Record<string, PfOpKey> = { salary: "salary", rent: "rent", utility: "service", service: "service", other: "other" };
/** начисления «Платежей» месяца (точки и «Общее», ручные суммы «Окупаемости») по строкам 3–11: они и в факте, и — оклады, аренда, сервисы — в плане */
function payGroups(d: Data, P: MonthParts): Groups {
  const g = emptyGroups();
  const arts = (l: BeArtRes[], where: string) => {
    for (const a of l) {
      if (a.key === "day" || a.key === "credit") continue;
      if (a.manual) { if (a.value) { const k = ART_G[a.key]; g[k].push({ n: `${a.name} · ${where}: ручная сумма`, a: a.value, s: "ручная сумма «Окупаемости»", pay: true, ...(k === "salary" ? { part: "оклады" } : {}) }); } continue; }
      for (const r of a.rows) {
        const it = r.id ? d.items[r.id] : undefined, k = catGroup(r.name, it?.cat), k2 = k && isOp(k) ? k : wordGroup(r.name) ?? "other";
        g[k2].push({ n: r.name, a: r.a, s: "платёж · " + where, pay: true, ...(k2 === "salary" ? { part: "оклады" } : {}) });
      }
    }
  };
  if (P.be) { for (const p of P.pts) arts(P.be.points[p].arts, p); arts(P.be.common.arts, "Общее"); }
  return g;
}
/** записи расходов месяца по строкам 3–11: платежи точек и общие, штрафы и надбавки, расходы дня, прочие (Общее), бонусы и работа мастера */
function monthGroups(c: Ctx, M: string, P: MonthParts, x: { fines: number; raises: number; bonus: number; master: number }): Groups {
  const d = c.d, g = payGroups(d, P), cat = matchCat(d, M);
  if (x.raises) g.salary.push({ n: "Надбавки к окладам", a: x.raises, pay: true, part: "надбавки и штрафы" });
  if (x.fines) g.salary.push({ n: "Штрафы", a: x.fines, pay: true, part: "надбавки и штрафы" });
  if (x.bonus) g.salary.push({ n: "Бонусы продавцам", a: x.bonus, part: "бонусы" });
  if (x.master) g.salary.push({ n: "Мастеру за работу", a: x.master, part: "мастер" });
  const op = (n: string) => { const cls = finKind(n, "", "current"); return opGroup(n, { cls: cls === "cargo" ? "cargo" : "op", cat: cat(n) }); };
  for (const r of P.day) g[op(r.n)].push({ n: r.n, a: r.a, d: r.d, s: "расход дня · " + r.p });
  for (const r of P.other) g[op(r.n)].push({ n: r.n, a: r.a, d: r.d, s: "прочие (Общее)" });
  return g;
}

// ---------- план ----------
/** месяцы с отчётом до M, последние три (по возрастанию); arts — только отчёты со статьями расходов */
function baseMonths(c: Ctx, M: string, today: string, arts: boolean): string[] {
  return Object.keys(c.hist).filter((m) => m < M && histOf(c, m, today) && (!arts || c.hist[m].opexArts.length > 0)).sort().slice(-3);
}
/** работа мастера в плане: среднее последних (до трёх) месяцев до M, где она была; не было — 0 */
function masterPlan(d: Data, M: string, today: string): number {
  const xs: number[] = [];
  for (let m = addM(M, -1); m >= FIN_FROM && xs.length < 3; m = addM(m, -1)) { const a = R(Object.values(masterByPoint(d, m, today)).reduce((s, x) => s + x, 0)); if (a > 0) xs.push(a); }
  return xs.length ? R(xs.reduce((a, x) => a + x, 0) / xs.length) : 0;
}
const artsSum = (P: MonthParts, key: string) => (P.be ? P.pts.reduce((a, p) => a + (P.be!.points[p].arts.find((x) => x.key === key)?.value || 0), 0) + (P.be.common.arts.find((x) => x.key === key)?.value || 0) : 0);
/** зарплаты месяца ведутся по сотрудникам: в «Платежах» действует хотя бы одна строка зарплаты с точкой. Раньше так не велось, и нынешние «Платежи»
 *  прошлых месяцев не описывают (аренда и оклады были другими) */
const byStaff = (d: Data, M: string) => list(d).some((it) => { const p = String(it.point || "").trim(); return isOn(it) && inRange(it, M) && it.kind === "fixed" && it.cat === "salary" && !!p && p !== "Общее"; });
interface PlanCell { a: number | null; parts?: { n: string; a: number }[]; note?: string; ref?: number; avg?: PfAvg[]; pick?: PfPick }
/** пояснение к плану 0 по кредиту: без нуля пропал бы и план прибыли */
export const PF_NO_CREDIT = "кредита в плане нет";
type PlanKey = Exclude<PfKey, "rev" | "mgr">;
/** расчётный план строк 2–13 (без своих сумм): среднее по отчётам; оклады, аренда и кредит — начисления месяца из «Платежей», если зарплаты месяца
 *  ведутся по сотрудникам (byStaff), иначе тоже среднее; сервисы и налоги — большее из двух: в «Платежах» нет комиссий и разовых услуг, а в отчётах — новых
 *  платежей; нет ни одного отчёта — плана нет */
function planOf(c: Ctx, M: string, today: string, P: MonthParts, planRev: number | null): { cells: Record<PlanKey, PlanCell>; base: string[]; payPlan: boolean } {
  const bm = baseMonths(c, M, today, true), any = bm.length ? bm : baseMonths(c, M, today, false), hs = any.map((m) => c.hist[m]);
  const cells = Object.fromEntries(PF_EDIT.map((k) => [k, { a: null }])) as unknown as Record<PlanKey, PlanCell>;
  if (!any.length) return { cells, base: [], payPlan: false };
  const avg = (f: (h: FinHist) => number) => R(hs.reduce((a, h) => a + f(h), 0) / hs.length);
  // себестоимость: доля в выручке тех же отчётов × плановая выручка; нет плана выручки — среднее в сумах
  // отчёт, чья выручка округлилась в 0, в долю не берётся — иначе деление на ноль
  const sh = hs.filter((h) => h.rev > 0), rv = sh.reduce((a, h) => a + h.rev, 0), cg = sh.reduce((a, h) => a + h.cogs, 0);
  cells.cogs = planRev != null && rv > 0 ? { a: R((planRev * cg) / rv), note: `${Math.round((cg / rv) * 100)} % плановой выручки, как в отчётах` } : { a: avg((h) => h.cogs), note: planRev == null ? "среднее по отчётам: плана выручки нет" : "среднее по отчётам: выручки в них нет" };
  const mean = (l: PfAvg[]): PlanCell => (l.length ? { a: R(l.reduce((a, x) => a + x.a, 0) / l.length), avg: l } : { a: null });
  const gs = bm.map((m) => ({ M: m, g: histGroups(c, m, c.hist[m]) }));
  const M3 = Object.fromEntries(PF_OP.map((k) => [k, mean(gs.map((x) => ({ M: x.M, a: sumI(x.g[k]), l: x.g[k].slice().sort((a, b) => b.a - a.a) })))])) as unknown as Record<PfOpKey, PlanCell>;
  for (const k of PF_OP) cells[k] = M3[k];
  const payPlan = !!P.be && byStaff(c.d, M);
  if (payPlan) {
    const ref = (k: PfOpKey): Partial<PlanCell> => (M3[k].a != null ? { ref: M3[k].a!, avg: M3[k].avg } : {});
    const sal = artsSum(P, "salary"), ms = masterPlan(c.d, M, today), bp = beRates(c.d, beCfgOf(c.d)).rates.bonus, bonus = planRev == null ? null : R((planRev * bp) / 100);
    const parts = [{ n: "оклады из «Платежей»", a: sal }, ...(bonus ? [{ n: `бонусы ${String(bp).replace(".", ",")} % плановой выручки`, a: bonus }] : []), ...(ms ? [{ n: "мастеру за работу", a: ms }] : [])];
    cells.salary = { a: sal + (bonus || 0) + ms, parts, note: bonus == null ? "без бонусов: плана выручки нет" : undefined, ...ref("salary") };
    cells.rent = { a: artsSum(P, "rent"), parts: [{ n: "аренда из «Платежей»", a: artsSum(P, "rent") }], ...ref("rent") };
    const pg = payGroups(c.d, P);
    for (const [k, n] of [["service", "сервисы и коммунальные из «Платежей»"], ["taxes", "налоги и отчисления из «Платежей»"]] as const) {
      const a = R(sumI(pg[k])), m = M3[k].a;
      if (!(a > 0)) continue; // в «Платежах» такого нет — остаётся среднее
      const pick: PfPick | undefined = m == null ? undefined : { pay: a, avg: m, took: a >= m ? "pay" : "avg" };
      cells[k] = pick?.took === "avg" ? { ...M3[k], pick } : { a, ...(pick ? { pick } : { parts: [{ n, a }] }), ...ref(k) };
    }
    cells.credit = P.credit ? { a: P.credit, note: "платёж месяца из «Платежей», как в P&L" } : { a: 0, note: PF_NO_CREDIT };
  } else {
    cells.credit = mean(bm.flatMap((m) => { const h = c.hist[m]; return h.credit ? [{ M: m, a: h.credit.interest, l: [histItems(h).interest ?? { n: "Проценты по кредиту", a: h.credit.interest, s: "по отчёту" }] }] : []; }));
    if (cells.credit.a == null && !P.credit) cells.credit = { a: 0, note: PF_NO_CREDIT };
  }
  const tp = taxPctOf(c.finCfg);
  cells.turnover = c.taxBase !== "all" ? { a: avg((h) => h.tax), note: "среднее по отчётам: налог считается не со всей выручки" } : planRev == null ? { a: null, note: "нет плана выручки" } : { a: R((planRev * tp) / 100), note: `${tp} % плановой выручки` };
  return { cells, base: any, payPlan };
}

/** пояснения к таблице — в подсказку у заголовка блока (значок i); hist — месяц по отчёту, live — месяц идёт */
export const pfInfo = (hist: boolean, live: boolean) => [
  live ? "Факт на сегодня: оклады, аренда, сервисы, налоги и кредит считаются сразу за весь месяц, остальное — по сегодняшний день. Эти статьи красим, только когда они больше плана месяца на 10 % с лишним. Итоги показаны прогнозом на конец месяца, как в P&L «По прогнозу»." : "",
  `«Расходы всего» — строки от зарплат до прочего, без товара, налога с оборота, кредита и менеджера; ${hist ? "равны шагу «Расходы» в P&L «По отчёту»" : "равны сумме шагов P&L «По месяцу»: платежи точек, расходы дня, общие, прочие, бонусы и мастеру"}.`,
  "Себестоимость и налог с оборота зависят от выручки, поэтому сравниваются долей от неё, а не суммой.",
  "Оплачено деньгами — по дате оплаты, вложения исключены; итог сверяется с «Расходами» в P&L «По деньгам», расхождение, если оно есть, показано под таблицей.",
].filter(Boolean).join("\n");

// ---------- отклонение ----------
/** отклонение от плана base: сумма и доля; цвет — расход больше плана на 10 % с лишним — «минус», меньше — «плюс», в пределах 10 % — нейтрально; good — выручка и
 *  прибыль, наоборот. План 0 или прочерк — ни доли, ни цвета; отрицательный факт — только разница, но убыток вместо плановой прибыли — «минус» */
export function pfDiff(fact: number | null, base: number | null, good = false): { diff: number | null; pct: number | null; tone: PfTone } {
  if (fact == null || base == null) return { diff: null, pct: null, tone: null };
  const diff = fact - base;
  if (!(base > 0) || fact < 0) return { diff, pct: null, tone: good && base > 0 ? "minus" : null };
  const up = diff * 10 > base, dn = -diff * 10 > base;
  return { diff, pct: diff / base, tone: up ? (good ? "plus" : "minus") : dn ? (good ? "minus" : "plus") : null };
}

/** процент от мелкой базы ничего не говорит («+1819 %»): отклонение больше 200 % или план мельче 1 % всех плановых расходов — вместо процента
 *  «в N раз» (times), а если разница не кратная — только сумма */
export function pfPct(pct: number | null, plan: number | null, planOpex: number | null): { pct: number | null; times: number | null } {
  if (pct == null || !(Math.abs(pct) > 2 || (plan != null && planOpex != null && plan * 100 < planOpex))) return { pct, times: null };
  const n = 1 + pct; return { pct: null, times: n >= 1.5 && n < 100 ? n : null };
}
/** почему у строки с отклонением нет цвета (по самим числам): убыток, план 0, обычный разброс */
const whyFlat = (fact: number, base: number) => (fact < 0 ? "убыток — процент не считается" : base < 0 ? "в плане убыток — процент не считается" : base === 0 ? "в плане 0" : "в пределах 10 %");

// ---------- месяц целиком ----------
/** «План-факт» месяца M; null — месяц в будущем или раньше сентября 2026 (как finMonth) */
export function planFact(c: Ctx, M: string, today = todayTash()): PlanFact | null {
  const fm = finMonth(c, M, today); if (!fm) return null;
  const h = fm.pl.hist?.h ?? null, mo = fm.pl.month, live = fm.live, P = monthParts(c, M, today);
  const mode: PlanFact["mode"] = h ? "hist" : mo ? "month" : "none", noArts = !!h && !h.opexArts.length;
  const share = live && P.work > 0 ? P.elapsed / P.work : 1, pr = Number(plConf(c, M).total), planRev = isFinite(pr) && pr > 0 ? R(pr) : null;

  // факт
  const x = mo?.cur, op = h ? histOp(h) : x ? x.fixed + x.day + x.common + x.other + x.bonus + x.master : null;
  const g = h ? histGroups(c, M, h) : mo ? monthGroups(c, M, P, { fines: mo.fines, raises: mo.raises, bonus: mo.cur.bonus, master: mo.cur.master }) : emptyGroups();
  const F: Partial<Record<PfRowKey, number | null>> = h
    ? { rev: h.rev, cogs: h.cogs, turnover: h.tax, credit: h.credit ? h.credit.interest : 0, mgr: h.mgr, profit: h.owner }
    : x ? { rev: x.rev, cogs: x.goods, turnover: x.tax, credit: x.credit, mgr: x.mgr, profit: x.net } : {};
  for (const k of PF_OP) F[k] = op == null || noArts ? null : R(sumI(g[k]));
  const rest = op == null || noArts ? 0 : op - PF_OP.reduce((a, k) => a + (F[k] || 0), 0);
  // прогноз идущего месяца — из P&L «по прогнозу»: по нему сравниваются итоги
  const y = live ? mo?.fc ?? null : null, fcOp = y ? y.fixed + y.day + y.common + y.other + y.bonus + y.master : null;
  const gap = h ? h.owner - (h.rev - h.cogs - op! - h.tax - F.credit! - h.mgr) : 0;

  // оплачено деньгами: строки кассы и выписки месяца с классом (вложения и переводы — не расход)
  const L = finLines(c, M, "current", today), cat = matchCat(c.d, M), pg = emptyGroups();
  const it = (l: (typeof L)[number]): PfItem => ({ n: l.n.trim() || "Без названия", a: l.a, d: l.d, s: l.f + (l.b !== "Общее" ? " · " + l.b : "") });
  for (const l of L) if (l.k === "op" || l.k === "cargo") pg[opGroup(l.n, { cls: l.k, cat: cat(l.n) })].push(it(l));
  const byK = (k: string) => L.filter((l) => l.k === k).map(it);
  const paidI: Partial<Record<PfKey, PfItem[]>> = { ...pg, cogs: byK("goods"), turnover: byK("tax"), credit: byK("credit"), mgr: byK("mgr") };
  const paidOp = PF_OP.reduce((a, k) => a + R(sumI(pg[k])), 0);

  // план: своя сумма важнее расчёта; у выплаты менеджеру плана нет — она зависит от прибыли
  const { cells, base, payPlan } = planOf(c, M, today, P, planRev), own = pfOwnOf((c.d.rows.settings || {}).planfact, M);
  const pOf = (k: PfKey) => (k === "rev" ? planRev : k === "mgr" ? null : own[k] ?? cells[k].a);
  // итог плана — только когда план есть у всех его строк: частичная сумма выглядела бы как экономия
  const all = (ks: PfKey[]) => { const v = ks.map(pOf); return v.some((q) => q == null) ? null : (v as number[]).reduce((a, q) => a + q, 0); };
  const planOp = all(PF_OP), planLow = all(["cogs", "turnover", "credit"]), histInt = h ? histItems(h).interest : null;
  const row = (key: PfKey): PfRow => {
    const cell: PlanCell = key === "rev" ? { a: planRev } : key === "mgr" ? { a: null, note: "зависит от прибыли месяца, плана нет" } : cells[key], isOwn = key !== "rev" && key !== "mgr" && own[key] != null, plan = pOf(key);
    const items = isOp(key) && !noArts ? g[key] : key === "credit" && histInt ? [histInt] : [], fact = F[key] ?? null, byShare = key === "cogs" || key === "turnover";
    // разовые строки: начислены из «Платежей» сразу за весь месяц (по происхождению записей), отчисления платятся раз в месяц, менеджеру — считается от прибыли
    const once = key === "salary" || key === "rent" || key === "taxes" || key === "credit" || key === "mgr" || items.some((i) => i.pay);
    const useT = live && !once && !byShare, planToday = useT && plan != null ? R(plan * share) : null, cmp = useT ? planToday : plan;
    // перерасход против полного плана месяца до его конца сам не исчезнет: «минус» и у разовых строк, и когда план на сегодня ещё 0
    const full = pfDiff(fact, plan), over = live && !byShare && key !== "rev" && full.tone === "minus";
    let df = over && !planToday ? full : pfDiff(fact, cmp, key === "rev"), why: string | undefined, shares: PfRow["shares"];
    if (byShare && fact != null && plan != null) {
      // товар и налог идут за выручкой: сравнивается доля. Разница — сколько вышло сверх плановой доли от фактической выручки
      const rv = F.rev ?? 0;
      if (planRev != null && plan > 0 && rv > 0) {
        shares = { plan: plan / planRev, fact: fact / rv };
        const b = R((plan * rv) / planRev);
        df = Math.abs(fact - b) <= 1 ? { diff: 0, pct: 0, tone: null } : pfDiff(fact, b);
        if (df.diff && !df.tone) why = whyFlat(fact, b);
      } else { df = { ...df, pct: null, tone: null }; why = planRev == null ? "нет плана выручки — долю не сравнить" : rv > 0 ? "в плане 0" : "нет выручки — долю не сравнить"; }
    } else if (df.diff && live && isOp(key) && plan! > 0 && !items.length) {
      // идущий месяц, по статье ещё ни одной записи (карго не пришло, ремонта не было) — это не экономия
      df = { diff: null, pct: null, tone: null }; why = "ещё не было";
    } else if (df.diff && planToday != null && isOp(key) && planToday > 0 && fact! >= 0 && fact! * 5 <= planToday) {
      // набралось меньше пятой части плана на сегодня: крупный счёт по статье ещё не пришёл — это не экономия
      df = { diff: null, pct: null, tone: null }; why = "почти не было";
    } else if (df.diff && live && once && !over) { df = { ...df, tone: null }; why = items.some((i) => i.pay) || key === "credit" ? "за весь месяц" : "платится раз в месяц"; }
    else if (df.diff && !df.tone) why = live && !share && plan! > 0 ? "месяц только начался" : whyFlat(fact!, cmp!);
    const notes = [isOwn ? "своя сумма" + (cell.a != null ? "" : ", расчёта нет") : cell.note].filter(Boolean);
    return {
      key, label: PF_LABEL[key], plan, auto: cell.a, own: isOwn, parts: cell.parts || [], planToday, once, fact, forecast: key === "rev" ? y?.rev ?? null : null,
      paid: key === "rev" ? null : R(sumI(paidI[key] || [])), ...df, ...pfPct(df.pct, key === "rev" ? null : plan, planOp), ...(why ? { why } : {}), ...(shares ? { shares } : {}),
      ...(notes.length ? { note: notes.join(", ") } : {}), ...(cell.ref != null ? { ref: cell.ref } : {}), ...(cell.avg ? { avg: cell.avg } : {}), ...(cell.pick ? { pick: cell.pick } : {}),
      items: items.slice().sort((a, b) => Math.abs(b.a) - Math.abs(a.a)), paidItems: (paidI[key] || []).slice().sort((a, b) => b.a - a.a),
    };
  };
  const extra = (key: PfRowKey, v: Partial<PfRow>): PfRow => ({ key, label: PF_LABEL[key], plan: null, auto: null, own: false, parts: [], planToday: null, once: true, fact: null, forecast: null, paid: null, diff: null, pct: null, times: null, tone: null, items: [], paidItems: [], ...v });
  /** итоговая строка: закрытый месяц — факт против плана с цветом; идущий — прогноз месяца против плана, без цвета */
  const total = (key: "opex" | "before", plan: number | null, fact: number | null, fc: number | null, v: Partial<PfRow>): PfRow => {
    const good = key === "before", df = live ? pfDiff(fc, plan, good) : pfDiff(fact, plan, good);
    return extra(key, { plan, fact, forecast: fc, ...df, ...pfPct(df.pct, plan, null), ...(live ? { tone: null, ...(good ? { pct: null, times: null } : {}) } : {}),
      ...(df.diff && (live || !df.tone) ? { why: live ? "прогноз на конец месяца" : whyFlat(fact!, plan!) } : {}), ...v });
  };
  const rows = (["rev", ...PF_EDIT, "mgr"] as PfKey[]).map(row);
  const opex = total("opex", planOp, op, fcOp, { paid: paidOp });
  const before = total("before", planRev == null || planOp == null || planLow == null ? null : planRev - planOp - planLow, F.profit == null ? null : F.profit + (F.mgr || 0), y ? y.net + y.mgr : null, {});
  const profit = extra("profit", { fact: F.profit ?? null, forecast: y ? y.net : null });
  if (noArts) rows.splice(rows.findIndex((r) => r.key === "salary"), 0, extra("noarts", { fact: op, note: "в отчёте этого месяца статей расходов нет" }));
  if (Math.abs(gap) > HIST_TOL) rows.splice(rows.length - 1, 0, extra("gap", { fact: gap, note: "расхождение в самом отчёте: его итог не равен сумме его строк" }));
  const at = rows.findIndex((r) => r.key === "turnover"), table = [...rows.slice(0, at), opex, ...rows.slice(at, -1), before, rows[rows.length - 1], profit];
  const cl = c.d.closed || {}, first = base[0] ? base[0] + "-01" : "";
  return {
    M, live, mode, rows, opex, before, profit, table, rest, paidRest: fm.pl.money ? fm.pl.money.op - paidOp : null, share, elapsed: P.elapsed, work: P.work, payPlan,
    base, planRev, ownN: Object.keys(own).length, closed: first ? c.d.points.filter((p) => cl[p] && cl[p] >= first && cl[p] <= monthEnd(M)) : [],
  };
}
