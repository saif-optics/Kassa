// Себестоимость и общие данные продаж — перенос один в один из dev/base.html (costOf, lensCostOf, sgLensDay, itemCostOf, marginOf, сопоставление со складом).
// Отсюда берут расчёты Аналитика, Линзы и Склад.
import type { Data, Entry, Sale } from "../../lib/types";
import { normS, reEsc } from "./util";

export interface S extends Sale {
  cat?: string; product?: string; qty?: number; price?: number; check?: string | number;
  lens?: { type?: string; index?: string; coat?: string; brand?: string } | null;
  cost?: number; batchKey?: string; batchId?: string; sku?: string;
}
/** позиция склада или партии */
export interface BItem { k?: string; m?: string; n?: string; s?: string; g?: string; c?: string; col?: string; pt?: string; q: number; p?: number; cp?: number; note?: string }
export interface Batch { id: string; name?: string; date?: string; file?: string; createdAt?: number; items?: BItem[] }
export interface StockPart { id: string; part?: number; parts?: number; file?: string; date?: string; uploadedAt?: number; total?: number; items?: BItem[]; soldFrom?: string; soldFromPt?: Record<string, string>; src?: Record<string, string> }
export interface LensRuleCfg { k: string; re: string; pair?: number | null; src?: string }
export interface LensCfg { rules?: LensRuleCfg[]; bands?: { k: string; pair: number; max?: number | null }[]; sergeli?: string; updatedAt?: number }
export interface ItemRule { cat: string; name: string; cost?: number; ratio?: number; pack?: { from: number; cost: number }; month?: string }
export interface FinCfg {
  months?: string[]; taxPct?: number; mgr?: { points?: string[]; share?: number }; extra?: Record<string, { n?: string; a?: number; b?: string; f?: string }[]>;
  /** закрытые месяцы цифрами утверждённых отчётов (с 19.12.2026); читать через ctx.hist — там оба формата приведены к FinHist */
  hist?: Record<string, unknown>;
  /** база налога с оборота: all — 4 % со всей выручки с погашениями (по умолчанию, решение владельца 19.12.2026), cashless — с безнала, fact — уплачено по выписке */
  taxBase?: TaxBase;
  /** кредит: тело платежа в долларах (остальное — проценты); note — пометка владельца */
  credit?: { bodyUsd?: number; note?: string };
  /** поправки себестоимости месяца [{n, a, p?}]: a > 0 — себестоимость больше; p — точка */
  cogsAdj?: Record<string, { n?: string; a?: number; p?: string }[]>;
  /** курс доллара месяца (если в строке кредита курса нет и у платежа его нет) */
  rates?: Record<string, number>;
}
export type TaxBase = "all" | "cashless" | "fact";
/** месяц по отчёту владельца (settings/finance.hist[M]), приведённый к одному виду. Старый формат {mgr, rev, tax, cogs, opex, owner, checks, profitAfterTax}:
 *  opProfit = rev − cogs − opex, taxBase "cashless", кредита нет, погашений 0 */
export interface FinHist {
  rev: number; repaid: number; cogs: number; opex: number; opexArts: { n: string; a: number }[]; opProfit: number; tax: number; taxBase: TaxBase;
  /** inOpex — проценты уже внутри opex (статьёй); иначе отдельной строкой после налога */
  credit: { body: number; interest: number; inOpex: boolean; total?: number; rate?: number } | null;
  mgr: number; mgrAdv: number; owner: number; ownerEst: boolean; checks: number; inv: number; note: string; src: string;
}
export interface CogsAdj { n: string; a: number; p?: string }
/** вложение из списка settings/invest (решение владельца 19.12.2026: вложения — только по списку, не по словам названий) */
export interface InvItem { d: string; p: string; n: string; a: number; src: "касса" | "р/с" | "учредитель" }
export interface PlanCfg { months: Record<string, { total?: number; shares?: Record<string, number> }>; sellers: Record<string, string>; off: number[] }

export const DEF_POINTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
export const KASSA_POINTS = ["Премиум", "Яшнабад", "C1"];
export const DEF_CATS = ["Оправы", "Детские оправы", "Очковые линзы", "Солнцезащитные очки", "Контактные линзы", "Растворы и капли", "Аксессуары", "Ремонт и услуги"];
export const PAYS = ["Наличные", "Терминал", "QR/Payme", "Перечисление"];
export const NODET = "Без детализации";

export const normPay = (p: unknown) => {
  const t = normS(p);
  if (!t) return "Наличные";
  if (/терм|карт|uzcard|humo|хумо/.test(t)) return "Терминал";
  if (/переч|безнал/.test(t)) return "Перечисление";
  if (/нал|б\/ч|cash/.test(t)) return "Наличные";
  if (/qr|payme|пейми|click|клик/.test(t)) return "QR/Payme";
  if (/переч|счет|счёт|безнал/.test(t)) return "Перечисление";
  return PAYS.includes(p as string) ? (p as string) : "Наличные";
};
export const payOf = (s: S): Record<string, number> => {
  if (s.pays && typeof s.pays === "object") { const o: Record<string, number> = {}; Object.entries(s.pays).forEach(([k, v]) => { const n = normPay(k); o[n] = (o[n] || 0) + (+v || 0); }); return o; }
  return { [normPay(s.pay)]: +s.sum || 0 };
};
export const discOf = (s: S) => Math.max(0, (+(s.qty || 0)) * (+(s.price || 0)) - (+s.sum || 0));
export const checkKey = (s: S) => s.date + "|" + s.point + "|" + (s.check ? String(s.check) : "_" + s.id);
export const isFrame = (s: S) => /оправ/i.test(s.cat || "") || /оправ/i.test(s.product || "");
export const isContact = (s: S) => /контакт/i.test(s.cat || "") || /контакт|к\/л|однодн|acuvue|air optix|biotrue|dailies/i.test(s.product || "");
export const isLens = (s: S) => /очков.*линз|^линзы$/i.test(s.cat || "") && !isContact(s);
export const unitPrice = (s: S) => +(s.price || 0) || Math.round((+s.sum || 0) / (+(s.qty || 0) || 1));
export const entAmt = (e: Entry) => (typeof e.fact === "number" ? e.fact : +(e.amount || 0));

export interface Margin { rev: number; cogs: number; gross: number; m: number | null; cover: number }
type Match = { b: Batch | null; it: BItem; pri: number; len: number; re: RegExp };

export interface Ctx {
  d: Data;
  sales: S[];
  dayExp: Entry[];
  batches: Batch[];
  stockParts: StockPart[];
  points: string[];
  cats: string[];
  planCfg: PlanCfg;
  lensCfg: LensCfg | null;
  finCfg: FinCfg;
  /** settings/invest.items: битые строки (нет даты, суммы ≤ 0) пропускаются; документа нет — пусто */
  invest: InvItem[];
  /** settings/finance, новые поля (с 19.12.2026; читает только режим current): месяцы по отчёту, база налога, тело кредита в $, поправки себестоимости */
  hist: Record<string, FinHist>;
  taxBase: TaxBase;
  creditBodyUsd: number;
  cogsAdj: Record<string, CogsAdj[]>;
  analyticsOff: number[] | null;
  stockItems: BItem[];
  stockMeta: StockPart | null;
  costOf(s: S): number;
  lensCostOf(s: S): number | null;
  lensRule(s: S): { k: string; pair: number | null; src: string } | null;
  lensBand(s: S): { k: string; pair: number } | null;
  lensRules: { k: string; re: RegExp; pair: number | null; src: string }[];
  hasItemRules: boolean;
  marginOf(l: S[]): Margin;
  matcher(prod: string, price: number, pt: string): Match | null;
}

const docs = <T,>(d: Data, col: string): (T & { id: string })[] => Object.entries(d.rows[col] || {}).map(([id, v]) => ({ ...(v as T), id }));
const one = <T,>(d: Data, id: string): T | null => ((d.rows.settings || {})[id] as T) || null;

const INV_SRC: InvItem["src"][] = ["касса", "р/с", "учредитель"];
/** settings/invest {items:[{d, p, n, a, src}]} → список; дата YYYY-MM-DD и сумма > 0 обязательны, src по умолчанию «касса» */
export function readInvest(raw: unknown): InvItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const out: InvItem[] = [];
  for (const x of items) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>, a = Number(o.a);
    if (typeof o.d !== "string" || !/^\d{4}-\d\d-\d\d$/.test(o.d) || !isFinite(a) || !(a > 0)) continue;
    out.push({ d: o.d, p: String(o.p ?? "").trim(), n: String(o.n ?? "").trim(), a: Math.round(a), src: INV_SRC.includes(o.src as InvItem["src"]) ? (o.src as InvItem["src"]) : "касса" });
  }
  return out;
}

const numOr = (v: unknown, z = 0) => { const x = Number(v); return isFinite(x) ? x : z; };
const TAX_BASES: TaxBase[] = ["all", "cashless", "fact"];
/** один месяц hist → FinHist; без выручки — null (битая запись не показывается) */
export function readHist(raw: unknown): FinHist | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>, rev = numOr(o.rev);
  if (!(rev > 0)) return null;
  const R0 = Math.round, cogs = R0(numOr(o.cogs)), opex = R0(numOr(o.opex));
  const arts = Array.isArray(o.opexArts) ? (o.opexArts as unknown[]).flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const y = x as Record<string, unknown>, a = R0(numOr(y.a)); return a ? [{ n: String(y.n ?? "").trim() || "Без названия", a }] : [];
  }) : [];
  const cr = o.credit && typeof o.credit === "object" ? (o.credit as Record<string, unknown>) : null;
  const credit = cr ? { body: R0(numOr(cr.body)), interest: R0(numOr(cr.interest)), inOpex: cr.inOpex === true, ...(numOr(cr.total) > 0 ? { total: R0(numOr(cr.total)) } : {}), ...(numOr(cr.rate) > 0 ? { rate: numOr(cr.rate) } : {}) } : null;
  return {
    rev: R0(rev), repaid: R0(numOr(o.repaid)), cogs, opex, opexArts: arts,
    opProfit: typeof o.opProfit === "number" && isFinite(o.opProfit) ? R0(o.opProfit) : R0(rev) - cogs - opex,
    tax: R0(numOr(o.tax)), taxBase: TAX_BASES.includes(o.taxBase as TaxBase) ? (o.taxBase as TaxBase) : "cashless", credit,
    mgr: R0(numOr(o.mgr)), mgrAdv: R0(numOr(o.mgrAdv)), owner: R0(numOr(o.owner)), ownerEst: o.ownerEst === true,
    checks: R0(numOr(o.checks)), inv: R0(numOr(o.inv)), note: String(o.note ?? "").trim(), src: String(o.src ?? "").trim() || "отчёт",
  };
}
/** cogsAdj[M] → строки с суммой ≠ 0 */
export function readCogsAdj(raw: unknown): Record<string, CogsAdj[]> {
  const out: Record<string, CogsAdj[]> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [m, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d\d$/.test(m) || !Array.isArray(v)) continue;
    const l = v.flatMap((x) => {
      if (!x || typeof x !== "object") return [];
      const y = x as Record<string, unknown>, a = Math.round(numOr(y.a)); if (!a) return [];
      const r: CogsAdj = { n: String(y.n ?? "").trim() || "Поправка", a }, p = String(y.p ?? "").trim(); if (p) r.p = p; return [r];
    });
    if (l.length) out[m] = l;
  }
  return out;
}

const cache = new WeakMap<Data, Ctx>();
/** ставка налога с оборота из settings/finance.taxPct: число 0–100, иначе 0 (мусор в настройке не даёт NaN) */
export const taxPctOf = (f: FinCfg): number => { const v = Number(f.taxPct); return Number.isFinite(v) && v >= 0 && v <= 100 ? v : 0; };

export function makeCtx(d: Data): Ctx {
  const hit = cache.get(d); if (hit) return hit;
  const sales = d.sales as S[];
  const dayExp = d.entries.filter((e) => e.source === "day" && e.type !== "inc");
  const batches = docs<Batch>(d, "batches");
  const stockParts = docs<StockPart>(d, "stock");
  const sg = one<{ points?: string[]; cats?: string[] }>(d, "sales");
  const points = d.points.slice();
  const cats = (sg && Array.isArray(sg.cats) && sg.cats.length ? sg.cats : DEF_CATS).slice();
  const pc = one<{ months?: PlanCfg["months"]; sellers?: Record<string, string>; off?: number[] }>(d, "plan");
  const planCfg: PlanCfg = { months: pc?.months || {}, sellers: Object.assign({}, pc?.sellers || {}), off: Array.isArray(pc?.off) ? (pc!.off as number[]) : [0] };
  const lensCfg = one<LensCfg>(d, "lensCost");
  const finCfg = one<FinCfg>(d, "finance") || {};
  const invest = readInvest((d.rows.settings || {}).invest);
  const hist: Record<string, FinHist> = {};
  if (finCfg.hist && typeof finCfg.hist === "object") for (const [m, v] of Object.entries(finCfg.hist)) { const h = /^\d{4}-\d\d$/.test(m) ? readHist(v) : null; if (h) hist[m] = h; }
  const taxBase: TaxBase = TAX_BASES.includes(finCfg.taxBase as TaxBase) ? (finCfg.taxBase as TaxBase) : "all";
  const creditBodyUsd = Math.max(0, numOr(finCfg.credit?.bodyUsd)), cogsAdj = readCogsAdj(finCfg.cogsAdj);
  const an = one<{ off?: number[] }>(d, "analytics3");
  const analyticsOff = an && Array.isArray(an.off) ? an.off : null;

  // склад: последняя загрузка (все части с одним uploadedAt)
  const stockGroup = (() => {
    if (!stockParts.length) return [] as StockPart[];
    const up = Math.max(...stockParts.map((p) => p.uploadedAt || 0));
    return stockParts.filter((p) => (p.uploadedAt || 0) === up).sort((a, b) => (a.part || 0) - (b.part || 0));
  })();
  const stockItems = stockGroup.flatMap((p) => p.items || []);
  const stockMeta = stockGroup[0] || null;

  // правила цены линз
  const lensRules = ((lensCfg && lensCfg.rules) || []).map((r) => {
    try { return { k: r.k, re: new RegExp(r.re, "i"), pair: r.pair == null ? null : +r.pair, src: r.src || "" }; } catch { return null; }
  }).filter(Boolean) as Ctx["lensRules"];
  const lensBands = ((lensCfg && lensCfg.bands) || []).filter((b) => b && +b.pair > 0);
  const lensRule = (s: S) => { const t = String(s.product || "").toLowerCase(); return lensRules.find((r) => r.re.test(t)) || null; };
  // вид неизвестен или у вида нет цены — оценка по цене продажи пары
  const lensBand = (s: S) => { const r = lensRule(s); if (r && (r.pair as number) > 0) return null; const p = unitPrice(s); return lensBands.find((b) => b.max == null || p <= +b.max) || null; };
  let dayCache: { ex: Record<string, number>; n: Record<string, number> } | null = null;
  const sgLensDay = (dt: string) => {
    if (!dayCache) {
      const ex: Record<string, number> = {}, n: Record<string, number> = {};
      dayExp.forEach((e) => { if (e.branch === "Сергели" && /линз/i.test(e.name || "") && !/доставк/i.test(e.name || "")) ex[e.date] = (ex[e.date] || 0) + entAmt(e); });
      sales.forEach((s) => { if (s.point === "Сергели" && s.cat === "Очковые линзы" && (+(s.qty || 0)) > 0) n[s.date] = (n[s.date] || 0) + (+(s.qty || 0)); });
      dayCache = { ex, n };
    }
    const c = dayCache; return c.n[dt] && c.ex[dt] ? c.ex[dt] / c.n[dt] : null;
  };
  const lensCostOf = (s: S): number | null => {
    if (s.cat !== "Очковые линзы") return null;
    if (s.point === "Сергели" && lensCfg && lensCfg.sergeli === "journal") return sgLensDay(s.date);
    const r = lensRule(s); if (r && (r.pair as number) > 0) return r.pair;
    const b = lensBand(s); return b ? +b.pair : null;
  };

  // товары без цены закупки на складе: settings/itemCost
  const itemRules = ((one<{ rules?: ItemRule[] }>(d, "itemCost")?.rules) || []);
  const itemMap = new Map<string, ItemRule>(); itemRules.forEach((r) => itemMap.set(r.cat + "|" + r.name, r));
  const itemCostOf = (s: S) => {
    const r = itemMap.get((s.cat || "") + "|" + normS(s.product || "")); if (!r || (r.month && !(s.date || "").startsWith(r.month))) return 0;
    const p = unitPrice(s);
    if (r.pack && p >= +r.pack.from) return +r.pack.cost; if (r.ratio) return Math.round(p * r.ratio); return +(r.cost || 0);
  };

  // сопоставление названия в продаже со складом и партиями: среди совпадений одной длины — с самой близкой ценой продажи
  let matcherFn: Ctx["matcher"] | null = null;
  const getMatcher = (): Ctx["matcher"] => {
    if (matcherFn) return matcherFn;
    const res: Match[] = [];
    const add = (b: Batch | null, it: BItem, pri: number) => [it.m, it.s, it.n].forEach((v) => { const t = normS(v); if (t.length >= 3) res.push({ b, it, pri, len: t.length, re: new RegExp("(^|[^a-zа-я0-9])" + reEsc(t) + "($|[^a-zа-я0-9])", "i") }); });
    stockItems.forEach((it) => add(null, it, 0));
    batches.forEach((b) => (b.items || []).forEach((it) => add(b, it, 1)));
    res.sort((x, y) => y.len - x.len || x.pri - y.pri);
    const memo: Record<string, Match | null> = {};
    matcherFn = (prod, price, pt) => {
      const p = normS(prod), ck = p + "|" + (price || "") + "|" + (pt || ""); if (ck in memo) return memo[ck];
      let best: Match | null = null, bl = 0, bs = Infinity;
      for (const r of res) {
        if (best && r.len < bl) break; if (!r.re.test(p)) continue;
        const sc = r.pri * 1e13 + (+(r.it.cp || 0) > 0 ? 0 : 1e12) + (price && +(r.it.p || 0) ? Math.abs(+(r.it.p || 0) - price) : 1e9) + (pt && r.it.pt && r.it.pt !== pt ? 1e8 : 0);
        if (sc < bs) { bs = sc; best = r; bl = r.len; }
      }
      return (memo[ck] = best);
    };
    return matcherFn;
  };
  const costOf = (s: S): number => {
    if (+(s.cost || 0) > 0) return +(s.cost as number);
    { const lc = lensCostOf(s); if (lc != null) return lc; }
    const m = getMatcher()(s.product || "", unitPrice(s), s.point);
    return m && +(m.it.cp || 0) > 0 ? +(m.it.cp as number) : itemCostOf(s);
  };
  const marginOf = (l: S[]): Margin => {
    let rev = 0, cogs = 0, all = 0;
    l.forEach((s) => { all += +s.sum || 0; const c = costOf(s); if (c) { rev += +s.sum || 0; cogs += c * (+(s.qty || 0)); } });
    return { rev, cogs, gross: rev - cogs, m: rev ? (rev - cogs) / rev : null, cover: all ? rev / all : 0 };
  };

  const ctx: Ctx = { d, sales, dayExp, batches, stockParts, points, cats, planCfg, lensCfg, finCfg, invest, hist, taxBase, creditBodyUsd, cogsAdj, analyticsOff, stockItems, stockMeta, costOf, lensCostOf, lensRule, lensBand, lensRules, hasItemRules: itemMap.size > 0, marginOf, matcher: (a, b, c) => getMatcher()(a, b, c) };
  cache.set(d, ctx);
  return ctx;
}
