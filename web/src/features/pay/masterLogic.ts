// Работа мастера: плата за линзы, поставленные в оправу клиента (в чеке есть очковые линзы и нет нашей оправы).
// Платит клиент: сумма уже внутри цены линз; ровно она начисляется мастеру в строку его зарплаты (слой в row(), как KPI).
// Чистые функции без React: на вход данные (Data), месяц, настройки settings/master и «сегодня» (Ташкент), на выход цифры.
// KPI продавцов от этого файла не зависит (kpiLogic его не импортирует): бонус продавца считается от цены продажи, как раньше.
import type { Data, KpiBand, MasterCfg, MasterForce, MasterWorker, PayItem, PayMark } from "../../lib/types";
import { addD, isContact, isLens, monthEnd, type SaleRow } from "../plan/logic";
import { isRepay } from "../sales/debts";
import type { SaleX } from "../sales/logic";
import { DEPOSIT, checkKeyOf, debtIndex, lensQty } from "./kpiLogic";

/** шкала по умолчанию (решение владельца 23.12.2026): за пару линз */
export const MASTER_DEFAULT_SCALE: KpiBand[] = [{ to: 1000000, a: 50000 }, { to: 6000000, a: 100000 }, { to: null, a: 500000 }];
/** начисление — для продаж с этой даты (декабрь 2026 не начисляется) */
export const MASTER_FROM = "2027-01-01";
/** возврат линз снимает начисление, если продажа была не раньше чем за столько дней до него */
export const MASTER_RETURN_DAYS = 60;

const ISO = /^\d{4}-\d\d-\d\d$/;
const todayT = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isDay = (v: unknown): v is string => typeof v === "string" && ISO.test(v) && !isNaN(Date.parse(v)) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const isoOr = (v: unknown) => (isDay(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const intOr = (v: unknown, def: number) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return isFinite(n) ? Math.round(n) : def; };
const keys = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(str).filter(Boolean))];
/** список force: {k, at}; прежний формат — просто ключ строкой, без даты включения. Повторы и ключи из skip отбрасываются */
function readForce(v: unknown, skip: string[]): MasterForce[] {
  const out = new Map<string, MasterForce>();
  for (const x of Array.isArray(v) ? v : []) { const k = isObj(x) ? str(x.k) : str(x); if (k && !out.has(k) && !skip.includes(k)) out.set(k, { k, at: isObj(x) ? isoOr(x.at) : null }); }
  return [...out.values()];
}

// ---------- шкала ----------
export interface MasterRate { a: number; i: number; base: number; low: boolean }
/** ставка за пару, проданную за sold: первая строка шкалы, для которой цена без её ставки меньше порога (980 тыс + 50 тыс = 1 030 тыс — ещё 50 000).
 *  base — цена без платы мастеру (не ниже 0); low — продано дешевле самой ставки: не начисляем, показываем пометку */
export function masterRate(scale: KpiBand[], sold: number): MasterRate {
  const p = Math.abs(+sold || 0), sc = scale.length ? scale : MASTER_DEFAULT_SCALE;
  let i = sc.findIndex((b) => b.to == null || p - b.a < b.to);
  if (i < 0) i = sc.length - 1;
  return { a: sc[i].a, i, base: Math.max(0, p - sc[i].a), low: p < sc[i].a };
}

// ---------- настройки ----------
function readScale(v: unknown): KpiBand[] {
  const out = (Array.isArray(v) ? v : []).filter(isObj).map((b) => ({ to: b.to == null ? null : intOr(b.to, NaN), a: Math.max(0, intOr(b.a, 0)) })).filter((b) => b.to === null || isFinite(b.to));
  out.sort((x, y) => (x.to == null ? 1 : y.to == null ? -1 : x.to - y.to));
  return out.length ? out : MASTER_DEFAULT_SCALE.map((b) => ({ ...b }));
}
/** нормализация settings/master без ошибок: битые поля пропускаются, пустые — по умолчанию (точек нет → функция выключена) */
export function readMasterCfg(raw: unknown): MasterCfg | null {
  if (!isObj(raw)) return null;
  const points: Record<string, boolean> = {};
  if (isObj(raw.points)) for (const [p, v] of Object.entries(raw.points)) points[p] = v === true;
  const workers = (Array.isArray(raw.workers) ? raw.workers : []).filter(isObj)
    .map((w): MasterWorker => ({ pay: str(w.pay), point: str(w.point), from: isoOr(w.from), to: isoOr(w.to) })).filter((w) => !!w.pay && !!w.point);
  const skip = keys(raw.skip), cfg: MasterCfg = { scale: readScale(raw.scale), points, from: isoOr(raw.from) || MASTER_FROM, workers, skip, force: readForce(raw.force, skip) };
  if (typeof raw.updatedAt === "number") cfg.updatedAt = raw.updatedAt;
  return cfg;
}
const cfgCache = new WeakMap<Data, MasterCfg | null>();
/** settings/master из данных (null — не настроено или роль его не получает) */
export function masterCfgOf(d: Data): MasterCfg | null {
  if (cfgCache.has(d)) return cfgCache.get(d)!;
  const c = readMasterCfg(d.rows?.settings?.master); cfgCache.set(d, c); return c;
}
/** функция включена: есть хотя бы одна точка */
export const masterOn = (cfg: MasterCfg | null) => !!cfg && Object.values(cfg.points).some(Boolean);

/** проверка перед сохранением: шкала, дата, точки, получатели (pay — действующая строка зарплаты, на точку и дату — один); cfg — документ для записи.
 *  at — место каждой ошибки для формы (те же номера, что у errors): to-N и a-N — поля строки шкалы, scale, from, worker-N, point-<точка> */
export function validateMasterCfg(raw: unknown, items: Record<string, PayItem>): { ok: boolean; errors: string[]; at: string[]; cfg: MasterCfg | null } {
  const errors: string[] = [], at: string[] = [], err = (where: string, text: string) => { errors.push(text); at.push(where); };
  if (!isObj(raw)) return { ok: false, errors: ["Работа мастера: не объект"], at: ["scale"], cfg: null };
  const sc = raw.scale;
  if (!Array.isArray(sc) || !sc.length) err("scale", "Шкала: нет строк");
  else {
    if (sc.length > 12) err("scale", "Шкала: не больше 12 строк");
    let prev = 0;
    sc.forEach((b, i) => {
      const w = `Шкала, строка ${i + 1}`;
      if (!isObj(b)) { err("to-" + i, `${w}: не заполнена`); return; }
      if (i === sc.length - 1) { if (b.to != null) err("scale", "Шкала: у последней строки верхней границы нет"); }
      else if (typeof b.to !== "number" || !Number.isInteger(b.to) || b.to <= 0 || b.to > MASTER_MAX_TO) err("to-" + i, `${w}: «цена пары до» — целое число от 1 до 10 000 000 000`);
      else { if (b.to <= prev) err("to-" + i, `${w}: границы должны расти сверху вниз`); prev = b.to; }
      if (typeof b.a !== "number" || !Number.isInteger(b.a) || b.a < 0 || b.a > 10000000) err("a-" + i, `${w}: сумма мастеру — целое от 0 до 10 000 000`);
    });
  }
  if (!isDay(raw.from)) err("from", "Не указана дата начала");
  if (raw.points != null && !isObj(raw.points)) err("scale", "Точки: не объект");
  const workers = Array.isArray(raw.workers) ? raw.workers : raw.workers == null ? [] : null;
  if (!workers) err("scale", "Получатели: не список");
  const per: { point: string; f: string; t: string }[] = [];
  (workers || []).forEach((w, i) => {
    const who = `Получатель ${i + 1}`, wh = "worker-" + i;
    if (!isObj(w)) { err(wh, `${who}: не заполнен`); return; }
    const pay = str(w.pay), point = str(w.point), it = items[pay];
    if (!point) err(wh, `${who}: не выбрана точка`);
    if (!pay) err(wh, `${who}: не выбрана строка зарплаты`);
    else if (!it || it.cat !== "salary" || it.on === false) err(wh, `${who}: такой строки зарплаты нет или она выключена`);
    if (w.from != null && !isDay(w.from)) err(wh, `${who}: дата «с» не дата`);
    if (w.to != null && !isDay(w.to)) err(wh, `${who}: дата «по» не дата`);
    const f = isoOr(w.from) || "0000-01-01", t = isoOr(w.to) || "9999-12-31";
    if (f > t) err(wh, `${who}: дата «с» позже даты «по»`);
    if (point && per.some((x) => x.point === point && x.f <= t && f <= x.t)) err(wh, `${point}: два получателя на одни и те же дни`);
    per.push({ point, f, t });
  });
  if (isObj(raw.points)) for (const [p, on] of Object.entries(raw.points)) if (on === true && !per.some((x) => x.point === p)) err("point-" + p, `${p}: не выбран получатель`);
  return { ok: !errors.length, errors, at, cfg: readMasterCfg(raw) };
}
const MASTER_MAX_TO = 1e10;
/** сумма из поля шкалы: только цифры и пробелы (в т. ч. неразрывные). «1.000.000», «1 млн», «50 тыс», «1e9» — не число (null), а не 1 или 50 */
export const strictSum = (v: string): number | null => (/^[\s\d]+$/.test(v) && /\d/.test(v) ? Number(v.replace(/\s/g, "")) : null);

// ---------- чек ----------
/** ключ чека: номер заказа Billz (последние цифры номера чека в дне повторяются), у ручных продаж — дата, точка и номер чека; без номера — каждая строка отдельно */
export const masterKey = (s: SaleRow) => String((s as SaleX).billz || "") || checkKeyOf(s);

/** растворы, аксессуары, услуги и линзы: Billz по умолчанию относит их к категории «Оправы», но это не оправа. Названия бывают и латиницей
 *  (латиница — только с начала слова: «Fremont» — не «remont»); «мл/ml» — только объём, 1–3 цифры перед ним: «120 мл», но не «Оправа ML 2031» */
export const NOT_FRAME = /раствор|капл|avizor|футляр|чехол|салфет|шнур|ремонт|услуг|^\s*линз|(^|\D)\d{1,3}\s*(мл|ml)(?![a-zа-яё])|(^|[^a-zа-яё])(rastvor|kapl(?!an)|futl[iy]?ar|chehol|chexol|salfet|shnur|remont|u[sz]lug|xizmat|linza)/i;
/** строка — наша оправа: категория с «оправ» (в т. ч. детские), солнцезащитные или готовые очки; строка без категории — по названию.
 *  Линзы, погашения, растворы, аксессуары и услуги — нет, даже если в их названии есть слово «оправа» */
export function isOwnFrame(s: SaleRow): boolean {
  const cat = String(s.cat || "").trim(), name = String(s.product || "");
  if (isLens(s) || isContact(s) || isRepay(s as SaleX) || NOT_FRAME.test(name)) return false;
  return /оправ|солнц|с\/з|готов\S*\s+очк/i.test(cat || name);
}
/** «своя оправа в чеке»: есть наша оправа с суммой от 0 (подарок — тоже наша); у возврата — возвращённая вместе с линзами */
export const hasOwnFrame = (rows: SaleRow[], back = false) => rows.some((s) => isOwnFrame(s) && (back ? (+s.sum || 0) < 0 : (+s.sum || 0) >= 0));

export interface MasterItem {
  id: string; key: string; date: string; point: string; check?: string; product: string;
  /** цена пары (у долга — полная), цена без платы мастеру, ставка, пар (возврат — с минусом), сумма мастеру */
  unit: number; base: number; rate: number; qty: number; sum: number;
  /** normal — обычная продажа; debt — долг; deposit — задаток; return — возврат */
  kind: "normal" | "debt" | "deposit" | "return";
  /** дата начисления: продажа, закрытие долга, возврат или день ручного включения; null — не начисляется, пока владелец не включит чек */
  accDate: string | null;
  /** начислилось бы без ручных поправок — и на какую дату */
  auto: boolean; autoDate: string | null;
  skip: boolean; forced: boolean;
  /** в чеке есть наша оправа: сам не начисляется, виден отдельным списком */
  frame: boolean;
  /** когда закрыт долг (по пометкам) */
  closedAt?: string;
  /** линзы вернули, пока долг был открыт: сам уже не начислится, ждёт решения владельца */
  back?: string;
  /** продано дешевле ставки: мастеру 0 */
  low: boolean;
  /** строка зарплаты получателя на дату продажи (у возврата — кому было начислено); null — на дату никто не назначен */
  pay: string | null;
}

/** получатель точки на дату продажи */
const workerOn = (cfg: MasterCfg, point: string, day: string) => cfg.workers.find((w) => w.point === point && (!w.from || w.from <= day) && (!w.to || day <= w.to))?.pay || null;

/** полная цена строки линз в чеке с долгом из пометок — как в kpiMonth (kpiLogic.ts); равенство держит master-check */
function fullByNote(s: SaleX, sum: number, debt: { debt: number; paid: number }, zs: SaleX[]): number {
  if (sum > 0) return sum + Math.round(debt.debt * (debt.paid > 0 ? sum / debt.paid : 1));
  const w = (x: SaleX) => Math.max(0, +(x.price || 0)) * lensQty(x), all = zs.every((x) => w(x) > 0);
  const share = all ? (debt.debt * w(s)) / zs.reduce((a, x) => a + w(x), 0) : debt.debt / zs.length;
  return Math.round(w(s) > 0 ? Math.min(w(s), share) : share);
}

// ---------- чеки в фиксации месяца: paymarks …master.items ----------
/** ключ пары внутри чека с разными ставками: «ключ@цена пары», у возврата цена с минусом */
const unitKey = (key: string, unit: number, back: boolean) => key + "@" + (back ? -unit : unit);
/** что записать в фиксацию: чек → ставка за пару (у возврата с минусом; продано дешевле ставки — 0); разные ставки в одном чеке — по цене пары */
export function paidItems(lines: MasterLine[]): Record<string, number> {
  const out: Record<string, number> = {}, by = new Map<string, MasterLine[]>();
  for (const x of lines) if (x.state === "acc") { const g = by.get(x.key); if (g) g.push(x); else by.set(x.key, [x]); }
  const rate = (x: MasterLine) => (x.sum && x.qty ? (Math.sign(x.qty) * x.sum) / x.qty : 0);
  for (const [k, g] of by) {
    if (g.every((x) => rate(x) === rate(g[0]) && x.kind === g[0].kind)) out[k] = rate(g[0]);
    else for (const x of g) out[unitKey(k, x.unit, x.kind === "return")] = rate(x);
  }
  return out;
}
/** ставка, по которой пара чека вошла в фиксацию; undefined — чека в ней нет или фиксация без списка чеков */
const paidRate = (items: Record<string, number> | undefined, key: string, unit: number) => items?.[unitKey(key, unit, false)] ?? items?.[key];
interface Paid { M: string; pay: string }
/** чек → месяц и строка зарплаты, где он уже зафиксирован (отдельно продажи и возвраты): второй раз в другом месяце не начисляется */
function paidIndex(d: Data): { sale: Map<string, Paid>; back: Map<string, Paid> } {
  const res = { sale: new Map<string, Paid>(), back: new Map<string, Paid>() };
  for (const id of Object.keys(d.marks).sort()) {
    const items = d.marks[id]?.master?.items, pay = id.slice(0, -8), M = id.slice(-7); if (!items || !d.items[pay]) continue;
    for (const [k, a] of Object.entries(items)) { const m = a < 0 ? res.back : res.sale, key = k.replace(/@-?\d+$/, ""); if (!m.has(key)) m.set(key, { M, pay }); }
  }
  return res;
}

// ---------- возвраты: поиск прошлой продажи ----------
/** продажи одной точки с одной ценой пары — по датам, с указателями: каждую просматриваем один раз, время линейное */
interface Bucket {
  /** начисленные — по дате начисления; ещё не снятые возвратом на текущий день — в live по чекам */
  acc: MasterItem[]; ai: number; live: Map<string, MasterItem[]>;
  /** долги и задатки, не начисленные к моменту возврата, — по дате продажи */
  open: MasterItem[]; oi: number;
  /** продажи той же цены, за которые мастеру не начисляли (с нашей оправой, исключённые, до даты начала); last — последняя такая до возврата */
  other: string[]; ri: number; last: string;
}
const priceKey = (point: string, unit: number) => point + "|" + Math.round(unit);

/** все строки линз точек с даты начала: что, сколько и когда начисляется (по всем месяцам сразу — возврат ищет прошлое начисление).
 *  Чеки с нашей оправой тоже здесь (frame, без начисления): владелец видит их списком и может включить, если оправу распознали неверно */
export function masterItems(d: Data, cfg: MasterCfg | null): MasterItem[] {
  if (!cfg || !masterOn(cfg)) return [];
  const { byKey, zeros } = debtIndex(d.sales as SaleX[]), groups = new Map<string, SaleX[]>(), early = addD(cfg.from, -MASTER_RETURN_DAYS), old: { k: string; date: string }[] = [];
  for (const s of d.sales as SaleX[]) {
    if (!s.date || !cfg.points[s.point] || isRepay(s)) continue;
    if (s.date < cfg.from) { if (s.date >= early && isLens(s as SaleRow) && (+s.sum || 0) > 0) old.push({ k: priceKey(s.point, +s.sum / lensQty(s)), date: s.date }); continue; }
    const k = masterKey(s as SaleRow), g = groups.get(k); if (g) g.push(s); else groups.set(k, [s]);
  }
  const skip = new Set(cfg.skip), force = new Map(cfg.force.map((f) => [f.k, f.at])), paid = paidIndex(d), out: MasterItem[] = [], backs: { s: SaleX; key: string }[] = [];
  /** день начисления чека; auto — когда начислился бы сам. Возврату он нужен заранее: от его месяца зависит, какую ставку снимать */
  const accDay = (s: SaleX, key: string, auto: string | null, back: boolean): string | null => {
    if (skip.has(key)) return null;
    // включён вручную в более позднем месяце — начисляем в месяц включения (месяц продажи мог быть уже зафиксирован и выплачен), иначе — в месяц продажи
    const at = force.get(key) || "", acc = force.has(key) ? (at.slice(0, 7) > s.date.slice(0, 7) ? at : s.date) : auto, z = (back ? paid.back : paid.sale).get(key);
    // чек уже вошёл в зафиксированный месяц — остаётся в нём, у того же мастера: второй раз не начислится, даже если его выключить и включить снова
    return acc && z && !acc.startsWith(z.M) ? (s.date.startsWith(z.M) ? s.date : z.M + "-01") : acc;
  };
  const mk = (s: SaleX, key: string, x: Pick<MasterItem, "unit" | "base" | "rate" | "qty" | "sum" | "kind" | "low" | "pay"> & { frame?: boolean; closedAt?: string }, auto: string | null): MasterItem => {
    const off = skip.has(key), forced = !off && force.has(key), acc = accDay(s, key, auto, x.kind === "return"), z = (x.kind === "return" ? paid.back : paid.sale).get(key);
    const it: MasterItem = { id: s.id, key, date: s.date, point: s.point, product: String(s.product || "") || "Линзы", frame: false, ...x, unit: Math.round(x.unit), base: Math.round(x.base), accDate: acc, auto: auto != null, autoDate: auto, skip: off, forced };
    if (z) it.pay = z.pay;
    if (s.check != null && s.check !== "") it.check = String(s.check);
    out.push(it); return it;
  };
  const debts: { x: MasterItem; paidUnit: number }[] = [];
  for (const [key, rows] of groups) {
    const frame = hasOwnFrame(rows as SaleRow[]), backFrame = hasOwnFrame(rows as SaleRow[], true);
    // долг: пометка «долг N не записан» (закрывается погашением) или поле «Долг» продажи — у Billz и у формы: само не закрывается, начислить — вручную
    const byNote = !rows[0].billz || rows.some((s) => /не\s+записан/i.test(String(s.note || ""))) ? byKey.get(checkKeyOf(rows[0] as SaleRow)) : undefined;
    const field = !byNote && rows.some((s) => +(s.debt || 0) > 0), paidSum = byNote ? byNote.paid : rows.reduce((a, s) => a + (+s.sum || 0), 0);
    for (const s of rows) {
      if (!isLens(s as SaleRow)) continue;
      const sum = +s.sum || 0, qty = lensQty(s);
      if (sum < 0) { if (!backFrame) backs.push({ s, key }); continue; } // вернули вместе с нашей оправой — работы мастера не было
      // sum 0 — подарок, кроме чека, где ничего не оплачено (весь чек в долг) и нет слова «подарок» — как в KPI
      if (sum === 0 && (!(byNote || field) || paidSum !== 0 || /подар/i.test(String(s.note || "") + " " + String(s.product || "")))) continue;
      const full = byNote ? fullByNote(s, sum, byNote, zeros.get(checkKeyOf(s as SaleRow)) || [s]) : field ? Math.max(sum, Math.max(0, +(s.price || 0)) * qty) : sum;
      const r = masterRate(cfg.scale, full / qty), kind: MasterItem["kind"] = byNote || field ? "debt" : DEPOSIT.test(String(s.product || "")) ? "deposit" : "normal";
      const auto = frame ? null : kind === "normal" ? s.date : byNote ? byNote.closedAt : null;
      const x = mk(s, key, { unit: full / qty, base: r.base, rate: r.a, qty, sum: r.low ? 0 : r.a * qty, kind, low: r.low, frame, pay: workerOn(cfg, s.point, s.date), ...(byNote?.closedAt ? { closedAt: byNote.closedAt } : {}) }, auto);
      if (kind !== "normal" && !frame && !x.skip) debts.push({ x, paidUnit: Math.round(sum / qty) });
    }
  }
  if (!backs.length) return out;

  // возвраты: корзины только под цены, которые возвращали
  const B = new Map<string, Bucket>();
  for (const { s } of backs) { const k = priceKey(s.point, Math.abs(+s.sum || 0) / lensQty(s)); if (!B.has(k)) B.set(k, { acc: [], ai: 0, live: new Map(), open: [], oi: 0, other: [], ri: 0, last: "" }); }
  for (const x of out) {
    const b = B.get(priceKey(x.point, x.unit)); if (!b) continue;
    if (x.accDate) b.acc.push(x);
    if ((x.frame && !x.forced) || x.skip) b.other.push(x.date);
  }
  // за долг могли вернуть и полную цену, и только оплаченное
  for (const { x, paidUnit } of debts) for (const u of new Set([x.unit, paidUnit])) B.get(priceKey(x.point, u))?.open.push(x);
  for (const o of old) B.get(o.k)?.other.push(o.date);
  for (const b of B.values()) { b.acc.sort((x, y) => x.accDate!.localeCompare(y.accDate!)); b.open.sort((x, y) => x.date.localeCompare(y.date)); b.other.sort(); }
  const left = new Map<MasterItem, number>(), rest = (x: MasterItem) => left.get(x) ?? x.qty;

  backs.sort((a, b) => a.s.date.localeCompare(b.s.date) || (a.s.createdAt || 0) - (b.s.createdAt || 0));
  for (const { s, key } of backs) {
    const qty = lensQty(s), unit = Math.abs(+s.sum || 0) / qty, first = addD(s.date, -MASTER_RETURN_DAYS), own = masterRate(cfg.scale, unit), b = B.get(priceKey(s.point, unit))!;
    const add = (n: number, x: { base: number; rate: number; low: boolean; pay: string | null }, auto: string | null) => mk(s, key, { unit, base: x.base, rate: x.rate, qty: -n, sum: x.low ? 0 : -x.rate * n, kind: "return", low: x.low, pay: x.pay }, auto);
    const mine = { base: own.base, rate: own.a, low: own.low, pay: workerOn(cfg, s.point, s.date) };
    if (skip.has(key)) { add(qty, mine, null); continue; } // владелец исключил возврат — прошлые начисления не трогаем
    // долг открыт, а линзы уже вернули: сам он больше не начислится (ни сейчас, ни после погашения)
    for (; b.oi < b.open.length && b.open[b.oi].date <= s.date; b.oi++) {
      const x = b.open[b.oi]; if (x.date < first || (x.accDate && x.accDate <= s.date)) continue;
      if (!x.forced) { x.back ||= s.date; x.accDate = null; x.auto = false; x.autoDate = null; }
      if (x.date > b.last) b.last = x.date;
    }
    for (; b.ri < b.other.length && b.other[b.ri] <= s.date; b.ri++) if (b.other[b.ri] > b.last) b.last = b.other[b.ri];
    for (; b.ai < b.acc.length; b.ai++) {
      const x = b.acc[b.ai]; if (x.back) continue; // пока ждали погашения, линзы вернули
      if (x.accDate! > s.date) break;
      const g = b.live.get(x.key); if (g) g.push(x); else b.live.set(x.key, [x]);
    }
    // начисленные чеки той же цены за 60 дней: нам важно, один он или больше; старые и уже снятые выбрасываем по пути
    const forced = force.has(key), cand: MasterItem[][] = [];
    for (const [k, g] of b.live) {
      if (g.every((x) => x.date < first || rest(x) <= 0)) { b.live.delete(k); continue; }
      cand.push(g); if (cand.length > 1 && !forced) break;
    }
    // подходящих чеков несколько или была такая же продажа без начисления — какую вернули, неизвестно: решает владелец.
    // Включил возврат вручную — снимаем последнее подходящее начисление
    const sure = cand.length === 1 && !(b.last && b.last >= first);
    const month = accDay(s, key, s.date, true)!.slice(0, 7); // месяц, в который ляжет сам возврат
    let n = qty;
    if (sure || forced) for (const x of cand.flat().sort((p, q) => q.date.localeCompare(p.date))) {
      const m = Math.min(n, rest(x)); if (m <= 0 || x.date < first) continue;
      // продажа начислена в другом, уже зафиксированном месяце — снимаем ровно то, что там записано, а не ставку сегодняшней шкалы.
      // Месяц один и тот же — ставка живой продажи: «Взять» перепишет обе строки вместе, и вместе они должны давать ноль
      const sold = x.accDate!.slice(0, 7), fz = x.pay && sold !== month ? d.marks[x.pay + "_" + sold]?.master : undefined, was = fz ? paidRate(fz.items, x.key, x.unit) : x.low ? 0 : x.rate;
      if (was == null && !forced) break; // чека в фиксации нет — не знаем, платили ли за него
      left.set(x, rest(x) - m); n -= m;
      const rate = was ?? x.rate; add(m, { base: x.unit - rate, rate, low: rate === 0 && x.low, pay: x.pay }, forced ? null : s.date);
      if (!n) break;
    }
    if (n > 0) add(n, mine, null);
  }
  return out;
}

// ---------- месяц ----------
/** acc — начислено; wait — ждёт оплаты клиентом; ask — проверить возврат; off — владелец исключил; frame — с нашей оправой, не считается;
 *  later — начислен в более позднем месяце: долг закрыли или чек включили вручную (здесь — только справочно, в «клиент должен» не входит) */
export type MasterState = "acc" | "wait" | "ask" | "off" | "frame" | "later";
export interface MasterLine extends MasterItem { state: MasterState }
export interface MasterRes { pay: string | null; sum: number; pairs: number; pending: number; ask: number; byPoint: Record<string, number>; lines: MasterLine[] }
export interface MasterMonth {
  M: string; on: boolean;
  /** по строкам зарплаты: id платежа → начисление; получатель без чеков в месяце — с нулями */
  workers: Record<string, MasterRes>;
  /** чеки, которые некому начислить: получатель не назначен, его строка удалена или выключена (в зарплаты не входит, владелец видит отдельно) */
  nobody: MasterRes | null;
}
const emptyRes = (pay: string | null): MasterRes => ({ pay, sum: 0, pairs: 0, pending: 0, ask: 0, byPoint: {}, lines: [] });
/** строка зарплаты есть в месяце M (те же условия, что dueOf в logic.ts; отсюда его не берём — был бы круговой импорт) */
export function payAlive(it: PayItem | undefined, M: string): boolean {
  if (!it || it.on === false || it.cat !== "salary") return false;
  if (it.kind === "plan") return !!it.date && it.date.startsWith(M);
  if ((it.from && M < it.from) || (it.to && M > it.to)) return false;
  if (it.kind === "debt" && !(+(it.amount || 0) > 0 || +(it.usd || 0) > 0)) return false;
  return !(it.freq === "year" && +(it.mon || 0) !== +M.slice(5, 7));
}

/** где показать строку в месяце M; null — в этом месяце её нет */
function stateIn(x: MasterItem, M: string, to: string, today: string): MasterState | null {
  const own = x.date.startsWith(M), was = x.date <= to;
  // исключённый — в месяце продажи и там, где начислился бы сам (долг закрыли в другом месяце): включить обратно можно в обоих
  if (x.skip) return own || !!x.autoDate?.startsWith(M) ? "off" : null;
  // начислен позже: деньги уже в другом месяце, здесь клиент ничего не должен. Погашение с будущей датой — пока ещё ждём
  if (x.accDate) return x.accDate.startsWith(M) ? "acc" : x.accDate < M || !was ? null : x.forced || x.accDate <= today ? "later" : "wait";
  if (x.frame) return own ? "frame" : null;
  if (x.kind === "return") return own ? "ask" : null;
  // долг, по которому линзы вернули: «проверить» с месяца возврата, пока долг открыт, и ещё раз в месяце погашения
  if (x.back && x.back <= to) return M <= [x.back, x.closedAt || today].sort()[1].slice(0, 7) ? "ask" : null;
  return was ? "wait" : null; // долг и задаток ждут каждый месяц, пока не закрыты
}

/** работа мастера за месяц M: начислено, ожидает и список чеков по получателям; будущие месяцы и месяцы до даты начала — пусто */
export function masterMonth(d: Data, M: string, cfg: MasterCfg | null, today = todayT(), items = masterItems(d, cfg)): MasterMonth {
  const res: MasterMonth = { M, on: masterOn(cfg), workers: {}, nobody: null }, from = M + "-01", to = monthEnd(M);
  if (!cfg || !res.on || M > today.slice(0, 7) || to < cfg.from) return res;
  for (const w of cfg.workers) if (cfg.points[w.point] && (!w.from || w.from <= to) && (!w.to || w.to >= from) && payAlive(d.items[w.pay], M)) res.workers[w.pay] ||= emptyRes(w.pay);
  const spare: MasterLine[] = [];
  for (const x of items) {
    const state = stateIn(x, M, to, today); if (!state) continue;
    const alive = !!x.pay && payAlive(d.items[x.pay], M);
    if (!alive && state === "frame") { spare.push({ ...x, state }); continue; } // ради чеков с нашей оправой карточку «без получателя» не заводим
    const o = alive ? (res.workers[x.pay!] ||= emptyRes(x.pay)) : (res.nobody ||= emptyRes(null));
    o.lines.push({ ...x, state });
    if (state === "acc") { o.sum += x.sum; o.pairs += x.qty; o.byPoint[x.point] = (o.byPoint[x.point] || 0) + x.sum; }
    else if (state === "wait") o.pending += x.sum;
    else if (state === "ask") o.ask++;
  }
  if (res.nobody) res.nobody.lines.push(...spare);
  for (const o of [...Object.values(res.workers), ...(res.nobody ? [res.nobody] : [])]) o.lines.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  return res;
}
const cache = new WeakMap<Data, { items: MasterItem[]; months: Map<string, MasterMonth> }>();
/** masterMonth по настройкам из данных, один раз на (d, M, сегодня) — для row(), экранов и P&L */
export function masterMonthOf(d: Data, M: string, today = todayT()): MasterMonth {
  const cfg = masterCfgOf(d);
  let c = cache.get(d); if (!c) { c = { items: masterItems(d, cfg), months: new Map() }; cache.set(d, c); }
  const k = M + "|" + today; let r = c.months.get(k);
  if (!r) { r = masterMonth(d, M, cfg, today, c.items); c.months.set(k, r); }
  return r;
}

/** начислился бы сам, но в месяц, который уже зафиксирован без него (и месяц прошёл): без ручного включения такой чек никто не оплатит */
function missed(d: Data, x: MasterItem, today: string) {
  const M = x.autoDate?.slice(0, 7), items = M && x.pay ? d.marks[x.pay + "_" + M]?.master?.items : undefined;
  return !!M && M < today.slice(0, 7) && !!items && paidRate(items, x.key, x.unit) == null;
}
/** переключатель «считать» у чека: новые списки skip и force (ключ — только в одном из них).
 *  Включить: убрать из skip; если сам не начислится — в force с датой включения. Выключить: был в force — только убрать оттуда (дальше решает
 *  автоматика); начислялся сам — в skip */
export function masterToggle(d: Data, cfg: MasterCfg, lines: MasterItem[], on: boolean, today = todayT()): MasterCfg {
  if (!lines.length) return cfg;
  const key = lines[0].key, old = cfg.force.find((f) => f.k === key), skip = cfg.skip.filter((k) => k !== key), force = cfg.force.filter((f) => f.k !== key);
  if (on) { if (old) force.push(old); else if (lines.some((x) => !x.auto || missed(d, x, today))) force.push({ k: key, at: today }); }
  else if (!old && lines.some((x) => x.auto)) skip.push(key);
  return { ...cfg, skip, force };
}
/** куда попал чек при настройках cfg: месяц начисления (null — не начисляется), сумма и зафиксирован ли этот месяц без него */
export function masterWhere(d: Data, cfg: MasterCfg, key: string): { M: string | null; sum: number; frozen: boolean } {
  const L = masterItems(d, cfg).filter((x) => x.key === key && x.accDate), x = L[0], M = x ? x.accDate!.slice(0, 7) : null;
  const fz = x?.pay ? d.marks[x.pay + "_" + M]?.master : undefined;
  return { M, sum: L.reduce((a, y) => a + y.sum, 0), frozen: !!x && !!fz && paidRate(fz.items, key, x.unit) == null };
}

// ---------- слой строки зарплаты (row() раздела «Платежи») ----------
export interface MasterRowInfo {
  /** pending — сколько ещё должны клиенты; при живом расчёте — всегда живое (и у зафиксированного месяца): та же цифра, что в списке чеков */
  sum: number; pending: number;
  /** чеков «проверить возврат» */
  ask: number;
  /** значения взяты из зафиксированной отметки месяца (paymarks …master) */
  frozen: boolean;
  /** живой расчёт (для сравнения и фиксации); null — получатель в этом месяце не числится */
  live: { sum: number; pending: number; ask: number; by: Record<string, number>; items: Record<string, number> } | null;
  /** в надбавках месяца есть строка про работу мастера — возможен двойной счёт */
  dup: boolean;
}
/** ручные надбавки про то же самое; отдельно от DUP в kpiLogic, чтобы правила KPI не менялись */
const DUP_MASTER = /мастер|линз/i;
/** работа мастера в строке зарплаты: зафиксированная в отметке важнее живой; null — строка не получатель и фиксации нет */
export function masterRow(d: Data, itId: string, M: string, mk: PayMark | null, today = todayT()): MasterRowInfo | null {
  const w = masterMonthOf(d, M, today).workers[itId], live = w ? { sum: w.sum, pending: w.pending, ask: w.ask, by: { ...w.byPoint }, items: paidItems(w.lines) } : null;
  const fz = mk?.master && typeof mk.master === "object" ? mk.master : null;
  if (!fz && !live) return null;
  // начислено — из фиксации; «клиент должен» и «проверить возврат» — живые, пока есть живой расчёт: у плашки и списка чеков один источник
  const v = { sum: fz ? Math.round(+fz.sum || 0) : live!.sum, pending: live ? live.pending : Math.round(+fz!.pending || 0), ask: live ? live.ask : 0 };
  return { ...v, frozen: !!fz, live, dup: (mk?.adj || []).some((x) => DUP_MASTER.test(String(x?.n || ""))) };
}

/** «Мастеру за работу» по точкам продажи для P&L: те же суммы, что в строках зарплаты (зафиксированные важнее живых). Чеки без получателя не входят.
 *  Минус (возвратов больше, чем начислено) в P&L остаётся минусом, а строка зарплаты в row() ниже нуля не опускается: из оклада мастера уже выданное
 *  не вычитаем глубже нуля, но для прибыли возврат — настоящая экономия. Это не ошибка: в таком месяце суммы намеренно могут разойтись */
export function masterByPoint(d: Data, M: string, today = todayT()): Record<string, number> {
  const out: Record<string, number> = {}, add = (by: Record<string, number>) => { for (const [p, a] of Object.entries(by)) out[p] = (out[p] || 0) + (+a || 0); };
  const live = masterMonthOf(d, M, today).workers, ids = new Set(Object.keys(live));
  for (const it of Object.values(d.items)) if (d.marks[it.id + "_" + M]?.master && payAlive(it, M)) ids.add(it.id);
  for (const id of ids) {
    const fz = d.marks[id + "_" + M]?.master;
    if (!fz) { add(live[id].byPoint); continue; }
    const sum = Math.round(+fz.sum || 0), by = fz.by && Object.values(fz.by).reduce((a, x) => a + (+x || 0), 0) === sum ? fz.by : { [d.items[id]?.point || "Общее"]: sum };
    add(by);
  }
  return out;
}
