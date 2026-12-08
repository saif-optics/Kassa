// СТАРЫЙ подбор «Склад → Касса» (до 08.12.2026) — копия src/features/stock-margin/pointRecon.ts на коммите d380290.
// Только для сравнения старого и нового подбора на живой выгрузке: npx tsx scripts/stock-recon-check.ts <папка> --legacy.
// Сайт этот файл не импортирует; удалить после приёмки нового подбора. Из сайта берутся только типы, хелперы скопированы.
import type { BItem, Ctx, S, StockPart } from "../../src/features/analytics/cost";

// ── хелперы из analytics/cost.ts и analytics/util.ts (копии на d380290) ──
const NODET = "Без детализации";
const normS = (s: unknown) => String(s == null ? "" : s).toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
const isContact = (s: S) => /контакт/i.test(s.cat || "") || /контакт|к\/л|однодн|acuvue|air optix|biotrue|dailies/i.test(s.product || "");
const isLens = (s: S) => /очков.*линз|^линзы$/i.test(s.cat || "") && !isContact(s);
const unitPrice = (s: S) => +(s.price || 0) || Math.round((+s.sum || 0) / (+(s.qty || 0) || 1));

export const RECON_PTS = ["Яшнабад", "Сергели", "C1", "Премиум"];
export type Kind = "sku" | "name" | "cat" | "manual" | "approx" | "pick" | "none" | "skip";
export interface PtLine { it: BItem; loaded: number; sold: number; left: number }
/** s = null только у «neg», если списанных продаж не нашлось (на деле не бывает: берётся последняя списанная) */
export interface PtIssue { key: string; s: S | null; it: BItem | null; kind: "approx" | "none" | "neg"; alt: BItem[]; else?: { pt: string; q: number }[]; why: string }
export interface PtRecon { pt: string; from: string; src: "file" | "billz"; pos: number; loaded: number; sold: number; left: number; nSales: number; green: number; yellow: number; red: number; status: "ok" | "warn" | "err" | "none"; lines: PtLine[]; issues: PtIssue[] }
/** ключ продажи → k позиции; null = «нет на складе» (подтверждено) */
export type Overrides = Record<string, string | null>;

export const matchKey = (pt: string, product: string, price: number) => pt + "|" + normS(product) + "|" + Math.round(price || 0);
export const ptFrom = (meta: StockPart | null, pt: string) => (meta?.soldFromPt?.[pt]) || meta?.soldFrom || meta?.date || "";

const SKIP_CATS = ["Ремонт и услуги", NODET, "Погашения долгов"];
const STOP = new Set("оправа оправы опр детская детские дет муж жен мужская женская очки с з сз солнцезащитные солнце опись и др металл metal пластик plastik new pl pc мет шт".split(" "));
const STRICT: Record<string, string[]> = { "оправы": ["оправы"], "детские оправы": ["детские оправы"], "солнцезащитные очки": ["очки с/з", "солнцезащитные очки"] };
const OTHER = ["аксессуары", "готовая оптика", "оправы"]; // остальные категории продаж (аксессуары, растворы, готовая оптика, пустая)
const toks = (t: unknown) => normS(t).replace(/[^a-zа-я0-9]+/g, " ").split(" ").filter((w) => w && !STOP.has(w));
const lev = (a: string, b: string) => {
  const d: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; } }
  return d[b.length];
};
const sim = (a: string, b: string) => {
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return 0.9;
  return 1 - lev(a, b) / Math.max(a.length, b.length);
};
const aliasOf = (it: BItem) => [...new Set([...toks(it.m), ...String(it.n || "").split(/[/,;]/).flatMap(toks), ...toks(it.s)])];
const catOk = (cat: string | undefined, ic: string | undefined) => {
  return (STRICT[normS(cat)] || OTHER).includes(normS(ic));
};
const eqP = (p: number, it: BItem) => { const x = +(it.p || 0); return !!x && Math.abs(p - x) <= Math.max(1000, x * 0.01); };
const nearP = (p: number, it: BItem) => { const x = +(it.p || 0); return !!x && Math.abs(p - x) <= x * 0.15; };
const fmtN = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, " ");

function latestParts(c: Ctx) {
  if (!c.stockParts.length) return [] as StockPart[];
  const up = Math.max(...c.stockParts.map((p) => p.uploadedAt || 0));
  return c.stockParts.filter((p) => (p.uploadedAt || 0) === up);
}

interface Cand { it: BItem; sku: boolean; strong: boolean; weak: boolean; generic: boolean; eq: boolean; near: boolean; cat: boolean }
const cand = (s: S, st: string[], p: number, it: BItem, al: string[]): Cand => {
  const generic = !st.length;
  let ns = 0; if (!generic) for (const a of st) for (const b of al) ns = Math.max(ns, sim(a, b));
  return { it, sku: !!(s.sku && it.s && normS(s.sku) === normS(it.s)), strong: !generic && ns >= 0.8, weak: !generic && ns >= 0.6 && ns < 0.8, generic, eq: eqP(p, it), near: nearP(p, it), cat: catOk(s.cat, it.c) };
};

export function pointRecon(c: Ctx, pt: string, ov: Overrides): PtRecon {
  const items = c.stockItems.filter((i) => (i.pt || "") === pt && normS(i.c) !== "очковые линзы" && !/^линз|^linza/i.test(i.m || "")), from = ptFrom(c.stockMeta, pt);
  const src: "file" | "billz" = latestParts(c).some((p) => p.file === "Billz" && (p.items || []).some((i) => (i.pt || "") === pt)) ? "billz" : "file";
  const alias = new Map<BItem, string[]>(items.map((i) => [i, aliasOf(i)]));
  const others = c.stockItems.filter((i) => (i.pt || "") !== pt), oAlias = new Map<BItem, string[]>();
  const sales = c.sales.filter((s) => s.point === pt && s.date >= from && !isLens(s) && !isContact(s) && !SKIP_CATS.includes(s.cat || "") && !!normS(s.product))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)));
  const sold = new Map<BItem, number>(), last = new Map<BItem, S>();
  const byK = new Map<string, BItem>(); items.forEach((i) => { if (i.k != null) byK.set(String(i.k), i); });
  const issues: PtIssue[] = []; let green = 0, yellow = 0, red = 0;
  const left = (it: BItem) => (+it.q || 0) - (sold.get(it) || 0);
  const take = (it: BItem, s: S) => { sold.set(it, (sold.get(it) || 0) + (+(s.qty || 0))); if ((+(s.qty || 0)) > 0) last.set(it, s); };

  for (const s of sales) {
    const ret = (+(s.qty || 0)) <= 0; // возврат: списывает молча, в зелёные/жёлтые/красные не считается
    const p = unitPrice(s), key = matchKey(pt, s.product || "", p), st = toks(s.product), o0 = ov[key] as unknown;
    const o = o0 && typeof o0 === "object" ? String((o0 as { k?: unknown }).k) : (o0 as string | null | undefined); // новые подтверждения — объект {k, s, m, p}
    if (o === null) continue; // подтверждено «нет на складе»
    if (typeof o === "string" && byK.has(o)) { take(byK.get(o)!, s); if (!ret) green++; continue; }
    const cs = items.map((it) => cand(s, st, p, it, alias.get(it)!)).filter((x) => !(x.generic && !x.cat));
    let best: Cand | null = null, bs = -Infinity, br = -Infinity;
    for (const x of cs) {
      const rem = left(x.it);
      const sc = (x.sku ? 1000 : 0) + (x.strong ? 100 : x.weak ? 50 : x.generic ? 0 : -100) + (x.eq ? 30 : x.near ? 10 : -30) + (x.cat ? 20 : -40) + Math.min(5, Math.max(0, rem));
      if (sc > bs || (sc === bs && rem > br)) { best = x; bs = sc; br = rem; }
    }
    if (best && (best.sku || (best.strong && best.eq && best.cat))) { take(best.it, s); if (!ret) green++; continue; }
    const pe = cs.filter((x) => x.cat && x.eq);
    if (best && best.generic && best.cat && best.eq && pe.length === 1) { take(best.it, s); if (!ret) green++; continue; } // единственная по категории и цене
    if (best && bs >= 20) {
      const b = best; take(b.it, s); if (ret) continue; yellow++;
      if (b.generic) {
        const near = !pe.length, pool = near ? cs.filter((x) => x.cat && x.near).sort((x, y) => Math.abs(p - +(x.it.p || 0)) - Math.abs(p - +(y.it.p || 0))) : pe.sort((x, y) => left(y.it) - left(x.it));
        issues.push({ key, s, it: b.it, kind: "approx", alt: pool.filter((x) => x.it !== b.it).slice(0, 5).map((x) => x.it), why: near ? `название общее, ближайшая цена: ${fmtN(+(b.it.p || 0))} (из ${pool.length})` : `название общее, взята позиция с наибольшим остатком из ${pool.length} по цене ${fmtN(p)}` });
      } else {
        const dp = (x: Cand) => Math.abs(p - +(x.it.p || 0));
        const alt = [...cs.filter((x) => x.it !== b.it && x.strong).sort((x, y) => dp(x) - dp(y)), ...pe].map((x) => x.it).filter((it, i, a) => it !== b.it && a.indexOf(it) === i).slice(0, 5);
        issues.push({ key, s, it: b.it, kind: "approx", alt, why: b.eq || !+(b.it.p || 0) ? "название похоже, но не точное совпадение" : `похоже по названию, цена другая: ${fmtN(+(b.it.p || 0))}` });
      }
      continue;
    }
    if (ret) continue; // возврат без подбора — молча пропускаем
    // красный: у точки нет похожей позиции; подсказка — где она есть
    red++;
    const el = new Map<string, number>();
    for (const it of others) {
      if (!oAlias.has(it)) oAlias.set(it, aliasOf(it));
      const x = cand(s, st, p, it, oAlias.get(it)!);
      if ((x.strong && x.eq) || (x.generic && x.cat && x.eq)) { const k = it.pt || "Без места"; el.set(k, (el.get(k) || 0) + (+it.q || 0)); }
    }
    const e = [...el].map(([pt2, q]) => ({ pt: pt2, q }));
    issues.push({ key, s, it: null, kind: "none", alt: pe.slice(0, 5).map((x) => x.it), else: e.length ? e : undefined, why: "нет похожей позиции" });
  }

  const lines: PtLine[] = items.map((it) => ({ it, loaded: +it.q || 0, sold: sold.get(it) || 0, left: left(it) }));
  lines.forEach((l, ix) => { if (l.left < 0) { red++; issues.push({ key: "neg|" + (l.it.k ?? ix), s: last.get(l.it) || null, it: l.it, kind: "neg", alt: [], why: l.sold ? "остаток ушёл в минус" : "в снимке остаток отрицательный" }); } });
  const rank = (x: PtIssue) => (x.kind === "approx" ? 1 : 0), dt = (x: PtIssue) => x.s?.date || "";
  issues.sort((a, b) => rank(a) - rank(b) || (dt(a) < dt(b) ? -1 : dt(a) > dt(b) ? 1 : 0));
  const loaded = lines.reduce((a, l) => a + l.loaded, 0), soldT = lines.reduce((a, l) => a + l.sold, 0), nSales = sales.length;
  return { pt, from, src, pos: items.length, loaded, sold: soldT, left: loaded - soldT, nSales, green, yellow, red, status: red > 0 ? "err" : yellow > 0 ? "warn" : nSales > 0 ? "ok" : "none", lines, issues };
}

/** сверка по точкам из RECON_PTS, у которых есть позиции (без кэша) */
export function allReconLegacy(c: Ctx, ov: Overrides): PtRecon[] {
  return RECON_PTS.filter((pt) => c.stockItems.some((i) => (i.pt || "") === pt)).map((pt) => pointRecon(c, pt, ov));
}
