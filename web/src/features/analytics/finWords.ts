// Слова названий расходов для «Прибыли собственнику» (analytics/logic.ts) и «Окупаемости» (plan/beLogic.ts), класс строки (finKind),
// список вложений settings/invest (readInvest) и сопоставление списка со строками кассы и выписки (invMatchOf).
// Отдельный файл без зависимостей (только типы): так «План» берёт те же слова и то же сопоставление, не подтягивая расчёты «Аналитики».
import type { Data, Entry } from "../../lib/types";

/** прежний признак вложений по словам — только для режима "legacy" ownerProfit (сверка parity с эталоном 29.11.2026).
 *  С 19.12.2026 (решение владельца) всё оплаченное из кассы или со счёта — расход; вложения — только по списку settings/invest. */
export const FIN_INV = /ц1|c1|с1|мебел|кондиционер|строй|дизайн|обналич|корп карт/i;
export const FIN_GOODS = /линз|товар|раствор|капл|аклюдор|микрофибр|авизор|картонн|покупка стола|оптикал|абу сахий/i;
export const FIN_MOVE = /межбанк|сдач|размен|пополнение резерв/i;
/** переводы в режиме current (с 19.12.2026): то же + обналичка (деньги со счёта в кассу — не расход и не вложение).
 *  «Корп. карта» сюда не входит: покупки с корпоративной карты — расходы (решение владельца 19.12.2026). Legacy берёт FIN_MOVE.
 *  С 20.12.2026: + «инкасс» (инкассация наличных на счёт — перевод); «сдач» не ловит сдачу имущества или помещения в аренду
 *  («НДФЛ от сдачи имущества», «сдача имущества в аренду», «от сдачи в аренду имущества», «сдачи помещения» — расход или налог, не размен) */
export const FIN_MOVE_CUR = /межбанк|сдач(?![а-яё]*\s+(?:имуществ|в\s+аренд|помещени))|размен|пополнение резерв|обналич|инкасс/i;
/** комиссия и услуги (банка, инкассации) — расход, даже если в строке слово перевода («комиссия за инкассацию», «плата за межбанк»); только current */
export const FIN_FEE = /комисси|услуг|плата за/i;
/** перевод в режиме current: слово перевода и не комиссия/услуга. Одна проверка для «по деньгам», «по месяцу», окупаемости и №61 */
export const isMoveCur = (name: string) => { const n = String(name || ""); return FIN_MOVE_CUR.test(n) && !FIN_FEE.test(n); };
export const FIN_CREDIT = /кредит/i, FIN_TAX = /налог с оборота|налог на оборот/i, FIN_MGR = /менеджер/i;
/** карго — расход (класс cargo, в «по деньгам» входит в расходы). Legacy — прежнее слово; current (20.12.2026) — «карго» и «из Китая»
 *  («доставка товаров из Китая» — карго, а не товар: проверка карго идёт раньше товара); «Китайская стена», «кафе Китай» — не карго */
export const FIN_CARGO = /китай|карго/i, FIN_CARGO_CUR = /карго|(?:из|за)\s+кита[йя]/i;
/** слово менеджера (settings/finance.mgr.match) засчитывается от 4 знаков: короткое («а», «ли») ловило бы почти любую строку */
export const MGR_MIN = 4;

/** режим расчёта «по деньгам»: current — с 19.12.2026 (вложений по словам и тегу C1 нет: всё оплаченное — расход, вложения — список settings/invest);
 *  legacy — прежние правила (слова FIN_INV и тег C1 → вложения), только для сверки parity с замороженным эталоном */
export type FinMode = "current" | "legacy";
export type FinKind = "credit" | "tax" | "mgr" | "move" | "inv" | "cargo" | "goods" | "op";
/** класс строки расходов по названию и тегу (порядок важен): кредит → налог с оборота → менеджер → перевод → (legacy: вложение по словам и тегу C1)
 *  → карго → товар → операционный. Строки, погашенные списком вложений (invMatchOf), finLines помечает "inv" отдельно — только в current.
 *  current (20.12.2026): mgrWords — слова settings/finance.mgr.match (mgrWordsOf): строка с таким словом — выплата менеджеру; слова короче MGR_MIN
 *  отбрасываются и здесь (если список передан напрямую); переводы — isMoveCur (с инкассацией, без комиссий и услуг); карго и «из Китая» — cargo (расход).
 *  Legacy — как было (сверка parity) */
export function finKind(name: string, tag: string, mode: FinMode, mgrWords: readonly string[] = []): FinKind {
  const n = String(name || ""), cur = mode === "current", low = n.toLowerCase();
  if (FIN_CREDIT.test(n)) return "credit";
  if (FIN_TAX.test(n)) return "tax";
  if (FIN_MGR.test(n) || (cur && mgrWords.some((w) => { const t = typeof w === "string" ? w.trim().toLowerCase() : ""; return t.length >= MGR_MIN && low.includes(t); }))) return "mgr";
  if (cur ? isMoveCur(n) : FIN_MOVE.test(n)) return "move";
  if (!cur && (tag === "C1" || FIN_INV.test(n))) return "inv";
  if ((cur ? FIN_CARGO_CUR : FIN_CARGO).test(n)) return "cargo";
  return FIN_GOODS.test(n) || tag === "Закуп линз" ? "goods" : "op";
}
/** расход «по деньгам» в current: операционный или карго (в ownerProfit op = op + cargo) */
export const isOpKind = (k: FinKind) => k === "op" || k === "cargo";
/** слова выплат менеджеру из settings/finance.mgr.match. Формат: массив строк-подстрок, например ["вымышл", "менеджеру точки"] — строка расходов,
 *  в названии которой есть такая подстрока (без регистра), считается выплатой менеджеру. Не строки, пустые и короче MGR_MIN (4 знака) пропускаются.
 *  Имён в коде нет — только настройка */
export function mgrWordsOf(fin: unknown): string[] {
  const mg = fin && typeof fin === "object" ? (fin as { mgr?: unknown }).mgr : null, m = mg && typeof mg === "object" ? (mg as { match?: unknown }).match : null;
  return Array.isArray(m) ? m.flatMap((x) => (typeof x === "string" && x.trim().length >= MGR_MIN ? [x.trim().toLowerCase()] : [])) : [];
}
/** то же из Data (settings/finance) — для «Плана» и сопоставления вложений, которым Ctx «Аналитики» не нужен */
export const mgrWordsData = (d: Data) => mgrWordsOf(((d.rows && d.rows.settings) || {}).finance);

// ---------- список вложений settings/invest ----------
/** откуда оплачено вложение: касса (наличные точек), р/с, корпоративная карта (строка выписки «пополнение корп. карты»), резерв, учредитель (своими деньгами) */
export type InvSrc = "касса" | "р/с" | "корп карта" | "резерв" | "учредитель";
export const INV_SRC: InvSrc[] = ["касса", "р/с", "корп карта", "резерв", "учредитель"];
/** вложение из списка settings/invest (решение владельца 19.12.2026: вложения — только по списку, не по словам названий).
 *  Месяц вложения — по дате d (поле m справочное) */
export interface InvItem { d: string; p: string; n: string; a: number; src: InvSrc; m?: string; cat?: string; note?: string }
/** settings/invest {items:[{d, p, n, a, src, m?, cat?, note?}]} → список; дата YYYY-MM-DD и сумма > 0 обязательны, src не из пяти видов → «касса» */
export function readInvest(raw: unknown): InvItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const out: InvItem[] = [];
  for (const x of items) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>, a = Number(o.a);
    if (typeof o.d !== "string" || !/^\d{4}-\d\d-\d\d$/.test(o.d) || !isFinite(a) || !(a > 0)) continue;
    const it: InvItem = { d: o.d, p: String(o.p ?? "").trim(), n: String(o.n ?? "").trim(), a: Math.round(a), src: INV_SRC.includes(o.src as InvSrc) ? (o.src as InvSrc) : "касса" };
    for (const k of ["m", "cat", "note"] as const) { const v = o[k]; if (typeof v === "string" && v.trim()) it[k] = v.trim(); }
    out.push(it);
  }
  return out;
}

// ---------- сопоставление списка вложений со строками кассы и выписки (с 20.12.2026) ----------
/** ключ строки расходов: запись Кассы — "e:<id>", строка выписки — "b:<день>:<номер в дне>" (так же их помечает finLines) */
export const entKey = (e: Entry) => "e:" + e.id;
export const bankKey = (day: string, i: number) => "b:" + day + ":" + i;
/** элемент списка, для которого строки в кассе и выписке нет; near — строка с той же суммой в этом же месяце в другой день (подсказка) */
export interface InvMiss { d: string; p: string; n: string; a: number; src: InvSrc; near?: { d: string; n: string } }
/** вложения месяца по списку (суммы — по элементам списка, поэтому killed + other + founder + Σ missing = list):
 *  killed — найдено в кассе и выписке и убрано из расходов (строка операционная или карго); other — найдено, но строка учтена как товар, кредит,
 *  налог, перевод или выплата менеджеру (в расходах её и не было); founder — оплачено учредителем; missing — в списке, строки нет */
export interface InvMonth { list: number; killed: number; other: number; founder: number; missing: InvMiss[] }
export interface InvMatch {
  items: InvItem[];
  /** строки расходов (класс op или cargo), погашенные элементом списка: в расходы «по деньгам», «по месяцу» и окупаемости не входят */
  kill: Map<string, InvItem>;
  /** все найденные строки (и другого класса — товар, перевод, кредит, налог: «найдено, но не расход», расходы не меняет) */
  found: Map<string, InvItem>;
  month: (M: string) => InvMonth;
}
interface Ln { key: string; d: string; n: string; a: number; ent: boolean; reserve: boolean; b: string; ord: number; kind: FinKind }
const R = Math.round;
const entAmt = (e: Entry) => (typeof e.fact === "number" ? e.fact : +(e.amount || 0));
const cache = new WeakMap<Data, InvMatch>();
/** «своя» строка для источника элемента: касса — запись Кассы не из резерва, резерв — из резерва, р/с и корп. карта — строка выписки */
const ownSrc = (src: InvSrc, l: Ln) => (src === "касса" ? l.ent && !l.reserve : src === "резерв" ? l.ent && l.reserve : !l.ent);
/** слова названия от 4 букв (без регистра) — для выбора среди строк с одной датой и суммой */
const wordsOf = (s: string) => new Set((String(s || "").toLowerCase().match(/[a-zа-яё]+/g) || []).filter((w) => w.length >= 4));
/** Сопоставление (решение Fable 20.12.2026): элемент списка с src ≠ «учредитель» гасит одну строку расходов (запись Кассы type exp, kind ≠ bc,
 *  или строку выписки report.bank) с той же датой и суммой ±1 сум; одна строка — один элемент. settings/finance.extra не гасится.
 *  Порядок: два прохода по списку — сначала только «своя» строка (ownSrc), затем любая; среди кандидатов прохода — сначала строки-расходы (op, cargo),
 *  потом branch = точка элемента, потом общее слово названия от 4 букв (две строки по 105 000 «Такси» и «Доплата за коробки» — элемент «Коробки»
 *  берёт вторую), потом записи Кассы по id, строки выписки по номеру в дне. Частичного гашения нет. Результат кэшируется на Data (как кэши «Финансов»). */
export function invMatchOf(d: Data): InvMatch {
  const hit = cache.get(d); if (hit) return hit;
  const items = readInvest(((d.rows && d.rows.settings) || {}).invest);
  const byDay = new Map<string, Ln[]>(), add = (l: Ln) => { const x = byDay.get(l.d); if (x) x.push(l); else byDay.set(l.d, [l]); };
  const want = new Set(items.filter((x) => x.src !== "учредитель").map((x) => x.d.slice(0, 7))), mw = mgrWordsData(d);
  if (want.size) {
    for (const e of d.entries || []) {
      if (!e || e.type !== "exp" || e.kind === "bc" || typeof e.date !== "string" || !want.has(e.date.slice(0, 7))) continue;
      const n = String(e.name || "");
      add({ key: entKey(e), d: e.date, n, a: entAmt(e), ent: true, reserve: e.fund === "reserve", b: String(e.branch || "").trim() || "Общее", ord: 0, kind: finKind(n, e.tag || "", "current", mw) });
    }
    for (const day of Object.keys(d.report || {})) {
      if (!want.has(day.slice(0, 7))) continue;
      const bank = (d.report[day] || {}).bank;
      (Array.isArray(bank) ? bank : []).forEach((x, i) => { if (!x) return; const n = String(x.n || ""); add({ key: bankKey(day, i), d: day, n, a: +x.a || 0, ent: false, reserve: false, b: "Общее", ord: i, kind: finKind(n, "", "current", mw) }); });
    }
  }
  // кандидаты дня: записи Кассы по id, строки выписки по номеру — порядок детерминированный при любом порядке чтения из базы
  for (const l of byDay.values()) l.sort((x, y) => (x.ent === y.ent ? (x.ent ? (x.key < y.key ? -1 : x.key > y.key ? 1 : 0) : x.ord - y.ord) : x.ent ? -1 : 1));
  const kill = new Map<string, InvItem>(), found = new Map<string, InvItem>(), done = new Map<number, Ln>();
  for (const pass of [true, false]) {
    items.forEach((it, i) => {
      if (it.src === "учредитель" || done.has(i)) return;
      const c = (byDay.get(it.d) || []).filter((l) => !found.has(l.key) && Math.abs(l.a - it.a) <= 1 && (!pass || ownSrc(it.src, l)));
      if (!c.length) return;
      // лучший кандидат: расход (4) → точка элемента (2) → общее слово названия (1); при равенстве — первый по порядку
      const iw = wordsOf(it.n), score = (l: Ln) => (isOpKind(l.kind) ? 4 : 0) + (l.b === (it.p || "Общее") ? 2 : 0) + ([...wordsOf(l.n)].some((w) => iw.has(w)) ? 1 : 0);
      let l = c[0], best = score(l);
      for (const x of c.slice(1)) { const s = score(x); if (s > best) { l = x; best = s; } }
      found.set(l.key, it); done.set(i, l);
      if (isOpKind(l.kind)) kill.set(l.key, it);
    });
  }
  const all = [...byDay.values()].flat(), mc = new Map<string, InvMonth>();
  const month = (M: string): InvMonth => {
    const hitM = mc.get(M); if (hitM) return hitM;
    let list = 0, killed = 0, other = 0, founder = 0;
    const missing: InvMiss[] = [];
    items.forEach((it, i) => {
      if (!it.d.startsWith(M)) return;
      list += it.a;
      if (it.src === "учредитель") { founder += it.a; return; }
      const l = done.get(i);
      if (l) { if (kill.has(l.key)) killed += it.a; else other += it.a; return; }
      const m: InvMiss = { d: it.d, p: it.p, n: it.n, a: it.a, src: it.src };
      // подсказка: свободная строка с той же суммой в этом месяце в другой день — ближайшая по дате (при равенстве — раньше)
      const dist = (x: string) => Math.abs(Date.parse(x + "T00:00:00Z") - Date.parse(it.d + "T00:00:00Z"));
      const nr = all.filter((y) => y.d.startsWith(M) && y.d !== it.d && !found.has(y.key) && Math.abs(y.a - it.a) <= 1)
        .sort((x, y) => dist(x.d) - dist(y.d) || (x.d < y.d ? -1 : x.d > y.d ? 1 : 0))[0];
      if (nr) m.near = { d: nr.d, n: nr.n.trim() || "Без названия" };
      missing.push(m);
    });
    const r: InvMonth = { list: R(list), killed: R(killed), other: R(other), founder: R(founder), missing };
    mc.set(M, r); return r;
  };
  const res: InvMatch = { items, kill, found, month };
  cache.set(d, res);
  return res;
}
