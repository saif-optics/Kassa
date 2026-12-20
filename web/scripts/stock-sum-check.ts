// Проверка сводки «Остатки по местам» (placeSummary, src/features/stock-margin/logic.ts) на выдуманных данных: сумма мест = итог и = stockView,
// «сейчас» = снимок − продано, суммы по остатку (а не по снимку), перепродажа (q=2, продано 5) и отрицательное q, позиции без цен, место только в src,
// граница «старых данных» (30 дней — ещё нет, 31 — да), «Без места», пустая дата, пустой склад, части с разным part.
// Запуск: npx tsx scripts/stock-sum-check.ts — падает с кодом 1 при любом расхождении. Все названия, даты и числа выдуманные.
import "./freeze";
import { toData, type Row } from "../src/lib/source";
import { makeCtx } from "../src/features/analytics/cost";
import { placeSummary, stockSold, stockView } from "../src/features/stock-margin/logic";

let bad = 0, n = 0;
const eq = (a: unknown, b: unknown, w: string) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, "получено:", JSON.stringify(a), "ожидалось:", JSON.stringify(b)); } };
const ok = (c: boolean, w: string) => eq(c, true, w);

const PTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
const it = (k: string, m: string, pt: string | undefined, q: number, p?: number, cp?: number) => { const o: Record<string, unknown> = { k, m, s: "S" + k, g: "Оправы", c: "Оправы", q }; if (pt) o.pt = pt; if (p) o.p = p; if (cp) o.cp = cp; return o; };
const part = (id: string, i: number, parts: number, items: Record<string, unknown>[], x: Record<string, unknown> = {}): Row => ({ col: "stock", id, data: { part: i, parts, date: "2026-11-10", uploadedAt: 1000, items, ...x } });
const sale = (id: string, product: string, price: number, qty: number, date = "2026-11-20"): Row => ({ col: "sales", id, data: { date, point: "Премиум", sum: price * qty, price, qty, cat: "Оправы", product, pay: "Наличные" } });
const ctxOf = (rows: Row[]) => makeCtx(toData([{ col: "settings", id: "sales", data: { points: PTS } }, ...rows]));
const T = "2026-12-20"; // «сегодня» задано строкой

// ---------- 1. основной набор: три места, две части, продажи, минус, позиции без цен ----------
const P0 = part("p0", 0, 2, [it("a", "ZQ100", "Склад", 5, 100000, 40000), it("b", "ZQ200", "Премиум", 2, 200000, 80000), it("c", "ZQ300", "Премиум", 4, 300000, 120000)],
  { src: { "Склад": "ведомость", "Яшнабад": "закрыт, остатков нет" }, soldFromPt: { "Премиум": "2026-12-01" } });
const P1 = part("p1", 1, 2, [it("d", "ZQ400", "Сергели", -3, 50000, 20000), it("e", "ZQ500", "Сергели", 6, 0, 0), it("f", "ZQ600", undefined, 2, 70000, 30000)]);
const c1 = ctxOf([P0, P1, sale("x1", "ZQ200", 200000, 5, "2026-12-05"), sale("x2", "ZQ100", 100000, 2), sale("x3", "ZQ300", 300000, 1, "2026-12-06")]);
const S = placeSummary(c1, T)!, V = stockView(c1, "all"), sold = stockSold(c1);
ok(!!S, "сводка есть");
const by = (p: string) => S.rows.find((r) => r.p === p)!;
eq(S.rows.map((r) => r.p), ["Склад", "Премиум", "Сергели", "Без места"], "порядок мест");
// сумма мест = итог = stockView
const add = (k: (r: (typeof S.rows)[0]) => number) => S.rows.reduce((a, r) => a + k(r), 0);
eq(S.total.pos, add((r) => r.pos), "Σ pos = итог"); eq(S.total.pos, c1.stockItems.length, "итог pos = число позиций");
eq(S.total.qSnap, add((r) => r.qSnap), "Σ снимок = итог"); eq(S.total.qSnap, V.QA, "снимок = stockView.QA");
eq(S.total.costSnap, V.vC, "закупка по снимку = stockView.vC"); eq(S.total.retailSnap, V.vP, "розница по снимку = stockView.vP");
eq(S.total.sold, V.soldQ, "продано = stockView.soldQ"); eq(S.total.sold, add((r) => r.sold), "Σ продано = итог");
eq(S.total.qNow, add((r) => r.qNow), "Σ сейчас = итог"); eq(S.total.costNow, add((r) => r.costNow), "Σ закупка сейчас = итог"); eq(S.total.retailNow, add((r) => r.retailNow), "Σ розница сейчас = итог");
// qNow = снимок − продано
S.rows.concat(S.total).forEach((r) => eq(r.qNow, r.qSnap - r.sold, "сейчас = снимок − продано · " + r.p));
// по каждому месту — те же продажи, что в stockView.pr
V.pr.forEach((o) => { const r = by(o.p); eq(r.qSnap, o.n, "снимок места = pr.n · " + o.p); eq(r.sold, o.s, "продано места = pr.s · " + o.p); eq(r.costSnap, o.c, "закупка места = pr.c · " + o.p); eq(r.retailSnap, o.v, "розница места = pr.v · " + o.p); });
// суммы по остатку, а не по снимку
eq(by("Склад").qNow, 3, "Склад: 5 − 2"); eq(by("Склад").costNow, 3 * 40000, "Склад: закупка по остатку"); eq(by("Склад").retailNow, 3 * 100000, "Склад: розница по остатку");
ok(by("Склад").costNow !== by("Склад").costSnap, "суммы не по снимку");
// перепродажа: q=2, продано 5 → −3 без обрезки в ноль; q=4 − 1 = 3
eq(by("Премиум").qNow, -3 + 3, "Премиум: (2−5) + (4−1)"); eq(by("Премиум").neg, 1, "Премиум: одна позиция в минусе"); eq(by("Премиум").negQ, -3, "Премиум: минус −3 шт");
eq(by("Премиум").retailNow, -3 * 200000 + 3 * 300000, "Премиум: розница без обрезки"); eq(by("Премиум").costNow, -3 * 80000 + 3 * 120000, "Премиум: закупка без обрезки");
// отрицательное q в снимке
eq(by("Сергели").neg, 1, "Сергели: q=−3 — в минусе"); eq(by("Сергели").negQ, -3, "Сергели: negQ"); eq(by("Сергели").qNow, -3 + 6, "Сергели: штуки с минусом как есть");
// позиции без цены
eq(by("Сергели").noCost, 1, "Сергели: без цены покупки"); eq(by("Сергели").noPrice, 1, "Сергели: без цены продажи"); eq(by("Склад").noCost, 0, "Склад: цены есть");
// «Без места»: не старая, подпись места не нужна
eq(by("Без места").pos, 1, "«Без места» есть"); eq(by("Без места").stale, false, "«Без места» не старая");
// дата места: Премиум — своя, остальные — дата файла; пустой src не падает
eq(by("Премиум").from, "2026-12-01", "дата места из soldFromPt"); eq(by("Склад").from, "2026-11-10", "дата файла по умолчанию"); eq(by("Сергели").src, "", "src пуст — не падает");
// место только в src
eq(S.empty, [{ p: "Яшнабад", src: "закрыт, остатков нет" }], "место только в src — отдельным списком");
eq(S.rows.some((r) => r.p === "Яшнабад"), false, "место из src без позиций не в строках");
// независимые ожидаемые числа, посчитанные руками (не из кода): Склад 3 шт × 40 000 / 100 000; Премиум (2−5)×80 000 + (4−1)×120 000 и (2−5)×200 000 + (4−1)×300 000
eq([by("Склад").costNow, by("Склад").retailNow], [120000, 300000], "ручной расчёт: Склад");
eq([by("Премиум").costNow, by("Премиум").retailNow], [120000, 300000], "ручной расчёт: Премиум");
eq([by("Сергели").costNow, by("Сергели").retailNow], [-60000, -150000], "ручной расчёт: Сергели (q=−3, цена 0 у второй позиции)");
eq([S.total.costNow, S.total.retailNow], [240000, 590000], "ручной расчёт: итог");
// «sold» — те же числа, что в stockSold по позициям
eq(S.total.sold, c1.stockItems.reduce((a, i) => a + (sold.get(i) || 0), 0), "Σ sold по позициям");

// ---------- 2. граница «старых данных» (сегодня задано строкой) ----------
const c2 = ctxOf([part("p0", 0, 1, [it("a", "ZQ100", "Склад", 1, 1000, 500), it("b", "ZQ200", "Премиум", 1, 1000, 500), it("c", "ZQ300", "Сергели", 1, 1000, 500)], { date: "2026-11-20", soldFromPt: { "Премиум": "2026-11-19", "Сергели": "2026-11-21" } })]);
const sa = placeSummary(c2, "2026-12-20")!; // 20.11 → ровно 30 суток
eq(sa.rows.find((r) => r.p === "Склад")!.stale, false, "ровно 30 дней — ещё не старые");
eq(sa.rows.find((r) => r.p === "Премиум")!.stale, true, "31 день — старые");
eq(sa.rows.find((r) => r.p === "Сергели")!.stale, false, "29 дней — не старые");
eq(sa.total.stale, true, "в итоге stale, если есть старое место");
eq(placeSummary(c2, "2026-12-19")!.rows.find((r) => r.p === "Премиум")!.stale, false, "сдвиг сегодня на день — граница 30");
eq(placeSummary(c2, "")!.rows.every((r) => !r.stale), true, "пустое «сегодня» — без пометок");

// ---------- 3. пустая дата данных: пометки нет, дата пуста ----------
const c3 = ctxOf([part("p0", 0, 1, [it("a", "ZQ100", "Склад", 2, 1000, 500)], { date: "" })]);
const s3 = placeSummary(c3, T)!; eq(s3.rows[0].from, "", "пустая дата"); eq(s3.rows[0].stale, false, "пустая дата — не старые");

// ---------- 4. пустой склад, нет склада ----------
eq(placeSummary(ctxOf([]), T), null, "склад не загружен — сводки нет");
const s4 = placeSummary(ctxOf([part("p0", 0, 1, [], { src: { "Яшнабад": "" } })]), T)!;
eq(s4.rows.length, 0, "пустой склад — нет строк"); eq(s4.total.qNow, 0, "пустой склад — ноль"); eq(s4.empty, [{ p: "Яшнабад", src: "" }], "пустое место из src");

// ---------- 5. части с разным part, сумма не зависит от порядка ----------
const a = ctxOf([part("p1", 1, 2, [it("d", "ZQ400", "Сергели", 3, 1000, 500)]), part("p0", 0, 2, [it("a", "ZQ100", "Склад", 2, 1000, 500)])]);
const s5 = placeSummary(a, T)!; eq(s5.total.pos, 2, "две части — обе позиции"); eq(s5.total.qSnap, 5, "две части — сумма штук");
eq(placeSummary(ctxOf([part("p0", 0, 2, [it("a", "ZQ100", "Склад", 2, 1000, 500)], { uploadedAt: 1 }), part("p1", 1, 2, [it("d", "ZQ400", "Сергели", 3, 1000, 500)], { uploadedAt: 2 })]), T)!.total.pos, 1, "старая загрузка не входит");

// ---------- 6. мусорные цены и количества: не число / бесконечность → 0 и «без цены», в суммах нет NaN ----------
const g = placeSummary(ctxOf([part("p0", 0, 1, [
  { k: "a", m: "ZQ100", s: "Sa", g: "Оправы", c: "Оправы", pt: "Склад", q: 2, p: "1 000", cp: "abc" },
  { k: "b", m: "ZQ200", s: "Sb", g: "Оправы", c: "Оправы", pt: "Склад", q: "3", p: null, cp: "400" },
  { k: "c", m: "ZQ300", s: "Sc", g: "Оправы", c: "Оправы", pt: "Склад", q: null, p: undefined, cp: null },
  { k: "d", m: "ZQ400", s: "Sd", g: "Оправы", c: "Оправы", pt: "Склад", q: 1, p: Infinity, cp: NaN },
])]), T)!;
const gr = g.rows[0];
eq([gr.noCost, gr.noPrice], [3, 4], "мусор: «без цены» считается раздельно");
eq([gr.costNow, gr.retailNow, gr.qNow], [1200, 0, 6], "мусор: сумма по числовым значениям, остальное 0");
ok(Object.values(g.total).every((v) => typeof v !== "number" || Number.isFinite(v)), "мусор: в итоге нет NaN и Infinity");
// ---------- 7. кэш продаж: один Map на контекст ----------
ok(stockSold(c1) === stockSold(c1), "stockSold кэшируется по контексту");

console.log(bad ? `\nПровалено ${bad} из ${n}` : `stock-sum-check: все ${n} проверок пройдены`);
process.exit(bad ? 1 : 0);
