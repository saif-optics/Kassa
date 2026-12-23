// KPI продавцов: бонус за линзы по шкале цены одной линзы + надбавка за выполнение плана точки.
// Чистые функции без React: на вход данные (Data), месяц, настройки settings/kpi и «сегодня» (Ташкент), на выход цифры.
// Один и тот же расчёт у владельца (вся настройка) и у продавца (урезанный документ: me + peers) — цифры совпадают.
import type { Data, KpiBand, KpiCfg, KpiMode, KpiPeriod, KpiSeller, KpiShift } from "../../lib/types";
import { isLens, monthEnd, planEnv, planPoints, plCalc, type SaleRow } from "../plan/logic";
import { debtsOf, isRepay, type Debt, type Orphan } from "../sales/debts";
import type { SaleX } from "../sales/logic";

/** шкала по умолчанию (решение владельца 18.12.2026): цена одной линзы меньше `to` → сумма за линзу */
export const KPI_DEFAULT_SCALE: KpiBand[] = [
  { to: 100000, a: 5000 }, { to: 200000, a: 10000 }, { to: 350000, a: 20000 }, { to: 600000, a: 35000 },
  { to: 1000000, a: 60000 }, { to: 2000000, a: 100000 }, { to: null, a: 150000 },
];
export const KPI_DEFAULT_PLAN_BONUS = 1000000;
export const KPI_MODES: KpiMode[] = ["off", "shared", "shift"];

const ISO = /^\d{4}-\d\d-\d\d$/;
const todayT = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const utc = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const dayDiff = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 864e5);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isoOr = (v: unknown) => (typeof v === "string" && ISO.test(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const intOr = (v: unknown, def: number) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return isFinite(n) ? Math.round(n) : def; };

// ---------- шкала и линзы ----------
/** строка шкалы для цены одной линзы: первая, у которой цена < to (to = null — последняя); шкала по возрастанию to */
export function lensBand(scale: KpiBand[], unitPrice: number): KpiBand & { i: number } {
  const p = Math.abs(+unitPrice || 0), sc = scale.length ? scale : KPI_DEFAULT_SCALE;
  for (let i = 0; i < sc.length; i++) { const b = sc[i]; if (b.to == null || p < b.to) return { ...b, i }; }
  const i = sc.length - 1; return { ...sc[i], i };
}
/** строка продажи даёт бонус: очковые линзы по cat (isLens раздела «План»/«Продажи»), не погашение, не подарок (sum 0).
 *  Исключение внутри kpiMonth: строка с sum 0 в чеке с пометкой долга — не подарок, а долг (начислится при погашении). */
export const isKpiLens = (s: SaleRow) => isLens(s) && !isRepay(s as SaleX) && (+s.sum || 0) !== 0;
/** число линз в строке: qty < 1 или не число → 1, дробное — вверх; у возврата берётся модуль */
export const lensQty = (s: { qty?: number }) => { const q = Math.abs(Number(s.qty)); return isFinite(q) && q >= 1 ? Math.ceil(q) : 1; };
export const DEPOSIT = /задат|предоплат|аванс/i;
export const checkKeyOf = (s: SaleRow) => s.date + "|" + s.point + "|" + (s.check ? String(s.check) : "_" + s.id); // как в sales/debts.ts

// ---------- настройки ----------
function readPeriod(v: unknown): KpiPeriod | null {
  if (!isObj(v)) return null;
  return { point: str(v.point) || null, from: isoOr(v.from), to: isoOr(v.to) };
}
function readSeller(v: unknown): KpiSeller | null {
  if (!isObj(v)) return null;
  const sid = str(v.sid); if (!sid) return null;
  const p = readPeriod(v)!, o: KpiSeller = { sid, ...p, extra: (Array.isArray(v.extra) ? v.extra : []).map(readPeriod).filter((x): x is KpiPeriod => !!x && !!x.point) };
  const email = str(v.email).toLowerCase(), pay = str(v.pay), emp = str(v.emp);
  if (email) o.email = email; if (pay) o.pay = pay; if (emp) o.emp = emp;
  return o;
}
function readScale(v: unknown): KpiBand[] {
  if (!Array.isArray(v)) return KPI_DEFAULT_SCALE.map((b) => ({ ...b }));
  const out = v.filter(isObj).map((b) => ({ to: b.to == null ? null : intOr(b.to, NaN), a: Math.max(0, intOr(b.a, 0)) })).filter((b) => b.to === null || isFinite(b.to as number));
  out.sort((x, y) => (x.to == null ? 1 : y.to == null ? -1 : (x.to as number) - (y.to as number)));
  return out.length ? out : KPI_DEFAULT_SCALE.map((b) => ({ ...b }));
}
function readShift(v: unknown): KpiShift | null {
  if (!isObj(v)) return null;
  const anchor = isoOr(v.anchor), order = (Array.isArray(v.order) ? v.order : []).map(str).filter(Boolean);
  const override: Record<string, string> = {};
  if (isObj(v.override)) for (const [k, x] of Object.entries(v.override)) if (ISO.test(k) && str(x)) override[k] = str(x);
  return { anchor: anchor || "", order, days: Math.max(1, intOr(v.days, 2)), override };
}
/** нормализация документа settings/kpi без ошибок (битые поля пропускаются). Документ ограниченной роли
 *  ({me, peers} вместо sellers) превращается в тот же вид: sellers = me + peers, cfg.me = sid вошедшего. */
export function readKpiCfg(raw: unknown): KpiCfg | null {
  if (!isObj(raw)) return null;
  const points: Record<string, KpiMode> = {};
  if (isObj(raw.points)) for (const [p, m] of Object.entries(raw.points)) points[p] = KPI_MODES.includes(m as KpiMode) ? (m as KpiMode) : "off";
  const shifts: Record<string, KpiShift> = {};
  if (isObj(raw.shifts)) for (const [p, v] of Object.entries(raw.shifts)) { const s = readShift(v); if (s) shifts[p] = s; }
  let sellers: KpiSeller[] = [], me: string | null | undefined;
  if (Array.isArray(raw.sellers)) sellers = raw.sellers.map(readSeller).filter((x): x is KpiSeller => !!x);
  else if ("me" in raw || "peers" in raw) {
    const m = readSeller(raw.me); me = m ? m.sid : null;
    sellers = [...(m ? [m] : []), ...(Array.isArray(raw.peers) ? raw.peers.map(readSeller).filter((x): x is KpiSeller => !!x && x.sid !== me) : [])];
  }
  // дубль sid — берётся первый (сохранение владельца дубли не пропускает)
  const seen = new Set<string>(); sellers = sellers.filter((s) => (seen.has(s.sid) ? false : (seen.add(s.sid), true)));
  const cfg: KpiCfg = { scale: readScale(raw.scale), planBonus: raw.planBonus == null ? KPI_DEFAULT_PLAN_BONUS : Math.max(0, intOr(raw.planBonus, 0)), points, shifts, sellers };
  if (me !== undefined) cfg.me = me;
  if (typeof raw.updatedAt === "number") cfg.updatedAt = raw.updatedAt;
  return cfg;
}
const cfgCache = new WeakMap<Data, KpiCfg | null>();
/** settings/kpi из данных (null — KPI не настроен: экраны пишут «KPI не настроен») */
export function kpiCfgOf(d: Data): KpiCfg | null {
  if (cfgCache.has(d)) return cfgCache.get(d)!;
  const c = readKpiCfg(d.rows?.settings?.kpi); cfgCache.set(d, c); return c;
}

/** проверка перед сохранением (клиент владельца): ok и ошибки по-русски; cfg — нормализованный документ для записи */
export function validateKpiCfg(raw: unknown): { ok: boolean; errors: string[]; cfg: KpiCfg | null } {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["Настройки KPI: не объект"], cfg: null };
  // шкала
  const sc = raw.scale;
  if (!Array.isArray(sc) || !sc.length) errors.push("Шкала: нет строк");
  else {
    if (sc.length > 12) errors.push("Шкала: не больше 12 строк");
    let prev = -Infinity;
    sc.forEach((b, i) => {
      if (!isObj(b)) { errors.push(`Шкала, строка ${i + 1}: не заполнена`); return; }
      const last = i === sc.length - 1;
      if (last) { if (b.to != null) errors.push("Шкала: у последней строки верхней границы нет (to: null)"); }
      else if (typeof b.to !== "number" || !Number.isInteger(b.to) || b.to <= 0) errors.push(`Шкала, строка ${i + 1}: граница — целое число больше 0`);
      else { if (b.to <= prev) errors.push(`Шкала, строка ${i + 1}: границы должны строго возрастать`); prev = b.to; }
      if (typeof b.a !== "number" || !Number.isInteger(b.a) || b.a < 0 || b.a > 10000000) errors.push(`Шкала, строка ${i + 1}: сумма — целое от 0 до 10 000 000`);
    });
  }
  if (typeof raw.planBonus !== "number" || !Number.isInteger(raw.planBonus) || raw.planBonus < 0 || raw.planBonus > 50000000) errors.push("Надбавка за план: целое от 0 до 50 000 000");
  // режимы точек
  if (raw.points != null && !isObj(raw.points)) errors.push("Режимы точек: не объект");
  if (isObj(raw.points)) for (const [p, m] of Object.entries(raw.points)) if (!KPI_MODES.includes(m as KpiMode)) errors.push(`Точка ${p}: режим «${String(m)}» — нужен off, shared или shift`);
  // продавцы
  const sellers = Array.isArray(raw.sellers) ? raw.sellers : raw.sellers == null ? [] : null;
  if (!sellers) errors.push("Продавцы: не список");
  const sids = new Set<string>(), emails = new Set<string>(), pays = new Set<string>();
  (sellers || []).forEach((s, i) => {
    const w = `Продавец ${i + 1}`;
    if (!isObj(s)) { errors.push(`${w}: не заполнен`); return; }
    const sid = str(s.sid), email = str(s.email).toLowerCase(), pay = str(s.pay);
    if (!sid) errors.push(`${w}: нет id (sid)`); else if (sids.has(sid)) errors.push(`${w}: id ${sid} повторяется`); else sids.add(sid);
    if (!email || !email.includes("@")) errors.push(`${w}: нет почты входа`); else if (emails.has(email)) errors.push(`${w}: эта почта уже у другого продавца`); else emails.add(email);
    if (pay) { if (pays.has(pay)) errors.push(`${w}: эта строка зарплаты уже у другого продавца`); else pays.add(pay); }
    if (!str(s.point)) errors.push(`${w}: не выбрана точка`);
    if (s.emp != null && typeof s.emp !== "string") errors.push(`${w}: сотрудник Face ID — строка`);
    const per: KpiPeriod[] = [{ point: str(s.point), from: s.from as string, to: s.to as string }];
    if (s.extra != null && !Array.isArray(s.extra)) errors.push(`${w}: прежние точки — не список`);
    (Array.isArray(s.extra) ? s.extra : []).forEach((e, j) => {
      if (!isObj(e) || !str(e.point)) { errors.push(`${w}, прежняя точка ${j + 1}: не выбрана точка`); return; }
      per.push({ point: str(e.point), from: e.from as string, to: e.to as string });
    });
    per.forEach((p, j) => {
      const at = j ? `${w}, прежняя точка ${j}` : w;
      if (p.from != null && !ISO.test(p.from)) errors.push(`${at}: дата «с» не дата`);
      if (p.to != null && !ISO.test(p.to)) errors.push(`${at}: дата «по» не дата`);
      if (p.from && p.to && ISO.test(p.from) && ISO.test(p.to) && p.from > p.to) errors.push(`${at}: дата «с» позже даты «по»`);
    });
    // периоды одного продавца не пересекаются (иначе день считался бы на двух точках)
    for (let a = 0; a < per.length; a++) for (let b = a + 1; b < per.length; b++) {
      const A = per[a], B = per[b], aF = A.from || "0000-01-01", aT = A.to || "9999-12-31", bF = B.from || "0000-01-01", bT = B.to || "9999-12-31";
      if (aF <= bT && bF <= aT) errors.push(`${w}: периоды на точках пересекаются`);
    }
  });
  // графики смен
  if (raw.shifts != null && !isObj(raw.shifts)) errors.push("Графики смен: не объект");
  if (isObj(raw.shifts)) for (const [p, v] of Object.entries(raw.shifts)) {
    if (!isObj(v)) { errors.push(`График ${p}: не заполнен`); continue; }
    if (!isoOr(v.anchor)) errors.push(`График ${p}: нет даты старта`);
    if (typeof v.days !== "number" || !Number.isInteger(v.days) || v.days < 1 || v.days > 31) errors.push(`График ${p}: «дней подряд» — целое от 1 до 31`);
    const order = Array.isArray(v.order) ? v.order : null;
    if (!order || !order.length) errors.push(`График ${p}: нет порядка продавцов`);
    else order.forEach((x) => { if (!sids.has(str(x))) errors.push(`График ${p}: продавца ${String(x)} нет в списке`); });
    if (v.override != null && !isObj(v.override)) errors.push(`График ${p}: правки дней — не объект`);
    if (isObj(v.override)) for (const [k, x] of Object.entries(v.override)) {
      if (!ISO.test(k)) errors.push(`График ${p}: правка «${k}» — не дата`);
      if (!sids.has(str(x))) errors.push(`График ${p}, ${k}: продавца ${String(x)} нет в списке`);
    }
  }
  const cfg = readKpiCfg(raw);
  if (cfg) delete cfg.me;
  return { ok: !errors.length, errors, cfg };
}

// ---------- продавцы, точки, смены ----------
/** все периоды продавца: основной + прежние (extra) */
export const periodsOf = (s: KpiSeller): KpiPeriod[] => [{ point: s.point, from: s.from, to: s.to }, ...(s.extra || [])].filter((p) => !!p.point);
const covers = (p: KpiPeriod, day: string) => (!p.from || p.from <= day) && (!p.to || day <= p.to);
/** точка продавца на день (null — в этот день не числится) */
export const sellerPointOn = (s: KpiSeller, day: string) => periodsOf(s).find((p) => covers(p, day))?.point || null;
/** продавцы точки на день, по возрастанию sid */
export const sellersOn = (cfg: KpiCfg, point: string, day: string) => cfg.sellers.filter((s) => sellerPointOn(s, day) === point).map((s) => s.sid).sort();
/** продавец дня по графику смен точки: правка дня важнее; до даты старта и без графика — null («уточнить») */
export function shiftSeller(cfg: KpiCfg, point: string, date: string): string | null {
  const sh = cfg.shifts[point];
  if (!sh) return null;
  if (sh.override && sh.override[date]) return sh.override[date];
  if (!sh.anchor || !sh.order.length || date < sh.anchor) return null;
  const k = Math.floor(dayDiff(sh.anchor, date) / Math.max(1, sh.days || 2));
  return sh.order[k % sh.order.length];
}
export const modeOf = (cfg: KpiCfg, point: string): KpiMode => cfg.points[point] || "off";

/** деление суммы поровну: целые суммы, остаток — продавцу с меньшим sid (sids уже по возрастанию); знак сохраняется */
export function splitEven(amount: number, sids: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!sids.length) return out;
  const sg = amount < 0 ? -1 : 1, a = Math.abs(Math.round(amount)), base = Math.floor(a / sids.length);
  sids.forEach((s, i) => { out[s] = sg * (base + (i === 0 ? a - base * sids.length : 0)) || 0; });
  return out;
}

// ---------- расчёт месяца ----------
export interface KpiItem {
  id: string; date: string; point: string; product: string; check?: string;
  qty: number; unit: number; a: number; bonus: number;
  /** normal — в день продажи; debt — долг (бонус в месяце погашения); deposit — задаток без строки долга (ждёт, пока владелец не разберёт) */
  kind: "normal" | "debt" | "deposit";
  closedAt?: string | null;
}
export interface KpiBandRow { to: number | null; a: number; n: number; sum: number }
export interface KpiDay { bonus: number; lenses: number; sellers: string[]; unclear: boolean; nobody: boolean }
export interface KpiPlan { total: number; fact: number; pct: number; hit: boolean; forecast: number; forecastHit: boolean | null; closed: boolean }
export interface KpiPointRes {
  point: string; mode: KpiMode; lenses: number; bonus: number;
  pending: { n: number; sum: number; items: KpiItem[] };
  byBand: KpiBandRow[]; days: Record<string, KpiDay>; items: KpiItem[];
  /** бонус дней, когда на точке не числится ни один продавец */
  nobody: { sum: number; days: string[] };
  plan: KpiPlan;
}
export interface KpiSellerRes {
  sid: string; pay?: string;
  /** точка надбавки за план: где числится на последний день месяца (или на сегодня, если месяц идёт) */
  point: string | null; mode: KpiMode;
  lenses: number; lens: number;
  pending: { n: number; sum: number };
  plan: KpiPlan | null; planBonus: number; total: number;
  /** дни, когда продавец дня не определён (до старта графика, без графика) — бонус дня поделён, владелец уточняет */
  unclearDays: string[];
  byPoint: Record<string, { lens: number; lenses: number; days: string[] }>;
}
export interface KpiMonth {
  M: string; on: boolean; today: string;
  points: Record<string, KpiPointRes>;
  sellers: Record<string, KpiSellerRes>;
  nobody: { sum: number; days: { point: string; date: string; sum: number }[] };
  /** погашения месяца без найденной продажи (точки с KPI) — бонуса не дают, владельцу «не сопоставлено» */
  orphans: Orphan[];
}

const debtCache = new WeakMap<object, { byKey: Map<string, Debt>; orphans: Orphan[]; zeros: Map<string, SaleX[]> }>();
/** долги из пометок продаж по ключу чека, погашения без продажи и строки с sum 0 в чеках с долгом (кэш на массив продаж) */
export function debtIndex(sales: SaleX[]) {
  let x = debtCache.get(sales);
  if (!x) {
    const info = debtsOf(sales, "0000-01-01", "9999-12-31");
    // строки с sum 0 в чеках с долгом (не погашения): между ними делится долг чека
    const keys = new Set(info.rows.map((r) => r.key)), zeros = new Map<string, SaleX[]>();
    for (const s of sales) {
      if ((+s.sum || 0) !== 0 || isRepay(s)) continue;
      const k = checkKeyOf(s as SaleRow); if (!keys.has(k)) continue;
      const l = zeros.get(k); if (l) l.push(s); else zeros.set(k, [s]);
    }
    x = { byKey: new Map(info.rows.map((r) => [r.key, r])), orphans: info.orphans, zeros };
    debtCache.set(sales, x);
  }
  return x;
}

const emptyPlan = (): KpiPlan => ({ total: 0, fact: 0, pct: 0, hit: false, forecast: 0, forecastHit: null, closed: false });

/** KPI месяца M по точкам и продавцам. cfg = null — KPI не настроен (on: false, всё пусто). */
export function kpiMonth(d: Data, M: string, cfg: KpiCfg | null, today = todayT()): KpiMonth {
  const res: KpiMonth = { M, on: !!cfg, today, points: {}, sellers: {}, nobody: { sum: 0, days: [] }, orphans: [] };
  if (!cfg) return res;
  const from = M + "-01", to = monthEnd(M), sales = d.sales as SaleX[], { byKey, orphans, zeros } = debtIndex(sales);
  const onPoints = Object.keys(cfg.points).filter((p) => cfg.points[p] !== "off");
  // начало KPI: самая ранняя дата периодов продавцов — старые долги до неё не показываются «ожидающими»
  const starts = cfg.sellers.flatMap((s) => periodsOf(s).map((p) => p.from || "0000-01-01")), kpiStart = starts.length ? starts.sort()[0] : from;

  const P = (p: string): KpiPointRes => (res.points[p] ||= {
    point: p, mode: modeOf(cfg, p), lenses: 0, bonus: 0, pending: { n: 0, sum: 0, items: [] },
    byBand: cfg.scale.map((b) => ({ to: b.to, a: b.a, n: 0, sum: 0 })), days: {}, items: [], nobody: { sum: 0, days: [] }, plan: emptyPlan(),
  });
  onPoints.forEach(P);

  // 1. строки линз: начислено в месяце (по точке и дню продажи) и ожидающие оплаты долга
  const acc = new Map<string, { point: string; date: string; bonus: number; lenses: number }>();
  const pend = new Map<string, { point: string; date: string; bonus: number; n: number }>();
  for (const s of sales) {
    if (!s.date || !isLens(s as SaleRow) || isRepay(s) || modeOf(cfg, s.point) === "off") continue;
    const sum = +s.sum || 0, qty = lensQty(s), key = checkKeyOf(s as SaleRow), debt = sum >= 0 ? byKey.get(key) : undefined;
    // sum 0 — подарок, кроме чека, где ничего не оплачено (весь чек в долг) и нет слова «подарок»
    if (sum === 0 && (!debt || debt.paid !== 0 || /подар/i.test(String(s.note || "") + " " + String(s.product || "")))) continue;
    // у строки с долгом цена — полная: оплаченное + доля долга по весу строки в чеке
    let full = sum;
    if (debt && sum > 0) full = sum + Math.round(debt.debt * (debt.paid > 0 ? sum / debt.paid : 1));
    else if (debt) {
      // строки с sum 0 чека делят долг пропорционально price × qty (цена не у всех — поровну); цена строки — не больше price × qty
      const zs = zeros.get(key) || [s], w = (x: SaleX) => Math.max(0, +(x.price || 0)) * lensQty(x), all = zs.every((x) => w(x) > 0);
      const share = all ? (debt.debt * w(s)) / zs.reduce((a, x) => a + w(x), 0) : debt.debt / zs.length;
      full = Math.round(w(s) > 0 ? Math.min(w(s), share) : share);
    }
    const unit = Math.abs(full) / qty, band = lensBand(cfg.scale, unit), sg = sum < 0 ? -1 : 1, bonus = sg * band.a * qty;
    // задаток — по словам в названии товара (в пометках «задаток» пишется и у обычных долгов)
    const kind: KpiItem["kind"] = debt ? "debt" : sum > 0 && DEPOSIT.test(String(s.product || "")) ? "deposit" : "normal";
    const it: KpiItem = { id: s.id, date: s.date, point: s.point, product: String(s.product || ""), qty: sg * qty, unit: Math.round(unit), a: band.a, bonus, kind };
    if (s.check != null && s.check !== "") it.check = String(s.check);
    if (debt) it.closedAt = debt.closedAt;
    const accM = kind === "normal" ? s.date : kind === "debt" && debt!.closedAt ? debt!.closedAt : null;
    if (accM && accM >= from && accM <= to) {
      const pr = P(s.point), k = s.point + "|" + s.date, o = acc.get(k) || { point: s.point, date: s.date, bonus: 0, lenses: 0 };
      o.bonus += bonus; o.lenses += sg * qty; acc.set(k, o);
      pr.items.push(it); pr.lenses += sg * qty; pr.bonus += bonus;
      const br = pr.byBand[band.i]; if (br) { br.n += sg * qty; br.sum += bonus; }
      continue;
    }
    // ожидают (продажа не позже конца месяца и не раньше начала KPI): долг открыт на конец месяца;
    // задаток без строки долга — каждый месяц, пока владелец его не разберёт (не перепишет продажу)
    const wait = kind !== "normal" && s.date <= to && s.date >= kpiStart && (kind === "deposit" || !debt!.closedAt || debt!.closedAt > to);
    if (wait) {
      const pr = P(s.point), k = s.point + "|" + s.date, o = pend.get(k) || { point: s.point, date: s.date, bonus: 0, n: 0 };
      o.bonus += bonus; o.n++; pend.set(k, o);
      pr.pending.n++; pr.pending.sum += bonus; pr.pending.items.push(it);
    }
  }

  // 2. продавцы, у которых есть период на точке с KPI в этом месяце
  for (const s of cfg.sellers) {
    const per = periodsOf(s).filter((p) => modeOf(cfg, p.point!) !== "off" && (!p.from || p.from <= to) && (!p.to || p.to >= from));
    if (!per.length) continue;
    const o: KpiSellerRes = { sid: s.sid, point: null, mode: "off", lenses: 0, lens: 0, pending: { n: 0, sum: 0 }, plan: null, planBonus: 0, total: 0, unclearDays: [], byPoint: {} };
    if (s.pay) o.pay = s.pay;
    res.sellers[s.sid] = o;
  }
  const who = (point: string, date: string): { sids: string[]; unclear: boolean } => {
    const cand = sellersOn(cfg, point, date);
    if (modeOf(cfg, point) !== "shift") return { sids: cand, unclear: false };
    const x = shiftSeller(cfg, point, date);
    if (x && cfg.sellers.some((s) => s.sid === x)) return { sids: [x], unclear: false };
    // продавец дня не определён: делим между продавцами графика, которые в этот день числятся на точке
    // (графика нет — между числящимися на точке) и помечаем «уточнить»; никого — день «без продавца»
    const order = cfg.shifts[point]?.order || [];
    const alt = order.length ? [...new Set(order)].filter((sid) => cand.includes(sid)).sort() : cand;
    return { sids: alt, unclear: alt.length > 0 };
  };
  const S = (sid: string) => res.sellers[sid] || (res.sellers[sid] = { sid, pay: cfg.sellers.find((s) => s.sid === sid)?.pay, point: null, mode: "off", lenses: 0, lens: 0, pending: { n: 0, sum: 0 }, plan: null, planBonus: 0, total: 0, unclearDays: [], byPoint: {} });

  // 3. начислено по дням: делим бонус дня точки
  for (const x of [...acc.values()].sort((a, b) => a.date.localeCompare(b.date) || a.point.localeCompare(b.point))) {
    const pr = P(x.point), w = who(x.point, x.date), day = (pr.days[x.date] ||= { bonus: 0, lenses: 0, sellers: [], unclear: false, nobody: false });
    day.bonus += x.bonus; day.lenses += x.lenses; day.unclear = day.unclear || w.unclear;
    if (!w.sids.length) {
      day.nobody = true; pr.nobody.sum += x.bonus; if (!pr.nobody.days.includes(x.date)) pr.nobody.days.push(x.date);
      res.nobody.sum += x.bonus; res.nobody.days.push({ point: x.point, date: x.date, sum: x.bonus });
      continue;
    }
    day.sellers = [...new Set([...day.sellers, ...w.sids])].sort();
    const part = splitEven(x.bonus, w.sids);
    for (const sid of w.sids) {
      const o = S(sid), bp = (o.byPoint[x.point] ||= { lens: 0, lenses: 0, days: [] });
      o.lens += part[sid]; o.lenses += x.lenses; bp.lens += part[sid]; bp.lenses += x.lenses;
      if (!bp.days.includes(x.date)) bp.days.push(x.date);
      if (w.unclear && !o.unclearDays.includes(x.date)) o.unclearDays.push(x.date);
    }
  }
  // 4. ожидающие — тем же продавцам, что были в день продажи
  for (const x of pend.values()) {
    const w = who(x.point, x.date), part = splitEven(x.bonus, w.sids);
    for (const sid of w.sids) { const o = S(sid); o.pending.sum += part[sid]; o.pending.n += x.n; }
  }

  // 5. план точек — расчёт раздела «План» (plCalc/planPoints), формулы не дублируются
  const env = planEnv(d, today), K = plCalc(env, M), rows = planPoints(env, K, K.c.total);
  for (const p of Object.keys(res.points)) {
    const r = rows.find((x) => x.p === p), pr = res.points[p], total = r ? Math.round(r.pt) : 0, fact = r ? Math.round(r.f) : 0;
    // закрыта до начала месяца (d.closed: точка → последняя рабочая дата); в месяце закрытия план ещё считается
    const closed = !!d.closed?.[p] && d.closed[p] < from, forecast = r ? Math.round(r.st.forecast) : 0;
    pr.plan = { total, fact, pct: total > 0 ? Math.floor((fact / total) * 100) : 0, hit: total > 0 && !closed && fact >= total, forecast, forecastHit: K.past || K.future || total <= 0 || closed ? null : forecast >= total, closed };
  }

  // 6. надбавка за план: один раз в месяц, по точке продавца на последний день месяца (или на сегодня, если месяц идёт)
  const ref = today < from ? from : today > to ? to : today;
  for (const o of Object.values(res.sellers)) {
    const s = cfg.sellers.find((x) => x.sid === o.sid);
    const per = s ? periodsOf(s).filter((p) => (!p.from || p.from <= ref) && (!p.to || p.to >= from)) : [];
    const at = per.find((p) => covers(p, ref)) || per.sort((a, b) => (b.to || "9999").localeCompare(a.to || "9999"))[0];
    o.point = at?.point || null; o.mode = o.point ? modeOf(cfg, o.point) : "off";
    if (o.point && o.mode !== "off") {
      const pr = P(o.point); o.plan = pr.plan;
      o.planBonus = pr.plan.hit ? cfg.planBonus : 0;
    }
    o.total = o.lens + o.planBonus;
  }

  // 7. погашения без продажи — на точках с KPI, в этом месяце
  res.orphans = orphans.filter((x) => x.date >= from && x.date <= to && modeOf(cfg, x.point) !== "off");
  return res;
}

const monthCache = new WeakMap<Data, Map<string, KpiMonth>>();
/** kpiMonth по настройкам из данных, один раз на (d, M, сегодня) — для row() раздела «Платежи» и экранов */
export function kpiMonthOf(d: Data, M: string, today = todayT()): KpiMonth {
  let m = monthCache.get(d);
  if (!m) { m = new Map(); monthCache.set(d, m); }
  const k = M + "|" + today;
  let r = m.get(k);
  if (!r) { r = kpiMonth(d, M, kpiCfgOf(d), today); m.set(k, r); }
  return r;
}

/** экран продавца: только свои цифры (null — связки нет или KPI на его точках выключен) */
export function kpiForSeller(d: Data, M: string, cfg: KpiCfg | null, sid: string | null | undefined, today = todayT()): KpiSellerRes | null {
  if (!cfg || !sid) return null;
  const r = kpiMonth(d, M, cfg, today).sellers[sid];
  return r ? { ...r, pay: undefined } : null;
}

// ---------- слой KPI для строки зарплаты (row() раздела «Платежи») ----------
export interface KpiRowInfo {
  sid: string | null; lens: number; planBonus: number; pending: number; unclear: number;
  /** значения взяты из зафиксированной отметки месяца (paymarks …kpi) */
  frozen: boolean;
  /** живой расчёт (для сравнения с зафиксированным); null — продавца в расчёте нет */
  live: { lens: number; planBonus: number; pending: number; unclear: number } | null;
  /** в надбавках месяца есть строка про бонус/KPI/план — возможен двойной счёт */
  dup: boolean;
}
const DUP = /бонус|kpi|кпи|план|линз/i;
/** KPI строки зарплаты месяца: зафиксированный в отметке важнее живого; живой — только для месяцев не позже текущего.
 *  null — у строки нет продавца KPI и фиксации. */
export function kpiRow(d: Data, itId: string, M: string, mk: { kpi?: { lens: number; planBonus: number; pending: number }; adj?: { n: string; a: number }[] } | null, today = todayT()): KpiRowInfo | null {
  const cfg = kpiCfgOf(d), s = cfg ? cfg.sellers.find((x) => x.pay === itId) : undefined;
  let live: KpiRowInfo["live"] = null;
  // живой KPI — с месяца первого периода продавца (раньше он не числился) и не позже текущего месяца
  const first = s ? periodsOf(s).map((p) => p.from || "0000-01").sort()[0]?.slice(0, 7) : undefined;
  if (cfg && s && M <= today.slice(0, 7) && (!first || M >= first)) {
    const r = kpiMonthOf(d, M, today).sellers[s.sid];
    if (r) live = { lens: r.lens, planBonus: r.planBonus, pending: r.pending.sum, unclear: r.unclearDays.length };
  }
  const fz = mk?.kpi && typeof mk.kpi === "object" ? mk.kpi : null;
  if (!fz && !live) return null;
  const v = fz ? { lens: Math.round(+fz.lens || 0), planBonus: Math.round(+fz.planBonus || 0), pending: Math.round(+fz.pending || 0), unclear: 0 } : live!;
  return { sid: s?.sid || null, ...v, frozen: !!fz, live, dup: (mk?.adj || []).some((x) => DUP.test(String(x?.n || ""))) };
}
