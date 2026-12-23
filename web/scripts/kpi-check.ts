// Проверка KPI продавцов (src/features/pay/kpiLogic.ts) на выдуманных чеках: шкала и её границы, qty, подарок, возврат,
// не-линзы, долг (ожидает → начислено в месяце погашения), задаток, смены по графику, общий режим, надбавка за план,
// слой KPI в строке зарплаты (row), урезанный документ продавца (цифры = у владельца), проверка настроек.
// Запуск: npx tsx scripts/kpi-check.ts — падает с кодом 1 при любом расхождении. Имена и почты выдуманные.
import "./freeze";
import { kpiForPoints, planForPoints, toData, type Row } from "../src/lib/source";
import { KPI_DEFAULT_SCALE, kpiForSeller, kpiMonth, lensBand, readKpiCfg, shiftSeller, splitEven, validateKpiCfg, kpiCfgOf } from "../src/features/pay/kpiLogic";
import { AMOUNT_ERR, AMOUNT_MAX_ERR, parseAmount } from "../src/lib/amount";
import { row } from "../src/features/pay/logic";

let bad = 0, n = 0;
const eq = (a: unknown, b: unknown, w: string) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, "получено:", JSON.stringify(a), "ожидалось:", JSON.stringify(b)); } };

const PTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
const M = "2026-12", AFTER = "2027-01-15"; // «сегодня» после месяца — месяц закрыт
let seq = 0;
type S = { date: string; point: string; sum: number; cat?: string; product?: string; qty?: number; note?: string; check?: string };
const sale = (x: S): Row => ({ col: "sales", id: "k" + ++seq, data: { cat: "Очковые линзы", product: "Линзы тест", qty: 1, pay: "Наличные", pays: null, ...x, price: x.sum, createdAt: 1 } });
const baseCfg = () => ({
  scale: KPI_DEFAULT_SCALE.map((b) => ({ ...b })), planBonus: 1000000,
  points: { "C1": "shift", "Премиум": "shared", "Яшнабад": "shared", "Сергели": "off" } as Record<string, string>,
  shifts: { "C1": { anchor: "2026-12-08", order: ["s3", "s4"], days: 2, override: { "2026-12-20": "s4" } } } as Record<string, unknown>,
  sellers: [
    { sid: "s1", email: "kpi-a@example.com", pay: "p1", point: "Премиум", from: "2026-12-01", to: null, extra: [] },
    { sid: "s3", email: "kpi-c@example.com", pay: "p3", point: "C1", from: "2026-12-01", to: null, extra: [] },
    { sid: "s4", email: "kpi-d@example.com", pay: "p4", point: "C1", from: "2026-12-01", to: null, extra: [] },
    { sid: "s9", email: "kpi-z@example.com", pay: "p9", point: "Сергели", from: "2026-12-01", to: null, extra: [] },
  ] as Record<string, unknown>[],
});
type Cfg = ReturnType<typeof baseCfg>;
const data = (sales: Row[], cfg: Cfg | null = baseCfg(), extra: Row[] = []) => toData([
  { col: "settings", id: "sales", data: { points: PTS } },
  ...(cfg ? [{ col: "settings", id: "kpi", data: cfg as unknown as Record<string, unknown> }] : []),
  ...sales, ...extra,
]);
const run = (d: ReturnType<typeof data>, m = M, today = AFTER) => kpiMonth(d, m, kpiCfgOf(d), today);

// ---------- 1. границы шкалы ----------
const B: [number, number][] = [[99999, 5000], [100000, 10000], [199999, 10000], [200000, 20000], [349999, 20000], [350000, 35000], [599999, 35000],
  [600000, 60000], [999999, 60000], [1000000, 100000], [1999999, 100000], [2000000, 150000], [5000000, 150000]];
B.forEach(([p, a]) => eq(lensBand(KPI_DEFAULT_SCALE, p).a, a, "шкала " + p));
{
  const d = data(B.map(([p], i) => sale({ date: "2026-12-02", point: "Премиум", sum: p, check: String(i + 1) })));
  const r = run(d);
  eq(r.sellers.s1.lens, B.reduce((x, [, a]) => x + a, 0), "границы через kpiMonth: сумма s1");
  eq(r.points["Премиум"].byBand.map((b) => b.n), [1, 2, 2, 2, 2, 2, 2], "границы: штук по диапазонам");
  eq(r.points["Премиум"].lenses, B.length, "границы: линз");
}

// ---------- 2. qty, подарок, возврат, не линзы, дробное qty ----------
{
  const d = data([
    sale({ date: "2026-12-03", point: "Премиум", sum: 400000, qty: 2, check: "1" }),                     // 2 × (200 000 → 20 000)
    sale({ date: "2026-12-03", point: "Премиум", sum: 0, check: "2", note: "оправа и линзы в подарок" }),  // подарок — 0
    sale({ date: "2026-12-04", point: "Премиум", sum: -250000, check: "3" }),                             // возврат −20 000
    sale({ date: "2026-12-04", point: "Премиум", sum: 300000, cat: "Контактные линзы", check: "4" }),     // к/л — нет
    sale({ date: "2026-12-04", point: "Премиум", sum: 300000, product: "к/л Acuvue", check: "5" }),       // к/л в названии — нет
    sale({ date: "2026-12-04", point: "Премиум", sum: 50000, cat: "Аксессуары", product: "Замена линз", check: "6" }), // услуга — нет
    sale({ date: "2026-12-05", point: "Премиум", sum: 300000, qty: 1.5, check: "7" }),                    // qty 1,5 → 2: 150 000 → 10 000 × 2
    sale({ date: "2026-12-05", point: "Премиум", sum: 80000, qty: 0, check: "8" }),                       // qty 0 → 1: 5 000
    sale({ date: "2026-12-05", point: "Сергели", sum: 900000, check: "9" }),                             // Сергели выкл
  ]);
  const r = run(d);
  eq(r.sellers.s1.lens, 40000 - 20000 + 20000 + 5000, "qty/подарок/возврат/не линзы: s1");
  eq(r.sellers.s1.lenses, 2 - 1 + 2 + 1, "qty/возврат: линз");
  eq(r.points["Сергели"], undefined, "Сергели: точки в расчёте нет");
  eq(r.sellers.s9, undefined, "Сергели: продавца в расчёте нет");
}

// ---------- 3. долг: ожидает → начислено в месяце погашения; цена — полная по весу строки ----------
{
  const debtNote = "Чек 1 000 000, задаток 500 000 наличными; долг 500 000 не записан";
  const d = data([
    sale({ date: "2026-12-03", point: "Премиум", sum: 300000, cat: "Оправы", product: "Оправа 1", check: "10", note: debtNote }),
    sale({ date: "2026-12-03", point: "Премиум", sum: 200000, check: "10", note: debtNote }),         // полная 200 000 + 500 000 × 0,4 = 400 000 → 35 000
    sale({ date: "2026-12-06", point: "Премиум", sum: 200000, check: "11", note: "Чек 700 000, задаток 200 000; долг 500 000 не записан" }), // 700 000 → 60 000, не погашен
    sale({ date: "2026-12-07", point: "Премиум", sum: 100000, product: "Задаток за линзы", check: "12" }), // задаток без строки долга → ждёт
    sale({ date: "2027-01-10", point: "Премиум", sum: 500000, cat: "Погашения долгов", product: "Погашение долга Оправа 1 + Линзы (продажа 03.12)", note: "Долг 500 000 от 03.12, оплачено 500 000 — долг закрыт" }),
    sale({ date: "2026-12-09", point: "Премиум", sum: 100000, cat: "Погашения долгов", product: "Погашение долга Линзы (продажа 01.12)", note: "Долг 100 000 от 01.12 — долг закрыт" }), // без продажи
    sale({ date: "2026-12-08", point: "Премиум", sum: 500000, cat: "Оправы", product: "Оправа 2", check: "13", note: "Чек 900 000; долг 400 000 не записан" }),
    { ...sale({ date: "2026-12-08", point: "Премиум", sum: 0, check: "13" }), data: { ...sale({ date: "2026-12-08", point: "Премиум", sum: 0, check: "13" }).data, price: 400000 } }, // sum 0, остальной чек оплачен — подарок, 0
    sale({ date: "2026-12-08", point: "Премиум", sum: 150000, check: "14", note: "задаток 150 000" }), // «задаток» только в пометке — обычная линза, 10 000
  ]);
  const dec = run(d), jan = run(d, "2027-01", "2027-01-20");
  eq(dec.sellers.s1.lens, 10000, "долг: в декабре начислена только обычная линза (задаток в пометке)");
  eq(dec.sellers.s1.pending, { n: 3, sum: 35000 + 60000 + 10000 }, "долг: ожидает в декабре (2 долга + задаток; sum 0 при оплаченном чеке — подарок)");
  eq(dec.points["Премиум"].pending.items.map((x) => x.kind).sort(), ["debt", "debt", "deposit"], "долг: виды ожидающих");
  eq(jan.sellers.s1.lens, 35000, "долг: начислено в месяце погашения (январь)");
  eq(jan.sellers.s1.pending, { n: 2, sum: 60000 + 10000 }, "долг и задаток: непогашенные ждут и в январе");
  eq(dec.orphans.length, 1, "погашение без продажи — «не сопоставлено»");
}

// ---------- 3а. весь чек в долг: строки с sum 0 делят долг по price × qty (не больше своей цены); без цены — поровну; «подарок» — 0 ----------
{
  const z = (sum: number, price: number | null, check: string, note: string, extra: Record<string, unknown> = {}) => { const r = sale({ date: "2026-12-09", point: "Премиум", sum, check, note }); r.data = { ...r.data, price, ...extra }; return r; };
  const n1 = "Чек 400 000; долг 400 000 не записан", n2 = "Чек 2 000 000; долг 300 000 не записан", n3 = "Чек 500 000; долг 500 000 не записан";
  const d = data([
    z(0, 300000, "20", n1), z(0, 100000, "20", n1),                 // 300 000 → 20 000, 100 000 → 10 000
    z(0, 1500000, "21", n2), z(0, 500000, "21", n2),                // доли 225 000 и 75 000 (меньше цены) → 20 000 + 5 000
    z(0, 0, "22", n3), z(0, 0, "22", n3),                            // без цены — поровну 250 000 → 20 000 × 2
    z(0, 300000, "23", "Чек 300 000; долг 300 000 не записан", { product: "Линзы в подарок" }), // «подарок» — 0
  ]);
  const r = run(d);
  eq(r.sellers.s1.pending, { n: 6, sum: 20000 + 10000 + 20000 + 5000 + 20000 + 20000 }, "весь чек в долг: доли строк с sum 0");
  eq(r.points["Премиум"].pending.items.map((x) => x.unit).sort((a, b) => a - b), [75000, 100000, 225000, 250000, 250000, 300000], "весь чек в долг: цены строк");
}

// ---------- 4. смены по графику, правка дня, день до старта, смена порядка ----------
{
  const days = ["2026-12-05", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-12", "2026-12-20"];
  const sales = days.map((x, i) => sale({ date: x, point: "C1", sum: 100000, check: "c" + i })); // по 10 000
  const cfg = baseCfg(), d = data(sales, cfg), r = run(d), c = kpiCfgOf(d)!;
  eq(days.map((x) => shiftSeller(c, "C1", x)), [null, "s3", "s3", "s4", "s3", "s4"], "смены: продавец дня");
  eq(r.sellers.s3.lens, 5000 + 10000 + 10000 + 10000, "смены: s3 (05 пополам, 08, 09, 12)");
  eq(r.sellers.s4.lens, 5000 + 10000 + 10000, "смены: s4 (05 пополам, 10, 20 по правке)");
  eq([r.sellers.s3.unclearDays, r.sellers.s4.unclearDays], [["2026-12-05"], ["2026-12-05"]], "смены: день до старта — «уточнить»");
  eq(r.points["C1"].days["2026-12-05"].unclear, true, "смены: день до старта помечен");
  const cfg2 = baseCfg(); (cfg2.shifts.C1 as { order: string[] }).order = ["s4", "s3"];
  const r2 = run(data(sales, cfg2));
  eq([r2.sellers.s3.lens, r2.sellers.s4.lens], [5000 + 10000, 5000 + 10000 * 4], "смены: другой порядок (08, 09, 12 и правка 20 — s4)");
  const cfg3 = baseCfg(); cfg3.shifts = {};
  const r3 = run(data(sales, cfg3));
  eq([r3.sellers.s3.lens, r3.sellers.s4.lens, r3.sellers.s3.unclearDays.length], [30000, 30000, 6], "смены: без графика — пополам и «уточнить»");
}

// ---------- 5. общий режим: по дням, нечётная сумма на троих, продавец с середины месяца, день без продавца ----------
{
  const cfg = baseCfg();
  cfg.sellers.push(
    { sid: "s5", email: "kpi-e@example.com", pay: "p5", point: "Яшнабад", from: "2026-12-02", to: null, extra: [] },
    { sid: "s6", email: "kpi-f@example.com", pay: "p6", point: "Яшнабад", from: "2026-12-02", to: null, extra: [] },
    { sid: "s7", email: "kpi-g@example.com", pay: "p7", point: "Яшнабад", from: "2026-12-10", to: null, extra: [] },
  );
  const d = data([
    sale({ date: "2026-12-01", point: "Яшнабад", sum: 50000, check: "1" }),   // никого — «без продавца» 5 000
    sale({ date: "2026-12-05", point: "Яшнабад", sum: 50000, check: "2" }),   // двое: 2 500 + 2 500
    sale({ date: "2026-12-11", point: "Яшнабад", sum: 50000, check: "3" }),   // трое: 1 668 + 1 666 + 1 666
  ], cfg);
  const r = run(d);
  eq([r.sellers.s5.lens, r.sellers.s6.lens, r.sellers.s7.lens], [2500 + 1668, 2500 + 1666, 1666], "общий: деление по дням и остаток меньшему sid");
  eq([r.nobody.sum, r.points["Яшнабад"].nobody.days], [5000, ["2026-12-01"]], "общий: день без продавца");
  eq(splitEven(-5000, ["a", "b", "c"]), { a: -1668, b: -1666, c: -1666 }, "деление возврата");
}

// ---------- 6. надбавка за план: 99,9 % — нет, 100 % — да; закрытая точка — нет; прогноз до конца месяца ----------
{
  const plan = (total: number) => ({ col: "settings", id: "plan", data: { months: { [M]: { total, shares: { "Премиум": 50, "Яшнабад": 30, "Сергели": 20, "C1": 0 } } }, sellers: {}, off: [0] } });
  const sales = [sale({ date: "2026-12-02", point: "Премиум", sum: 99900000, cat: "Оправы", product: "Оправа", check: "1" })];
  const miss = run(data(sales, baseCfg(), [plan(200000000)]));          // план точки 100 000 000, факт 99 900 000
  eq([miss.sellers.s1.planBonus, miss.sellers.s1.plan?.pct, miss.sellers.s1.plan?.hit, miss.sellers.s1.plan?.forecastHit], [0, 99, false, null], "план 99,9 % — без надбавки");
  const hit = run(data(sales, baseCfg(), [plan(199800000)]));           // план точки 99 900 000 = факт
  eq([hit.sellers.s1.planBonus, hit.sellers.s1.plan?.pct, hit.sellers.s1.total], [1000000, 100, 1000000], "план 100 % — надбавка 1 000 000");
  const cl = data(sales, baseCfg(), [plan(199800000)]); cl.closed = { "Премиум": "2026-11-30" };
  eq(run(cl).sellers.s1.planBonus, 0, "точка закрыта до месяца — без надбавки");
  const cl2 = data(sales, baseCfg(), [plan(199800000)]); cl2.closed = { "Премиум": "2026-12-20" };
  eq(run(cl2).sellers.s1.planBonus, 1000000, "месяц закрытия — план считается");
  const mid = run(data(sales, baseCfg(), [plan(199800000)]), M, "2026-12-10");
  eq([mid.sellers.s1.planBonus, typeof mid.sellers.s1.plan?.forecastHit], [1000000, "boolean"], "месяц идёт: надбавка по факту, прогноз есть");
  eq(run(data(sales, baseCfg(), [])).sellers.s1.plan?.total, 0, "плана нет — 0, без надбавки");
}

// ---------- 7. строка зарплаты: слой KPI, своя сумма месяца, надбавки, фиксация, Сергели ----------
{
  const pay = (id: string, point: string) => ({ col: "payments", id, data: { name: "Продавец " + id, kind: "fixed", cat: "salary", amount: 3000000, day: 5, freq: "month", src: "cash", point, from: "2026-11", on: true, createdAt: 1 } });
  const sales = [sale({ date: "2026-12-02", point: "Премиум", sum: 700000, check: "1" })]; // 60 000
  const items = [pay("p1", "Премиум"), pay("p9", "Сергели")];
  const d0 = data(sales, baseCfg(), items), it1 = d0.items.p1, it9 = d0.items.p9;
  const r1 = row(d0, it1, M, AFTER)!;
  eq([r1.am.a, r1.kpi?.lens, r1.kpi?.planBonus, r1.kpi?.frozen], [3060000, 60000, 0, false], "строка: оклад + линзы");
  eq(row(d0, it9, M, AFTER)!.kpi, undefined, "строка Сергели: без KPI");
  // продажа на C1 10.11, а продавцы C1 числятся с 01.12 (график с 08.12): ноябрь — «без продавца», строка зарплаты за ноябрь без KPI
  const nov = data([sale({ date: "2026-11-10", point: "C1", sum: 700000, check: "n1" })], baseCfg(), [pay("p3", "C1")]), rn = run(nov, "2026-11", AFTER);
  eq([rn.nobody.sum, rn.sellers.s3?.lens ?? null, rn.points["C1"].days["2026-11-10"].unclear], [60000, null, false], "смены: до периодов продавцов — «без продавца»");
  eq(row(nov, nov.items.p3, "2026-11", AFTER)!.kpi, undefined, "строка зарплаты за месяц до первого периода — без KPI");
  eq(row(d0, it1, "2027-02", AFTER)!.kpi, undefined, "будущий месяц: без KPI");
  const own = data(sales, baseCfg(), [...items, { col: "paymarks", id: "p1_" + M, data: { plan: 5000000 } }]);
  eq(row(own, own.items.p1, M, AFTER)!.am.a, 5060000, "своя сумма месяца + KPI");
  const adj = data(sales, baseCfg(), [...items, { col: "paymarks", id: "p1_" + M, data: { adj: [{ n: "Бонус за линзы вручную", a: 100000 }] } }]);
  const ra = row(adj, adj.items.p1, M, AFTER)!;
  eq([ra.am.a, ra.kpi?.dup], [3160000, true], "надбавка про бонус — предупреждение о двойном счёте");
  const fz = data(sales, baseCfg(), [...items, { col: "paymarks", id: "p1_" + M, data: { kpi: { lens: 45000, planBonus: 0, pending: 0, at: 1 } } }]);
  const rf = row(fz, fz.items.p1, M, AFTER)!;
  eq([rf.am.a, rf.kpi?.frozen, rf.kpi?.lens, rf.kpi?.live?.lens], [3045000, true, 45000, 60000], "фиксация: важнее живого, живой — для сравнения");
  const none = data(sales, null, items);
  eq(row(none, none.items.p1, M, AFTER)!.kpi, undefined, "KPI не настроен: строка как раньше");
}

// ---------- 8. урезанный документ продавца: те же цифры, без почт и строк зарплаты ----------
{
  const cfg = baseCfg();
  cfg.sellers.push({ sid: "s2", email: "  KPI-B@example.com ", pay: "p2", point: "Премиум", from: "2026-12-10", to: null, extra: [{ point: "Яшнабад", from: "2026-12-01", to: "2026-12-07" }], salary: 1 } as Record<string, unknown>);
  const planDoc = { months: { [M]: { total: 100000000, shares: { "Премиум": 50, "Яшнабад": 30, "Сергели": 20, "C1": 0 } } }, sellers: {}, off: [0] };
  const all = [
    sale({ date: "2026-12-03", point: "Премиум", sum: 700000, check: "1" }), sale({ date: "2026-12-12", point: "Премиум", sum: 450000, check: "2" }),
    sale({ date: "2026-12-12", point: "Премиум", sum: 49000000, cat: "Оправы", product: "Оправа", check: "3" }),
    sale({ date: "2026-12-04", point: "Премиум", sum: 200000, check: "4", note: "Чек 700 000; долг 500 000 не записан" }),
    sale({ date: "2026-12-12", point: "C1", sum: 700000, check: "5" }),
  ];
  const owner = data(all, cfg, [{ col: "settings", id: "plan", data: planDoc }]);
  const lim = kpiForPoints(cfg, ["Премиум"], "kpi-b@example.com");
  const txt = JSON.stringify(lim);
  eq([/email|"pay"|salary|example/.test(txt), lim.me?.sid, Object.keys(lim.points), Object.keys(lim.shifts), lim.peers.map((p) => p.sid)], [false, "s2", ["Премиум"], [], ["s1"]], "урезанный документ: состав");
  const sellerD = toData([
    { col: "settings", id: "sales", data: { points: PTS } }, { col: "settings", id: "kpi", data: lim as unknown as Record<string, unknown> },
    { col: "settings", id: "plan", data: planForPoints(planDoc, ["Премиум"]) }, ...all.filter((r) => r.data.point === "Премиум"),
  ]);
  const sc = kpiCfgOf(sellerD)!;
  eq(sc.me, "s2", "урезанный документ: me");
  const mine = kpiForSeller(sellerD, M, sc, sc.me, AFTER)!, theirs = run(owner).sellers.s2;
  eq([mine.lens, mine.pending, mine.planBonus, mine.plan?.total, mine.plan?.fact], [theirs.lens, theirs.pending, theirs.planBonus, theirs.plan?.total, theirs.plan?.fact], "цифры продавца = цифрам владельца");
  eq([theirs.lens, theirs.planBonus], [17500, 1000000], "s2: половина 12.12 (35 000 / 2) и надбавка");
  eq(kpiForPoints(cfg, ["C1"], "kpi-b@example.com").me?.sid, "s2", "me по почте и на чужой точке (своя связка)");
  eq(kpiForPoints(cfg, ["C1"], "nobody@example.com").me, null, "чужая почта — me нет");
  eq(kpiForPoints("битый", ["C1"], "kpi-b@example.com"), { scale: [], planBonus: null, points: {}, shifts: {}, me: null, peers: [], updatedAt: null }, "битый документ — пусто");
  eq(readKpiCfg("битый"), null, "битый документ — KPI не настроен");
}

// ---------- 9. проверка настроек ----------
{
  eq(validateKpiCfg(baseCfg()).ok, true, "настройки: правильные");
  const bads: [string, (c: Cfg) => void][] = [
    ["границы не по возрастанию", (c) => { c.scale[2].to = 150000; }],
    ["последняя граница не null", (c) => { c.scale[6].to = 9000000; }],
    ["сумма не целая", (c) => { c.scale[0].a = 10.5; }],
    ["повтор sid", (c) => { c.sellers[1].sid = "s1"; }],
    ["повтор почты", (c) => { c.sellers[1].email = "kpi-a@example.com"; }],
    ["в графике чужой sid", (c) => { (c.shifts.C1 as { order: string[] }).order = ["s3", "x"]; }],
    ["дней подряд 0", (c) => { (c.shifts.C1 as { days: number }).days = 0; }],
    ["с позже по", (c) => { c.sellers[0].from = "2026-12-10"; c.sellers[0].to = "2026-12-01"; }],
    ["периоды пересекаются", (c) => { c.sellers[0].extra = [{ point: "Яшнабад", from: "2026-12-05", to: "2026-12-06" }]; }],
    ["режим неизвестен", (c) => { c.points.C1 = "auto"; }],
    ["надбавка отрицательная", (c) => { c.planBonus = -1; }],
  ];
  bads.forEach(([w, f]) => { const c = baseCfg(); f(c); const v = validateKpiCfg(c); eq(v.ok, false, "настройки: " + w); });
  eq(validateKpiCfg("x").ok, false, "настройки: не объект");
}

// ---------- ввод сумм в форме «Настройки KPI» (lib/amount.ts) ----------
{
  eq(["1 500 000", "1\u00a0500\u00a0000", "5 000 000,00", "0", ""].map((s) => parseAmount(s)), [1500000, 1500000, 5000000, 0, null].map((v) => ({ v })), "ввод KPI: цифры, пробелы, копейки");
  eq(["1 млн", "1,5", "-5", "1e5", "1.000.000", "50 тыс"].map((s) => parseAmount(s).err), Array(6).fill(AMOUNT_ERR), "ввод KPI: непонятное — ошибка, а не другое число");
  eq(parseAmount("10 000 000 001"), { v: null, err: AMOUNT_MAX_ERR }, "ввод KPI: больше 10 млрд");
}

console.log(bad ? `FAIL ${bad} из ${n}` : `KPI: совпало ${n} из ${n}`);
process.exit(bad ? 1 : 0);
