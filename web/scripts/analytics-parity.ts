// Сверка Аналитики, Линз и Склада: новые расчёты (features/analytics, lens, stock-margin) против эталона (результаты старого сайта, снятые 29.11.2026).
// Запуск: npx tsx scripts/analytics-parity.ts — «совпало N из N» или список расхождений; --update перезаписывает эталон (только по решению владельца).
import "./freeze";
import { demoRows } from "../src/lib/demo";
import { demoExtra } from "../src/features/analytics/demo";
import { toData } from "../src/lib/source";
import { makeCtx } from "../src/features/analytics/cost";
import { defaultFlt, type Flt } from "../src/features/analytics/base";
import { buildAnalytics } from "../src/features/analytics/logic";
import { ownerProfit } from "../src/features/analytics/logic";
import { lensCostView, lensData, lensView } from "../src/features/lens/logic";
import { marginData, stockView } from "../src/features/stock-margin/logic";
import { addD, fmt, pctF, today } from "../src/features/analytics/util";
import { finish, needRef, readRef, walkKeys, viaJson, wantUpdate, writeRef } from "./ref";

const T = today(), M0 = T.slice(0, 7), prevM = addD(M0 + "-01", -1), start3 = addD(M0 + "-01", -1).slice(0, 7) === "" ? "" : (() => { const d = new Date(Date.UTC(+M0.slice(0, 4), +M0.slice(5, 7) - 3, 1)); return d.toISOString().slice(0, 10); })();
const F = (o: Partial<Flt>): Flt => ({ ...defaultFlt(), ...o });
const SCEN: Record<string, Flt> = {
  "месяц": F({ from: M0 + "-01", to: T }),
  "прошлый месяц": F({ from: prevM.slice(0, 8) + "01", to: prevM }),
  "всё время": F({ from: "", to: "" }),
  "три месяца": F({ from: start3, to: T }),
  "Премиум": F({ from: start3, to: T, point: "Премиум" }),
  "Сергели 7 дней": F({ from: addD(T, -6), to: T, point: "Сергели" }),
  "категория линзы": F({ from: start3, to: T, cat: "Очковые линзы" }),
  "категория оправы": F({ from: start3, to: T, cat: "Оправы" }),
  "вид Essilor": F({ from: start3, to: T, lk: "Essilor" }),
  "Яшнабад вид ET": F({ from: start3, to: T, point: "Яшнабад", lk: "ET" }),
  "сегодня (пусто)": F({ from: T, to: T }),
};
const norm = (s: string) => String(s ?? "").replace(/[   ]/g, " ").replace(/\s+/g, " ").trim();
// подпись «за ноябрь» в новой версии против «за ноя» на старом сайте: сравниваем по короткому имени месяца
const MON = /за (январ|феврал|март|апрел|ма|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-яё]*,/g;
const normM = (s: string) => norm(s).replace(MON, (_m, w: string) => "за " + (w === "ма" ? "мая" : w.slice(0, 3)) + ",");
const R = (x: number | null | undefined) => (x == null ? null : Math.round(x * 1e6) / 1e6);

function rows() {
  const r = [...demoRows(), ...demoExtra()]; return r;
}
const grpPick = (o: { k: string; rev: number; revC: number; cogs: number; gp: number; mg: number | null; cov: number; n: number; u: number }) => ({ k: o.k == null || o.k === "all" ? "" : o.k, rev: R(o.rev), revC: R(o.revC), cogs: R(o.cogs), gp: R(o.gp), mg: R(o.mg), cov: R(o.cov), n: o.n || 0, u: o.u || 0 });

{
  const R0 = rows();
  const d = toData(R0), c = makeCtx(d), res: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(SCEN)) {
    const an = buildAnalytics(c, f, () => true, "Оправы");
    const md = marginData(c, f), ld = lensData(c, f), lv = lensView(c, f), lc = lensCostView(c, lv.rows);
    const kinds: Record<string, number> = {}; ld.rows.forEach((x) => { const k = [x.kind, x.type, x.idx, x.coat, x.brand].join("|"); kinds[k] = (kinds[k] || 0) + 1; });
    // эталон снят по прежним правилам «по деньгам» (вложения по словам и тегу C1): сверяем режим legacy, сайт считает current
    const o = ownerProfit(c, M0, "legacy");
    res[name] = {
      an: { empty: an.empty, cards: an.cards.map((x) => [norm(x.label), norm(x.v), normM(x.d)]), titles: an.widgets.map((w) => w.title) },
      margin: { tot: grpPick(md.tot), pts: md.pts.map(grpPick), cats: md.cats.map(grpPick), prods: md.prods.map(grpPick).sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0)), miss: md.miss.map(grpPick), nodet: R(md.nodet) },
      lens: { all: ld.all.length, list: ld.list.length, kinds, a: R(ld.a.rev), cards: lv.empty ? [] : lv.cards.map((x) => [norm(x.label), norm(x.v), norm(x.d)]), titles: lv.empty ? [] : ["Наши линзы по видам", "Линзы по точкам", "Линзы по дням"],
        cost: lc && !lv.empty ? { kpi: [fmt(lc.gp) + " сум", lc.margin], rows: lc.list.map((x) => [x.k, fmt(x.u), fmt(x.r), x.has ? fmt(x.c) : "нет цены", x.has ? fmt(x.kr - x.c) : "—", x.has && x.kr ? pctF((x.kr - x.c) / x.kr) : "—"]) } : null },
    };
    if (name === "месяц") (res[name] as Record<string, unknown>).owner = o ? [o.rev, -(o.rev - o.gp), o.gp, -o.op, ...(o.credit ? [-o.credit] : []), ...(o.tp ? [-o.tax] : []), o.before, ...(o.mgr ? [-o.mgr.a] : []), o.owner].map((x) => Math.round(x)) : null;
  }
  const sv = stockView(c, "all");
  res.__stock = { cards: sv.cards.map((x) => [norm(x.label), norm(x.v), norm(x.d)]), pr: sv.pr.map((p) => [p.p, p.pos, p.n, Math.round(p.c), Math.round(p.v), p.s]) };
  if (wantUpdate) { writeRef("analytics", viaJson(res)); console.log("эталон «Аналитика» обновлён: сценариев", Object.keys(SCEN).length); process.exit(0); }
  const a = readRef("analytics"), b = viaJson(res);
  needRef(a, "analytics");
  let ok = 0, n = 0; const bad: string[] = [];
  const cmp = (k: string, x: unknown, y: unknown) => { n++; if (JSON.stringify(x) === JSON.stringify(y)) ok++; else bad.push(`${k}: было ${JSON.stringify(x)?.slice(0, 300)} · стало ${JSON.stringify(y)?.slice(0, 300)}`); };
  const fail = (m: string) => { n++; bad.push(m); };
  const isObj = (z: unknown) => !!z && typeof z === "object" && !Array.isArray(z);
  const isRows = (z: unknown) => Array.isArray(z) && z.length > 0 && z.every((q) => Array.isArray(q) || (q && typeof q === "object"));
  // обход по объединению ключей; массивы строк — по длине и каждой строке с обеих сторон
  const walk = (k: string, x: unknown, y: unknown) => {
    if (isObj(x) && isObj(y)) walkKeys(k + " /", x, y, fail, (kk) => walk(k + " / " + kk, (x as Record<string, unknown>)[kk], (y as Record<string, unknown>)[kk]));
    else if (isRows(x) || isRows(y)) { const X = Array.isArray(x) ? x : [], Y = Array.isArray(y) ? y : []; cmp(k + " (число строк)", x == null ? undefined : X.length, y == null ? undefined : Y.length); for (let i = 0; i < Math.max(X.length, Y.length); i++) cmp(`${k} [${i}]`, X[i], Y[i]); }
    else cmp(k, x, y);
  };
  walkKeys("", a, b, fail, (name) => walk(name, a[name], b[name]));
  finish(ok, n, bad, 60);
}
