// Расчёты «Склада»: маржа (marginData), склад из файла (stockSold, список), и разбор файлов Excel.
// Перенос один в один из dev/base.html.
import { NODET, unitPrice, type BItem, type Ctx, type S } from "../analytics/cost";
import { filtered, type Card, type Flt } from "../analytics/base";
import { dShort, fmt, fmtM, normS, pctF, sum } from "../analytics/util";
import { RECON_PTS, allRecon, ovOf, ptFrom } from "./pointRecon";

// ---------- маржа ----------
export interface MGroup { k: string; rev: number; revC: number; cogs: number; n: number; u: number; uC: number; cp?: number; gp: number; mg: number | null; cov: number }
export function mGroup(c: Ctx, list: S[], keyFn: (s: S) => string): MGroup[] {
  const m: Record<string, MGroup> = {};
  list.forEach((s) => {
    const k = keyFn(s); const o = m[k] || (m[k] = { k, rev: 0, revC: 0, cogs: 0, n: 0, u: 0, uC: 0, gp: 0, mg: null, cov: 0 });
    const sm = +s.sum || 0, q = +(s.qty || 0); o.rev += sm; o.n++; o.u += q; const cc = c.costOf(s); if (cc) { o.revC += sm; o.cogs += cc * q; o.uC += q; o.cp = cc; }
  });
  return Object.values(m).map((o) => Object.assign(o, { gp: o.revC - o.cogs, mg: o.revC ? (o.revC - o.cogs) / o.revC : null, cov: o.rev ? o.revC / o.rev : 0 }));
}
export function marginData(c: Ctx, F: Flt) {
  const all = filtered(c, F), list = all.filter((s) => s.cat !== NODET && s.cat !== "Погашения долгов");
  const tot = mGroup(c, list, () => "all")[0] || { k: "all", rev: 0, revC: 0, cogs: 0, gp: 0, mg: null, cov: 0, n: 0, u: 0, uC: 0 };
  const pts = mGroup(c, list, (s) => s.point);
  const ptsOrd = c.points.map((p) => pts.find((o) => o.k === p)).filter(Boolean).concat(pts.filter((o) => !c.points.includes(o.k))) as MGroup[];
  const cats = mGroup(c, list, (s) => s.cat || "Без категории").sort((a, b) => b.gp - a.gp || b.rev - a.rev);
  const prods = mGroup(c, list.filter((s) => c.costOf(s)), (s) => s.product || "");
  const miss = mGroup(c, list.filter((s) => !c.costOf(s)), (s) => s.product || "").sort((a, b) => b.rev - a.rev);
  const nodet = sum(all.filter((s) => s.cat === NODET || s.cat === "Погашения долгов"), (s) => +s.sum || 0);
  return { tot, pts: ptsOrd, cats, prods, miss, nodet };
}

// ---------- склад из файла ----------
export const PLACE_ORDER = ["Склад", "Премиум", "Яшнабад", "Сергели", "C1"];
export const placesOf = (items: BItem[]) => [...new Set(items.map((i) => i.pt || "Без места"))].sort((a, b) => (PLACE_ORDER.indexOf(a) + 1 || 99) - (PLACE_ORDER.indexOf(b) + 1 || 99));
/** продано по позициям: считается один раз на контекст (дорого: сверка точек + подбор продаж) — все виды Склада берут один и тот же Map; менять его нельзя */
const soldCache = new WeakMap<Ctx, Map<BItem, number>>();
export function stockSold(c: Ctx) {
  const h = soldCache.get(c); if (h) return h;
  const m = stockSoldCalc(c); soldCache.set(c, m); return m;
}
function stockSoldCalc(c: Ctx) {
  const meta = c.stockMeta, m = new Map<BItem, number>(); if (!meta) return m;
  // точки из RECON_PTS — по сверке «Склад → Касса» (позиция своей точки); остальные места — через общий matcher
  allRecon(c, ovOf(c)).forEach((r) => r.lines.forEach((l) => { if (l.sold) m.set(l.it, l.sold); }));
  c.sales.forEach((s) => { const r = c.matcher(s.product || "", unitPrice(s), s.point); if (!r || r.b !== null || RECON_PTS.includes(r.it.pt || "")) return; const from = ptFrom(meta, r.it.pt || ""); if (from && s.date < from) return; m.set(r.it, (m.get(r.it) || 0) + (+(s.qty || 0))); });
  return m;
}
export function stockView(c: Ctx, place: string) {
  const all = c.stockItems, meta = c.stockMeta!;
  const places = placesOf(all), src = meta.src || {}, from = meta.soldFrom || meta.date || "";
  const fromT = place !== "all" ? "Продано с " + dShort(ptFrom(meta, place)) : places.some((p) => ptFrom(meta, p) !== from) ? "Продано с загрузки точки" : "Продано с " + dShort(from);
  const sold = stockSold(c);
  const items = place === "all" ? all : all.filter((i) => (i.pt || "Без места") === place);
  const q = (i: BItem) => +i.q || 0;
  const Q = sum(items, q), vC = sum(items, (i) => q(i) * (+(i.cp || 0))), vP = sum(items, (i) => q(i) * (+(i.p || 0))), soldQ = sum(items, (i) => sold.get(i) || 0);
  const pr = places.map((p) => { const it = all.filter((i) => (i.pt || "Без места") === p); const cc = sum(it, (i) => q(i) * (+(i.cp || 0))), v = sum(it, (i) => q(i) * (+(i.p || 0))), n = sum(it, q), s = sum(it, (i) => sold.get(i) || 0); return { p, src: src[p] || "", pos: it.length, n, c: cc, v, mk: cc ? (v - cc) / cc : null, s }; });
  const QA = sum(all, q);
  const cats = [...new Set(all.map((i) => i.c || "Без категории"))].sort();
  const cell = (cat: string, p?: string) => sum(all.filter((i) => (i.c || "Без категории") === cat && (!p || (i.pt || "Без места") === p)), q);
  const gm: Record<string, { k: string; n: number; q: number; vc: number; vp: number; s: number }> = {};
  items.forEach((i) => { const k = i.g || i.c || "Без группы"; const o = gm[k] || (gm[k] = { k, n: 0, q: 0, vc: 0, vp: 0, s: 0 }); o.n++; o.q += q(i); o.vc += q(i) * (+(i.cp || 0)); o.vp += q(i) * (+(i.p || 0)); o.s += sold.get(i) || 0; });
  const groups = Object.values(gm).sort((a, b) => b.vc - a.vc || b.q - a.q);
  const sorted = [...items].sort((a, b) => (sold.get(b) || 0) - (sold.get(a) || 0) || (PLACE_ORDER.indexOf(a.pt || "") - PLACE_ORDER.indexOf(b.pt || "")) || String(a.g || "").localeCompare(String(b.g || "")) || String(a.m || a.n || "").localeCompare(String(b.m || b.n || ""), undefined, { numeric: true }));
  const cards: Card[] = [
    { id: 0, label: place === "all" ? "Товаров всего" : "Товаров: " + place, v: fmt(Q) + " шт", d: `${fmt(items.length)} позиций по файлу`, main: true },
    { id: 0, label: "Сумма закупки", v: fmt(vC) + " сум", d: items.some((i) => !+(i.cp || 0)) ? `без цены покупки: ${items.filter((i) => !+(i.cp || 0)).length} поз.` : "у всех есть цена покупки" },
    { id: 0, label: "Сумма продажи", v: fmt(vP) + " сум", d: vC && vP ? `наценка ${pctF((vP - vC) / vC)} · маржа ${pctF((vP - vC) / vP)}` : "" },
    { id: 0, label: fromT, v: fmt(soldQ) + " шт", d: `примерно сейчас: ${fmt(Q - soldQ)} шт` },
  ];
  return { places, src, from, fromT, sold, items, sorted, Q, vC, vP, soldQ, pr, QA, cats, cell, groups, cards, meta, all };
}
/** Сводка «остатки по местам» (блок над видами «Остатки Billz» и «Файл склада»). Только чтение: stockSold и ptFrom не меняются.
 *  Количество с минусом входит как есть (как «≈ Сейчас» в файле), суммы без обрезки в ноль. today — YYYY-MM-DD (пояс Ташкента), снаружи. */
export const STALE_DAYS = 30;
export interface PlaceSum {
  p: string; pos: number; qSnap: number; sold: number; qNow: number; costSnap: number; retailSnap: number; costNow: number; retailNow: number;
  src: string; from: string; stale: boolean; neg: number; negQ: number; noCost: number; noPrice: number;
}
export interface PlacesSummary { rows: PlaceSum[]; total: PlaceSum; empty: { p: string; src: string }[] }
const fin = (x: unknown) => { const v = +(x as number); return Number.isFinite(v) ? v : 0; };
const dayN = (d: string) => (/^\d{4}-\d\d-\d\d/.test(d) ? Date.parse(d.slice(0, 10) + "T00:00:00Z") : NaN);
export function placeSummary(c: Ctx, today: string): PlacesSummary | null {
  const meta = c.stockMeta; if (!meta) return null;
  const items = c.stockItems, src = meta.src || {}, sold = stockSold(c), t = dayN(today);
  const rows: PlaceSum[] = placesOf(items).map((p) => {
    const it = items.filter((i) => (i.pt || "Без места") === p), from = ptFrom(meta, p), f = dayN(from);
    const o: PlaceSum = { p, pos: it.length, qSnap: 0, sold: 0, qNow: 0, costSnap: 0, retailSnap: 0, costNow: 0, retailNow: 0, src: src[p] || "", from, stale: p !== "Без места" && !isNaN(f) && !isNaN(t) && Math.round((t - f) / 864e5) > STALE_DAYS, neg: 0, negQ: 0, noCost: 0, noPrice: 0 };
    it.forEach((i) => {
      const q = fin(i.q), s = sold.get(i) || 0, cp = fin(i.cp), pr = fin(i.p), now = q - s; // не число в цене/количестве — 0 (и «без цены»)
      o.qSnap += q; o.sold += s; o.qNow += now; o.costSnap += q * cp; o.retailSnap += q * pr; o.costNow += now * cp; o.retailNow += now * pr;
      if (now < 0) { o.neg++; o.negQ += now; } if (!cp) o.noCost++; if (!pr) o.noPrice++;
    });
    return o;
  });
  const total = rows.reduce((a, r) => ({ ...a, pos: a.pos + r.pos, qSnap: a.qSnap + r.qSnap, sold: a.sold + r.sold, qNow: a.qNow + r.qNow, costSnap: a.costSnap + r.costSnap, retailSnap: a.retailSnap + r.retailSnap, costNow: a.costNow + r.costNow, retailNow: a.retailNow + r.retailNow, stale: a.stale || r.stale, neg: a.neg + r.neg, negQ: a.negQ + r.negQ, noCost: a.noCost + r.noCost, noPrice: a.noPrice + r.noPrice }),
    { p: "Всего", pos: 0, qSnap: 0, sold: 0, qNow: 0, costSnap: 0, retailSnap: 0, costNow: 0, retailNow: 0, src: "", from: "", stale: false, neg: 0, negQ: 0, noCost: 0, noPrice: 0 } as PlaceSum);
  const have = new Set(rows.map((r) => r.p)), empty = Object.keys(src).filter((p) => !have.has(p)).map((p) => ({ p, src: String(src[p] || "") }));
  return { rows, total, empty };
}
export const stockSearch = (items: BItem[], qy: string) => { const q = normS(qy); return items.filter((i) => !q || normS([i.m, i.n, i.s, i.g, i.c, i.col, i.pt].join(" ")).includes(q)); };
// ---------- разбор файлов Excel ----------
const COLRULES: [string, RegExp][] = [["cp", /покуп|постав|закуп|себест|вход|закупоч/], ["p", /продаж|розн|цена/], ["q", /кол-?во|колич|шт\b|^шт|остат|кол\./], ["m", /модел/], ["s", /артикул|sku|^код|штрих|баркод/], ["n", /наимен|товар|назван|позици/], ["g", /групп/], ["c", /катег|^тип|вид товар/], ["col", /цвет/], ["pt", /^место|магазин|точк|филиал|локац/]];
function mapHeader(row: unknown[]) {
  const map: Record<string, number> = {};
  row.forEach((v, i) => { const t = normS(v); if (!t) return; for (const [k, re] of COLRULES) { if (map[k] == null && re.test(t)) { map[k] = i; break; } } });
  return map;
}
/** лист Excel → позиции; X — модуль xlsx (подключается по требованию) */
export function parseSheet(X: { utils: { sheet_to_json: (ws: unknown, o: unknown) => unknown[][] } }, ws: unknown, opt?: { zero?: boolean }): { items: BItem[]; err?: string } {
  opt = opt || {};
  const rows = X.utils.sheet_to_json(ws, { header: 1, raw: true, blankrows: false, defval: null });
  let hi = -1, map: Record<string, number> | null = null;
  for (let i = 0; i < Math.min(rows.length, 25); i++) { const m = mapHeader(rows[i] || []); if (m.q != null && (m.m != null || m.n != null || m.s != null)) { hi = i; map = m; break; } }
  if (hi < 0 || !map) return { items: [], err: "Не нашёл строку заголовков: нужны столбцы с количеством и моделью, артикулом или наименованием." };
  const num = (v: unknown) => { if (typeof v === "number") return v; const n = parseFloat(String(v == null ? "" : v).replace(/\s/g, "").replace(",", ".")); return isNaN(n) ? 0 : n; };
  const items: BItem[] = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || []; const g = (k: string) => (map![k] != null ? r[map![k]] : null);
    const q = Math.round(num(g("q"))); const m = g("m"), n = g("n"), s = g("s");
    if (q < 0 || !(m || n || s)) continue;
    if (!q && !(opt.zero && (num(g("cp")) || num(g("p"))))) continue;
    if (/^итог|^всего/i.test(String(n || m || s))) continue;
    const it: BItem = { k: "i" + items.length, q };
    if (m != null && m !== "") it.m = String(m).trim(); if (n != null && n !== "") it.n = String(n).trim(); if (s != null && s !== "") it.s = String(s).trim();
    (["g", "c", "col", "pt"] as const).forEach((k) => { const v = g(k); if (v != null && v !== "") it[k] = String(v).trim(); });
    const p = Math.round(num(g("p"))), cp = Math.round(num(g("cp"))); if (p) it.p = p; if (cp) it.cp = cp;
    items.push(it);
  }
  return { items };
}
export function mergeStock(items: BItem[]): BItem[] {
  const m = new Map<string, BItem>();
  items.forEach((it) => {
    const key = [it.pt, it.s, it.m, it.n, it.col].map(normS).join("|"); const o = m.get(key);
    if (o) { o.q = (+o.q || 0) + (+it.q || 0); if (!o.cp && it.cp) o.cp = it.cp; if (!o.p && it.p) o.p = it.p; if (!o.g && it.g) o.g = it.g; if (!o.c && it.c) o.c = it.c; }
    else m.set(key, Object.assign({}, it));
  });
  return [...m.values()].map((it, i) => Object.assign(it, { k: "s" + i }));
}
export { fmtM };
