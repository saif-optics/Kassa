// Окупаемость точек (раздел «План»): сколько точке и сети нужно продать за месяц, чтобы выйти в ноль, из чего это складывается,
// окупается ли точка сейчас и что будет к концу месяца. Чистые функции без React; «сегодня» передаётся снаружи (todayTash).
// Порог точки = постоянные расходы / k, где k — сколько остаётся с сума выручки после товара, налога с оборота и бонуса продавцам.
//   own    — только расходы самой точки (платежи точки + расходы дня);
//   shared — плюс доля общих расходов сети (вариант «без кредита»);
//   full   — плюс кредит: свой кредит точки и доля общего кредита (вариант «с кредитом»).
// Факт и прогноз — те же, что у плана точки (plCalc + plStats, plan/logic.ts), формулы здесь не повторяются.
// Не входят: долги (kind debt, кроме кредита) и разовые платежи (kind plan), налог с оборота платежа auto tax (он в процентах),
// надбавки и штрафы месяца (adj), KPI продавцов (в процентах как бонус), «менеджеру» из настроек «Аналитики».
import type { BeArt, BeCfg, BeManual, BeRates, Data, Entry, PayItem } from "../../lib/types";
import { addM, baseAmount, dueOf, inRange, isOn, list, markOf, matcher, todayTash } from "../pay/logic";
import { isRepay } from "../sales/debts";
import type { SaleX } from "../sales/logic";
import { entKey, finKind, invMatchOf, isOpKind, mgrWordsData } from "../analytics/finWords";
import { monthEnd, plCalc, planEnv, plPoints, plStats, sumOf } from "./logic";

// ---------- статьи и настройки ----------
export const BE_DEFAULT_RATES: BeRates = { cogs: 26, tax: 4, bonus: 3.5 };
export const BE_RATE_MAX = 90, BE_RATES_SUM_MAX = 95, BE_SUM_MAX = 1e10;
/** статьи расходов точки в порядке показа; у общих расходов сети — те же без «Расходов дня» */
export const BE_ARTS: { key: Exclude<BeArt, "credit">; name: string }[] = [
  { key: "salary", name: "Оклады" },
  { key: "rent", name: "Аренда" },
  { key: "utility", name: "Свет и коммунальные" },
  { key: "service", name: "Сервисы и налоги с ФОТ" },
  { key: "other", name: "Прочее" },
  { key: "day", name: "Расходы дня (доставка, реклама, мелочи)" },
];
export const BE_COMMON_ARTS = BE_ARTS.filter((a) => a.key !== "day");
export const BE_CREDIT_NAME = "Кредит";
export const beArtName = (k: BeArt) => (k === "credit" ? BE_CREDIT_NAME : BE_ARTS.find((a) => a.key === k)?.name || k);
/** категория платежа → статья (tax — налоги с ФОТ и прочие постоянные налоги; налог с оборота auto tax сюда не попадает) */
const ART_OF: Record<string, Exclude<BeArt, "day" | "credit">> = { salary: "salary", rent: "rent", utility: "utility", service: "service", tax: "service", other: "other" };
const POINT_KEYS: BeArt[] = ["salary", "rent", "utility", "service", "other", "day", "credit"];
const COMMON_KEYS: BeArt[] = ["salary", "rent", "utility", "service", "other"];
const COMMON = "Общее";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const okSum = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= BE_SUM_MAX;
const okPct = (v: unknown): v is number => typeof v === "number" && isFinite(v) && v >= 0 && v <= BE_RATE_MAX;
const readManual = (v: unknown, keys: BeArt[]): BeManual => {
  const out: BeManual = {};
  if (isObj(v)) for (const k of keys) if (okSum(v[k])) out[k] = v[k] as number;
  return out;
};

/** settings/breakeven из базы → настройки; битые поля пропускаются (расчёт не ломается); нет документа — null */
export function readBeCfg(raw: unknown): BeCfg | null {
  if (!isObj(raw)) return null;
  const rates: Partial<BeRates> = {};
  if (isObj(raw.rates)) (["cogs", "tax", "bonus"] as const).forEach((k) => { const v = (raw.rates as Record<string, unknown>)[k]; if (okPct(v)) rates[k] = v; });
  const points: BeCfg["points"] = {};
  if (isObj(raw.points)) for (const [p, v] of Object.entries(raw.points)) if (p && isObj(v)) points[p] = { manual: readManual(v.manual, POINT_KEYS) };
  const cm = isObj(raw.credit) ? raw.credit.manual : null;
  const cfg: BeCfg = {
    rates, alloc: raw.alloc === "equal" ? "equal" : "revenue", points,
    common: { manual: readManual(isObj(raw.common) ? raw.common.manual : null, COMMON_KEYS) },
    credit: { manual: okSum(cm) ? cm : null },
  };
  if (typeof raw.updatedAt === "number") cfg.updatedAt = raw.updatedAt;
  return cfg;
}
const cfgCache = new WeakMap<Data, BeCfg | null>();
/** settings/breakeven из данных (null — не настроено: всё автоматически, проценты по умолчанию) */
export function beCfgOf(d: Data): BeCfg | null {
  if (cfgCache.has(d)) return cfgCache.get(d)!;
  const c = readBeCfg(d.rows?.settings?.breakeven); cfgCache.set(d, c); return c;
}

export type BeRateSrc = "cfg" | "finance" | "default";
/** проценты по умолчанию: налог — из настроек «Аналитики» (settings/finance.taxPct), если он там задан, иначе 4 */
export function beDefaultRates(d: Data): { rates: BeRates; src: Record<keyof BeRates, BeRateSrc> } {
  const tp = (d.rows?.settings?.finance as { taxPct?: unknown } | undefined)?.taxPct;
  const fin = okPct(tp) && tp > 0;
  return { rates: { ...BE_DEFAULT_RATES, tax: fin ? tp : BE_DEFAULT_RATES.tax }, src: { cogs: "default", tax: fin ? "finance" : "default", bonus: "default" } };
}
/** действующие проценты и k = 1 − (товар + налог + бонус) / 100; сумма процентов ≥ 95 — все по умолчанию */
export function beRates(d: Data, cfg: BeCfg | null) {
  const def = beDefaultRates(d), rates: BeRates = { ...def.rates }, src = { ...def.src };
  (["cogs", "tax", "bonus"] as const).forEach((k) => { const v = cfg?.rates?.[k]; if (okPct(v)) { rates[k] = v; src[k] = "cfg"; } });
  if (rates.cogs + rates.tax + rates.bonus >= BE_RATES_SUM_MAX) return { rates: def.rates, src: def.src, k: kOf(def.rates) };
  return { rates, src, k: kOf(rates) };
}
const kOf = (r: BeRates) => 1 - (r.cogs + r.tax + r.bonus) / 100;

/** проверка перед сохранением (owner/admin): ok и ошибки по-русски; cfg — нормализованный документ для записи.
 *  Пустое поле (null, "", undefined) = «автоматически»; точки не из списка и неизвестные статьи отбрасываются. */
export function validateBeCfg(raw: unknown, points: string[]): { ok: boolean; errors: string[]; cfg: BeCfg | null } {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["Настройки окупаемости: не объект"], cfg: null };
  const empty = (v: unknown) => v == null || v === "";
  const RN: Record<keyof BeRates, string> = { cogs: "Товар", tax: "Налог с оборота", bonus: "Бонус продавцам" };
  const rates: Partial<BeRates> = {};
  const rr = isObj(raw.rates) ? raw.rates : {};
  (["cogs", "tax", "bonus"] as const).forEach((k) => {
    const v = rr[k]; if (empty(v)) return;
    if (!okPct(v)) errors.push(`${RN[k]}: процент от 0 до ${BE_RATE_MAX}`); else rates[k] = v;
  });
  const sum = (["cogs", "tax", "bonus"] as const).reduce((a, k) => a + (rates[k] ?? BE_DEFAULT_RATES[k]), 0);
  if (sum >= BE_RATES_SUM_MAX) errors.push(`Сумма процентов ${String(Math.round(sum * 10) / 10).replace(".", ",")} — должна быть меньше ${BE_RATES_SUM_MAX}`);
  if (raw.alloc != null && raw.alloc !== "revenue" && raw.alloc !== "equal") errors.push("Деление общих: «по выручке» или «поровну»");
  const man = (v: unknown, keys: BeArt[], who: string): BeManual => {
    const out: BeManual = {};
    if (!isObj(v)) return out;
    for (const k of keys) {
      const x = v[k]; if (empty(x)) continue;
      if (!okSum(x)) errors.push(`${who} · ${beArtName(k)}: целое число от 0 до 10 000 000 000`); else out[k] = x;
    }
    return out;
  };
  const pts: BeCfg["points"] = {};
  if (isObj(raw.points)) for (const [p, v] of Object.entries(raw.points)) {
    if (!points.includes(p) || !isObj(v)) continue;
    const m = man(v.manual, POINT_KEYS, p); if (Object.keys(m).length) pts[p] = { manual: m };
  }
  const common = { manual: man(isObj(raw.common) ? raw.common.manual : null, COMMON_KEYS, "Общие") };
  const cm = isObj(raw.credit) ? raw.credit.manual : null;
  if (!empty(cm) && !okSum(cm)) errors.push("Общий кредит: целое число от 0 до 10 000 000 000");
  const cfg: BeCfg = { rates, alloc: raw.alloc === "equal" ? "equal" : "revenue", points: pts, common, credit: { manual: okSum(cm) ? cm : null } };
  if (typeof raw.updatedAt === "number") cfg.updatedAt = raw.updatedAt;
  return { ok: !errors.length, errors, cfg: errors.length ? null : cfg };
}

// ---------- результат ----------
/** строка статьи: платёж (id — id платежа) или название расхода дня (a — в среднем за месяц окна) */
export interface BeRow { name: string; a: number; id?: string; src?: string; local?: boolean; note?: string; point?: string }
/** статья: auto — по «Платежам»/Кассе, value — в расчёте (ручная сумма, если задана); rows — строки для раскрытия
 *  (у «Расходов дня» — топ-3 названий, months — суммы по месяцам окна, медиана которых и есть auto) */
export interface BeArtRes { key: BeArt; name: string; auto: number; value: number; manual?: boolean; rows: BeRow[]; months?: { m: string; a: number }[] }
export type BeVarKey = "full" | "shared";
/** ok — продано не меньше порога; will — пока нет, но по прогнозу к концу месяца выйдет в ноль; no — по прогнозу не выйдет;
 *  null — месяц ещё не начался или порога нет (need = 0). Для прошедшего месяца — только ok/no. */
export type BeStatus = "ok" | "will" | "no" | null;
/** need — нужно продать за месяц; left — сколько ещё до ноля; over — в плюсе на; short — не хватит по прогнозу; ahead — запас по прогнозу */
export interface BeVar { need: number; st: BeStatus; left: number; over: number; short: number; ahead: number; needDay: number; pct: number; fpct: number }
export interface BePoint {
  p: string;
  /** закрыта до начала месяца: в расчёте не участвует, все суммы 0 */
  closed: boolean;
  arts: BeArtRes[];
  /** сумма статей точки (платежи точки + расходы дня) */
  fixed: number;
  /** доля общих расходов сети (сум и %), basis — по чему делили: выручка прошлого месяца, текущего (у точки без прошлого), поровну */
  common: number; commonPct: number; basis: "prev" | "cur" | "equal";
  /** закрыта внутри месяца (последний рабочий день YYYY-MM-DD): свои платежи и расходы дня остаются, доли общих и общего кредита нет */
  closedIn?: string;
  /** кредит точки: свой (статья credit) + доля общего кредита */
  credit: number; creditOwn: BeArtRes; creditShared: number;
  own: number; shared: number; full: number;
  fact: number; forecast: number; fLo: number; fHi: number;
  v: Record<BeVarKey, BeVar>;
  /** расходов точки не найдено (ни платежей, ни расходов дня, ни ручных сумм) */
  empty: boolean;
}
export interface BeNet { fixed: number; common: number; credit: number; own: number; shared: number; full: number; fact: number; forecast: number; fLo: number; fHi: number; v: Record<BeVarKey, BeVar> }
export interface BeMonth {
  on: true;
  M: string; today: string; past: boolean; future: boolean;
  rates: BeRates; rateSrc: Record<keyof BeRates, BeRateSrc>; k: number; alloc: "revenue" | "equal";
  /** точки месяца (без закрытых до его начала), порядок как в списке точек */
  pts: string[];
  /** все точки списка, закрытые — с closed: true */
  points: Record<string, BePoint>;
  common: { arts: BeArtRes[]; total: number };
  /** общий кредит сети (делится как общие); own — сумма своих кредитов точек; total — весь кредит месяца */
  credit: { common: BeArtRes; own: number; total: number };
  /** платежи точек не из списка или закрытых: в расчёт не входят, показываются в настройках с пометкой */
  other: BeRow[];
  /** месяцы окна «Расходов дня» (до трёх последних полных месяцев) */
  dayMonths: string[];
  net: BeNet;
}
export type BeRes = BeMonth | { on: false; M: string };

// ---------- платежи ----------
/** сумма платежа на месяц для порога: своя сумма месяца (mk.plan) как есть; иначе базовая (amount или usd × курс), годовой — / 12.
 *  Годовой платёж со своей суммой месяца не делится на 12: своя сумма месяца — это то, что владелец назначил именно на этот месяц.
 *  Надбавки и штрафы месяца (adj), KPI и работа мастера (settings/master) порог не меняют: плату мастеру вносит клиент внутри цены линз. */
export function beMonthly(d: Data, it: PayItem, M: string): { a: number; note?: string } {
  const mk = markOf(d, it, M);
  if (mk && mk.plan != null) return { a: Math.round(+mk.plan || 0), note: "своя сумма месяца" };
  const b = baseAmount(d, it, M), usd = b.usd ? "в долларах по курсу" : "";
  if (it.freq === "year") return { a: Math.round(b.a / 12), note: ["годовой ÷ 12", usd].filter(Boolean).join(", ") };
  return usd ? { a: b.a, note: usd } : { a: b.a };
}
type PayLine = BeRow & { art: BeArt; where: string };
/** платежи месяца по статьям: where — точка месяца, COMMON или "" (другая/закрытая точка) */
function payLines(d: Data, M: string, pts: string[]): PayLine[] {
  const out: PayLine[] = [];
  for (const it of list(d)) {
    if (!isOn(it) || !inRange(it, M)) continue;
    const credit = it.cat === "credit";
    // кредит — постоянный или долг с платежом в месяц; остальное — только постоянные; разовые и долги не входят
    if (credit ? it.kind === "plan" : it.kind !== "fixed" || it.auto === "tax") continue;
    const art: BeArt | undefined = credit ? "credit" : ART_OF[it.cat];
    if (!art) continue;
    const m = beMonthly(d, it, M); if (!(m.a > 0)) continue;
    const p = String(it.point || "").trim(), where = !p || p === COMMON ? COMMON : pts.includes(p) ? p : "";
    const row: PayLine = { name: it.name, a: m.a, id: it.id, src: it.src, art, where };
    if (it.local) row.local = true;
    const notes = [m.note, where ? "" : d.points.includes(p) ? "точка закрыта" : "точки нет в списке"].filter(Boolean);
    if (notes.length) row.note = notes.join(", ");
    if (!where) row.point = p;
    out.push(row);
  }
  return out;
}

// ---------- расходы дня ----------
/** то, что платится платежами или идёт в себестоимость: зарплаты, авансы, аренда, налоги, заказы и закупки товара */
const BE_STOP = /зарплат|(^|[^а-яё])зп([^а-яё]|$)|з\/п|аванс|оклад|бонус|kpi|кпи|аренд|налог|заказ|закуп|оправ/i;
// слов вложений (мебель, кондиционер, стройка, дизайн…) здесь нет: решение владельца 19.12.2026 — всё, что оплачено из кассы, расход;
// вложения ведутся отдельным списком settings/invest: запись, найденная по списку (та же дата и сумма ±1 сум, invMatchOf), в расходы дня не входит (с 20.12.2026)
// Слова — та же finKind, что у «Прибыли собственнику» в режиме current (K5, 20.12.2026): пропускается всё, что там не расход (товар, переводы
// с обналичкой и инкассацией — но не комиссии и услуги, кредит, налог с оборота, менеджер — и по словам settings/finance.mgr.match); плюс BE_STOP.
// Карго («карго», «из Китая») — расход и здесь, как в «по деньгам» (R5, 20.12.2026: op = op + cargo). Так «по деньгам» и «по месяцу» не расходятся
export const beDaySkipWord = (name: string, tag = "", mgrWords: readonly string[] = []) => !isOpKind(finKind(name, tag, "current", mgrWords)) || BE_STOP.test(String(name || ""));
const entAmt = (e: Entry) => (typeof e.fact === "number" ? e.fact : +(e.amount || 0));
const median = (xs: number[]) => { if (!xs.length) return 0; const s = xs.slice().sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
/** окно «Расходов дня»: три последних полных месяца до M (и до текущего месяца, если M в будущем) */
export const beDayWindow = (M: string, today: string) => { const cm = today.slice(0, 7), last = addM(M <= cm ? M : cm, -1); return [addM(last, -2), addM(last, -1), last]; };
/** записи «Расходов дня» точки P за месяцы ms (правила отбора — в комментарии к dayArt): один отбор для суммы статьи и для «План-факта» (№70) */
export function dayEntries(d: Data, P: string, ms: string[], catch_: (e: Entry, em: string) => boolean): Entry[] {
  const kill = invMatchOf(d).kill, mw = mgrWordsData(d);
  return d.entries.filter((e) => {
    if (e.branch !== P || e.type !== "exp" || e.kind === "bc" || e.cat !== "op" || !e.date) return false;
    const em = e.date.slice(0, 7); if (!ms.includes(em)) return false;
    return !(beDaySkipWord(e.name, e.tag || "", mw) || catch_(e, em) || kill.has(entKey(e)));
  });
}
/** расходы дня точки по месяцам окна: операционные расходы Кассы точки без того, что подхватывает платёж (как hitsOf: слова поиска,
 *  источник не р/с, платёж включён и действует в месяце записи), без зарплат/аренды/налогов/товара по словам;
 *  без записей, найденных по списку вложений settings/invest; у новой точки — только месяцы с её первой записи (продажа или расход). Статья = медиана месяцев. */
export function dayArt(d: Data, P: string, win: string[], catch_: (e: Entry, em: string) => boolean): { auto: number; rows: BeRow[]; months: { m: string; a: number }[] } {
  let first = "";
  for (const e of d.entries) if (e.branch === P && e.date && (!first || e.date < first)) first = e.date;
  for (const s of d.sales) if (s.point === P && s.date && (!first || s.date < first)) first = s.date;
  const ms = first ? win.filter((m) => m >= first.slice(0, 7)) : [];
  const by: Record<string, number> = Object.fromEntries(ms.map((m) => [m, 0])), names = new Map<string, BeRow>();
  for (const e of dayEntries(d, P, ms, catch_)) {
    const a = entAmt(e); by[e.date.slice(0, 7)] += a;
    const key = String(e.name || "").trim().toLowerCase(), o = names.get(key) || { name: String(e.name || "").trim() || "Без названия", a: 0 };
    o.a += a; names.set(key, o);
  }
  const n = ms.length || 1, rows = [...names.values()].sort((a, b) => b.a - a.a).slice(0, 3).map((r) => ({ ...r, a: Math.round(r.a / n), note: "в среднем за месяц" }));
  return { auto: Math.round(median(ms.map((m) => by[m]))), rows, months: ms.map((m) => ({ m, a: Math.round(by[m]) })) };
}

// ---------- деление общих ----------
/** доли в сотых процента (целые, сумма ровно 10 000; остаток — крупнейшей) */
function hundredths(w: Record<string, number>, keys: string[]): Record<string, number> {
  const tot = keys.reduce((a, k) => a + Math.max(0, w[k] || 0), 0), out: Record<string, number> = {};
  if (!keys.length) return out;
  if (!(tot > 0)) { keys.forEach((k) => (out[k] = Math.floor(10000 / keys.length))); }
  else keys.forEach((k) => (out[k] = Math.round((Math.max(0, w[k] || 0) / tot) * 10000)));
  const rest = 10000 - keys.reduce((a, k) => a + out[k], 0), big = keys.reduce((b, k) => (out[k] > out[b] ? k : b), keys[0]);
  out[big] += rest;
  return out;
}
/** сумма по долям в сотых процента: целые суммы, Σ = total (остаток — крупнейшей доле) */
function splitBy(total: number, h: Record<string, number>, keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!keys.length) return out;
  keys.forEach((k) => (out[k] = Math.round((total * h[k]) / 10000)));
  const big = keys.reduce((b, k) => (h[k] > h[b] ? k : b), keys[0]);
  out[big] += total - keys.reduce((a, k) => a + out[k], 0);
  return out;
}
const revenue = (d: Data, P: string, m: string) => sumOf(d.sales.filter((s) => s.point === P && (s.date || "").startsWith(m) && !isRepay(s as SaleX)));

// ---------- месяц ----------
function variant(need: number, fact: number, fc: number, past: boolean, future: boolean, leftDays: number): BeVar {
  const left = Math.max(0, need - fact);
  const st: BeStatus = future || !(need > 0) ? null : fact >= need ? "ok" : past ? "no" : fc >= need ? "will" : "no";
  return { need, st, left, over: Math.max(0, fact - need), short: Math.max(0, need - fc), ahead: Math.max(0, fc - need),
    needDay: past ? 0 : leftDays ? left / leftDays : left, pct: need ? fact / need : 1, fpct: need ? fc / need : 1 };
}
const art = (key: BeArt, auto: number, manual: number | undefined, rows: BeRow[], months?: { m: string; a: number }[]): BeArtRes => {
  const r: BeArtRes = { key, name: beArtName(key), auto, value: manual ?? auto, rows };
  if (manual != null) r.manual = true;
  if (months) r.months = months;
  return r;
};

/** окупаемость месяца M. cfg — settings/breakeven (null — всё автоматически). Без платежей и настроек (ограниченные роли) — { on: false }. */
export function beMonth(d: Data, M: string, cfg: BeCfg | null, today = todayTash()): BeRes {
  const items = d.items || {};
  if (!Object.keys(items).length && !cfg) return { on: false, M };
  const env = planEnv(d, today), K = plCalc(env, M), pts = plPoints(env, M), R = beRates(d, cfg), alloc = cfg?.alloc || "revenue";
  const lines = payLines(d, M, pts), sum = (l: PayLine[]) => l.reduce((a, x) => a + x.a, 0);
  const rowsOf = (l: PayLine[]): BeRow[] => l.map((x) => { const r: BeRow = { ...x }; delete (r as Partial<PayLine>).art; delete (r as Partial<PayLine>).where; return r; }).sort((a, b) => b.a - a.a);

  // кто «подхватывает» расход Кассы — как строки месяца «Платежей» (row → hitsOf): слова поиска, источник не р/с и у платежа есть срок
  // в месяце записи (dueOf: включён, from/to, разовый — только в месяце своей даты, годовой — только в месяце mon)
  const catchers = list(d).filter((it) => isOn(it) && it.src !== "bank").map((it) => ({ it, has: matcher(it) })).filter((x) => !!x.has);
  const catch_ = (e: Entry, em: string) => catchers.some(({ it, has }) => !!dueOf(it, em) && has!(e.name));
  const win = beDayWindow(M, today);

  // общие расходы и общий кредит
  const cl = lines.filter((l) => l.where === COMMON);
  const commonArts = BE_COMMON_ARTS.map(({ key }) => { const l = cl.filter((x) => x.art === key); return art(key, sum(l), cfg?.common.manual[key], rowsOf(l)); });
  const commonTotal = commonArts.reduce((a, x) => a + x.value, 0);
  const ccl = cl.filter((x) => x.art === "credit"), creditCommon = art("credit", sum(ccl), cfg?.credit.manual ?? undefined, rowsOf(ccl));

  // доли общих: по выручке прошлого месяца; точка без неё — по выручке текущего; у всех ноль или «поровну» — поровну.
  // Точка, закрытая внутри месяца (решение владельца 19.12.2026), в деление общих и кредита не входит, её выручка — не в весах;
  // закрыты внутри месяца все точки — делим между всеми, как раньше
  const m1 = M + "-01", mEnd = monthEnd(M), closedIn = (p: string) => { const x = env.closed?.[p]; return x && x >= m1 && x <= mEnd ? x : ""; };
  const open = pts.filter((p) => !closedIn(p)), keys = open.length ? open : pts;
  const pm = addM(M, -1), basis: Record<string, BePoint["basis"]> = {}, w: Record<string, number> = {};
  keys.forEach((p) => {
    if (alloc === "equal") { basis[p] = "equal"; w[p] = 1; return; }
    const a = revenue(d, p, pm), b = a > 0 ? 0 : revenue(d, p, M);
    basis[p] = a > 0 ? "prev" : "cur"; w[p] = a > 0 ? a : b;
  });
  if (alloc !== "equal" && !keys.some((p) => w[p] > 0)) keys.forEach((p) => { basis[p] = "equal"; w[p] = 1; });
  const h = hundredths(w, keys), commonBy = splitBy(commonTotal, h, keys), creditBy = splitBy(creditCommon.value, h, keys);

  const k = R.k, th = (x: number) => Math.round(x / k), leftDays = K.left.length;
  const points: Record<string, BePoint> = {};
  const zeroVar = (): BeVar => ({ need: 0, st: null, left: 0, over: 0, short: 0, ahead: 0, needDay: 0, pct: 1, fpct: 1 });
  for (const p of d.points) {
    const manual = cfg?.points[p]?.manual || {};
    if (!pts.includes(p)) {
      points[p] = { p, closed: true, arts: [], fixed: 0, common: 0, commonPct: 0, basis: "equal", credit: 0, creditOwn: art("credit", 0, undefined, []), creditShared: 0,
        own: 0, shared: 0, full: 0, fact: 0, forecast: 0, fLo: 0, fHi: 0, v: { full: zeroVar(), shared: zeroVar() }, empty: true };
      continue;
    }
    const pl = lines.filter((l) => l.where === p), day = dayArt(d, p, win, catch_);
    const arts = BE_ARTS.map(({ key }) => {
      if (key === "day") return art("day", day.auto, manual.day, day.rows, day.months);
      const l = pl.filter((x) => x.art === key); return art(key, sum(l), manual[key], rowsOf(l));
    });
    const fixed = arts.reduce((a, x) => a + x.value, 0);
    const ocl = pl.filter((x) => x.art === "credit"), creditOwn = art("credit", sum(ocl), manual.credit, rowsOf(ocl));
    const common = commonBy[p] || 0, creditShared = creditBy[p] || 0, credit = creditOwn.value + creditShared;
    const own = th(fixed), shared = th(fixed + common), full = th(fixed + common + credit);
    const l = K.list.filter((s) => s.point === p), fact = sumOf(l), fb = sumOf(l.filter((s) => s.date < K.today));
    const st = plStats(env, full, fact, fb, K.work, K.done, K.left, K.past, p);
    points[p] = {
      p, closed: false, arts, fixed, common, commonPct: (h[p] || 0) / 100, basis: basis[p] || "equal", credit, creditOwn, creditShared, own, shared, full,
      fact, forecast: st.forecast, fLo: st.fLo, fHi: st.fHi,
      v: { full: variant(full, fact, st.forecast, K.past, K.future, leftDays), shared: variant(shared, fact, st.forecast, K.past, K.future, leftDays) },
      empty: fixed === 0 && creditOwn.value === 0,
    };
    if (closedIn(p) && keys !== pts) points[p].closedIn = closedIn(p);
  }
  const act = pts.map((p) => points[p]), S = (f: (x: BePoint) => number) => act.reduce((a, x) => a + f(x), 0);
  const nf = S((x) => x.fact), nfc = S((x) => x.forecast), nShared = S((x) => x.shared), nFull = S((x) => x.full);
  const net: BeNet = {
    fixed: S((x) => x.fixed), common: S((x) => x.common), credit: S((x) => x.credit), own: S((x) => x.own), shared: nShared, full: nFull,
    fact: nf, forecast: nfc, fLo: S((x) => x.fLo), fHi: S((x) => x.fHi),
    v: { full: variant(nFull, nf, nfc, K.past, K.future, leftDays), shared: variant(nShared, nf, nfc, K.past, K.future, leftDays) },
  };
  return {
    on: true, M, today, past: K.past, future: K.future, rates: R.rates, rateSrc: R.src, k, alloc, pts, points,
    common: { arts: commonArts, total: commonTotal },
    credit: { common: creditCommon, own: S((x) => x.creditOwn.value), total: S((x) => x.credit) },
    other: rowsOf(lines.filter((l) => !l.where)), dayMonths: pts.length ? win : [], net,
  };
}

const monthCache = new WeakMap<Data, Map<string, BeRes>>();
/** beMonth по настройкам из данных, один раз на (d, M, сегодня) */
export function beMonthOf(d: Data, M: string, today = todayTash()): BeRes {
  let m = monthCache.get(d);
  if (!m) { m = new Map(); monthCache.set(d, m); }
  const key = M + "|" + today;
  let r = m.get(key);
  if (!r) { r = beMonth(d, M, beCfgOf(d), today); m.set(key, r); }
  return r;
}

/** пороги точек месяца для planBeFrom (plan/logic.ts): вариант «с кредитом» по умолчанию; закрытые и нулевые не входят */
export function beThresholds(res: BeRes, v: BeVarKey = "full"): Record<string, number> {
  const out: Record<string, number> = {};
  if (!res.on) return out;
  for (const p of res.pts) { const x = res.points[p]; const n = v === "full" ? x.full : x.shared; if (n > 0) out[p] = n; }
  return out;
}

/** «Сделать планом месяца»: аргументы для buildPlanDoc (plan/logic.ts) — total = сумма порогов точек варианта,
 *  доли — у ВСЕХ точек списка (закрытые 0) с двумя знаками, сумма ровно 100 (остаток — крупнейшей); be — порог точки (закрытые — "" = убрать).
 *  Вызов: buildPlanDoc(raw, cfg, M, x.totalText, x.shareText, {}, x.beText) */
export function planFromBe(res: BeMonth, v: BeVarKey, d: Data) {
  const by: Record<string, number> = {};
  d.points.forEach((p) => { const x = res.points[p]; by[p] = x && !x.closed ? (v === "full" ? x.full : x.shared) : 0; });
  const total = d.points.reduce((a, p) => a + by[p], 0), h = hundredths(total > 0 ? by : {}, d.points);
  const shares: Record<string, number> = {}, shareText: Record<string, string> = {}, beText: Record<string, string> = {};
  d.points.forEach((p) => {
    shares[p] = total > 0 ? h[p] / 100 : 0;
    shareText[p] = (h[p] / 100).toFixed(2);
    beText[p] = by[p] > 0 ? String(by[p]) : "";
  });
  if (!(total > 0)) d.points.forEach((p) => (shareText[p] = "0"));
  return { total, shares, be: by, totalText: String(total), shareText, beText };
}

/** суммы в млн с одним знаком («57,3 млн»): сумма точек сходится с сетью до десятой; меньше миллиона — в тысячах */
export const fmtM1 = (n: number) => {
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  if (a >= 1e6) return s + (Math.round(a / 1e5) / 10).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " млн";
  if (a >= 1e3) return s + Math.round(a / 1e3) + " тыс";
  return s + Math.round(a);
};
