// Проверка «Окупаемости» (src/features/plan/beLogic.ts) на выдуманных платежах, продажах и расходах дня: статьи из «Платежей»
// (год / 12, $ × курс, своя сумма месяца, надбавки и штрафы не влияют, налог с оборота, долги и разовые не входят, from/to, отключённый,
// другая точка), расходы дня (медиана, новая точка, не задваиваются с платежами, слова-исключения), деление общих и кредита
// (по выручке, поровну, закрытая точка, сумма долей 100), ручные правки, проценты, статусы (текущий, прошлый, будущий месяц),
// «Сделать планом» (planFromBe → buildPlanDoc), доступ ролей (нет платежей и настроек → расчёт выключен), круговые импорты.
// Запуск: npx tsx scripts/be-check.ts — падает с кодом 1 при любом расхождении. Все суммы и названия выдуманные.
import "./freeze";
import { readFileSync } from "node:fs";
import { limitRows, toData, type Row } from "../src/lib/source";
import { demoRows } from "../src/lib/demo";
import { demoExtra as payDemo } from "../src/features/pay/demo";
import { demoExtra as planDemo } from "../src/features/plan/demo";
import { beCfgOf, beMonth, beMonthOf, beThresholds, fmtM1, planFromBe, readBeCfg, validateBeCfg, type BeMonth, type BeRes } from "../src/features/plan/beLogic";
import { buildPlanDoc, planBe, planBeFrom, planEnv, readPlanCfg } from "../src/features/plan/logic";
import type { BeCfg } from "../src/lib/types";

let bad = 0, n = 0;
const eq = (a: unknown, b: unknown, w: string) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, "получено:", JSON.stringify(a), "ожидалось:", JSON.stringify(b)); } };
const ok = (c: boolean, w: string) => eq(c, true, w);
const on = (r: BeRes): BeMonth => { if (!r.on) throw new Error("расчёт выключен"); return r; };

const PTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
const M = "2026-12", T = "2026-12-15", K = 1 - (26 + 4 + 3.5) / 100;
let seq = 0;
const pay = (id: string, x: Record<string, unknown>): Row => ({ col: "payments", id, data: { name: id, kind: "fixed", cat: "rent", freq: "month", day: 5, src: "cash", on: true, createdAt: ++seq, ...x } });
const mark = (id: string, m: string, x: Record<string, unknown>): Row => ({ col: "paymarks", id: id + "_" + m, data: x });
const sale = (date: string, point: string, sum: number, x: Record<string, unknown> = {}): Row => ({ col: "sales", id: "s" + ++seq, data: { date, point, sum, pay: "Наличные", cat: "Оправы", product: "Оправа", ...x } });
const ent = (date: string, branch: string, name: string, amount: number, x: Record<string, unknown> = {}): Row => ({ col: "entries", id: "e" + ++seq, data: { date, branch, name, amount, type: "exp", cat: "op", source: "day", ...x } });
const days = (from: string, to: string) => { const out: string[] = []; for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 864e5) { const d = new Date(t); if (d.getUTCDay()) out.push(d.toISOString().slice(0, 10)); } return out; };

// ---------- набор данных ----------
const PAYS: Row[] = [
  pay("p_rent_P", { cat: "rent", amount: 2000000, point: "Премиум" }),
  pay("p_sal_P", { cat: "salary", amount: 1500000, point: "Премиум" }), mark("p_sal_P", M, { adj: [{ n: "штраф", a: -200000 }, { n: "надбавка", a: 50000 }] }), // adj не влияет
  pay("p_year", { cat: "utility", amount: 1200000, freq: "year", mon: 3, point: "Премиум" }),                 // 1 200 000 / 12
  pay("p_water", { cat: "service", amount: 100000, point: "Премиум", match: "вода, воду" }),                  // касса: подхватывает «за воду»
  pay("p_guard", { cat: "service", amount: 50000, point: "Премиум", src: "bank", match: "охран" }),         // р/с: расход кассы «охрана» не ловит
  pay("p_credit_P", { cat: "credit", amount: 800000, point: "Премиум", src: "bank" }),                     // свой кредит точки
  pay("p_debt", { kind: "debt", cat: "debt", amount: 900000, total: 9000000, point: "Премиум" }),           // долг — не входит
  pay("p_plan", { kind: "plan", cat: "other", amount: 5000000, date: "2026-12-20", point: "Премиум" }),    // разовый — не входит
  pay("p_off", { cat: "rent", amount: 3000000, point: "Премиум", on: false, match: "такси" }),             // отключён: не входит и не ловит
  pay("p_old", { cat: "rent", amount: 999000, point: "Премиум", to: "2026-11" }),                          // закончился
  pay("p_fut", { cat: "rent", amount: 777000, point: "Премиум", from: "2027-01" }),                        // ещё не начался
  pay("p_usd", { cat: "rent", usd: 40, rate: 12500, point: "Яшнабад" }),                                    // 500 000
  pay("p_own", { cat: "service", amount: 300000, point: "Яшнабад" }), mark("p_own", M, { plan: 150000 }),  // своя сумма месяца
  pay("p_yplan", { cat: "other", amount: 2400000, freq: "year", mon: 12, point: "Сергели" }), mark("p_yplan", M, { plan: 600000 }), // год со своей суммой — без деления
  pay("p_local", { cat: "rent", amount: 400000, point: "C1", local: true }),
  pay("p_tax", { cat: "tax", auto: "tax", pct: 4, point: "Общее", src: "bank" }),                          // налог с оборота — в процентах
  pay("p_fot", { cat: "tax", amount: 200000, point: "Общее", src: "bank" }),                                // налог с ФОТ — «Сервисы и налоги»
  pay("p_cs", { cat: "service", amount: 1000000, point: "Общее", src: "bank" }),
  pay("p_csal", { cat: "salary", amount: 2000000, src: "bank" }),                                           // без точки — общее
  pay("p_ccredit", { kind: "debt", cat: "credit", usd: 400, rate: 12500, totalUsd: 40000, point: "Общее", src: "bank" }), // общий кредит 5 000 000
  pay("p_wh", { cat: "rent", amount: 700000, point: "Склад" }),                                             // точки нет в списке
];
const SALES: Row[] = [
  sale("2026-11-10", "Премиум", 6000000),
  ...days("2026-10-20", "2026-12-14").map((d) => sale(d, "Яшнабад", 300000)),                               // ровный темп: прогноз декабря 8,1 млн
  sale("2026-11-12", "Сергели", 1000000),
  sale("2026-11-13", "Сергели", 1000000, { cat: "Погашения долгов", product: "Погашение долга Оправа (продажа 01.11)" }), // не в долях
  sale("2026-12-02", "Премиум", 13000000),
  sale("2026-12-03", "C1", 500000),                                                                          // новая точка: доля по декабрю
];
const ENTS: Row[] = [
  ent("2026-09-05", "Премиум", "Премиум за такси", 100000), ent("2026-10-05", "Премиум", "Премиум за такси", 100000), ent("2026-11-05", "Премиум", "Премиум за такси", 250000, { fact: 200000 }),
  ent("2026-10-07", "Премиум", "Ремонт витрины", 4900000),                                                   // разовый крупный: медиана его гасит
  ...["2026-09-08", "2026-10-08", "2026-11-08"].flatMap((d) => [ent(d, "Премиум", "Премиум за воду", 70000), ent(d, "Премиум", "Охрана", 30000)]),
  ent("2026-11-09", "Премиум", "Аванс продавцу", 500000), ent("2026-11-09", "Премиум", "Доставка линз", 50000), ent("2026-11-09", "Премиум", "Такси", 40000, { cat: "oth" }),
  ent("2026-11-09", "Премиум", "Остаток", 900000, { kind: "bc", type: "inc" }), ent("2026-12-02", "Премиум", "Такси", 60000),          // декабрь не в окне
  ent("2026-11-05", "C1", "C1 за рекламу", 300000),                                                          // первая запись C1 — окно с ноября
];
const data = (cfg?: Partial<BeCfg> | null, settings: Record<string, unknown> = {}, extra: Row[] = []) => toData([
  { col: "settings", id: "sales", data: { points: PTS, ...settings } },
  ...(cfg ? [{ col: "settings", id: "breakeven", data: cfg as Record<string, unknown> }] : []),
  ...PAYS, ...SALES, ...ENTS, ...extra,
]);
const r = on(beMonth(data(), M, null, T)), P = r.points;
const art = (p: string, k: string) => P[p].arts.find((a) => a.key === k)!;

// ---------- 1. статьи из «Платежей» ----------
eq([art("Премиум", "salary").value, art("Премиум", "rent").value, art("Премиум", "utility").value, art("Премиум", "service").value, art("Премиум", "other").value], [1500000, 2000000, 100000, 150000, 0], "Премиум: оклады (adj нет), аренда (без долга, разового, отключённого, from/to), год/12, сервисы");
eq(art("Премиум", "utility").rows.map((x) => [x.a, x.note]), [[100000, "годовой ÷ 12"]], "год / 12 с пометкой");
eq([art("Яшнабад", "rent").value, art("Яшнабад", "rent").rows[0].note, art("Яшнабад", "service").value, art("Яшнабад", "service").rows[0].note], [500000, "в долларах по курсу", 150000, "своя сумма месяца"], "$ × курс и своя сумма месяца");
eq(art("Сергели", "other").value, 600000, "годовой со своей суммой месяца — без деления");
eq([art("C1", "rent").value, art("C1", "rent").rows[0].local], [400000, true], "local — расход точки с пометкой");
eq([r.common.arts.find((a) => a.key === "salary")!.value, r.common.arts.find((a) => a.key === "service")!.value, r.common.total], [2000000, 1200000, 3200000], "общие: без точки и «Общее», налог с ФОТ в сервисах, налог с оборота не входит");
eq([P["Премиум"].creditOwn.value, r.credit.common.value, r.credit.common.rows[0].note], [800000, 5000000, "в долларах по курсу"], "кредит: свой точки и общий (долг-кредит с платежом в месяц)");
eq(r.other.map((x) => [x.name, x.a, x.point, x.note]), [["p_wh", 700000, "Склад", "точки нет в списке"]], "другая точка — отдельно, в расчёт не входит");
ok(!Object.keys(P).includes("Склад"), "неизвестной точки нет в точках");

// ---------- 2. расходы дня ----------
const day = art("Премиум", "day");
eq(day.months, [{ m: "2026-09", a: 130000 }, { m: "2026-10", a: 5030000 }, { m: "2026-11", a: 230000 }], "расходы дня по месяцам: вода (платёж кассы) не входит, охрана (платёж р/с) входит, fact важнее amount, аванс/линзы/oth/bc нет");
eq(day.value, 230000, "расходы дня: медиана трёх месяцев");
eq(day.rows.map((x) => [x.name, x.a]), [["Ремонт витрины", 1633333], ["Премиум за такси", 133333], ["Охрана", 30000]], "топ-3 названий, в среднем за месяц");
eq([art("C1", "day").value, art("C1", "day").months], [300000, [{ m: "2026-11", a: 300000 }]], "новая точка: только месяцы с первой записи; «C1» в названии не вложение");
eq(r.dayMonths, ["2026-09", "2026-10", "2026-11"], "окно — три полных месяца до M");
eq(on(beMonth(data(), "2027-02", null, T)).dayMonths, ["2026-09", "2026-10", "2026-11"], "будущий месяц: окно до текущего");
{
  const d2 = data(null, {}, [pay("p_taxi", { cat: "other", amount: 10000, point: "Премиум", match: "такси", to: "2026-09" })]);
  eq(art2(d2, "Премиум", "day").months!.map((x) => x.a), [30000, 5030000, 230000], "платёж ловит расход только в месяцах своего действия (from/to)");
  // разовый ловит только в месяце своей даты, годовой — только в месяце mon
  const d3 = data(null, {}, [pay("p_once", { kind: "plan", cat: "other", amount: 10000, date: "2026-10-03", point: "Премиум", match: "такси" }),
    pay("p_yr", { cat: "other", amount: 120000, freq: "year", mon: 11, point: "Премиум", match: "охран" })]);
  eq(art2(d3, "Премиум", "day").months!.map((x) => x.a), [130000, 4930000, 200000], "разовый — только в месяце даты, годовой — только в месяце mon");
}
{
  // решение владельца 19.12.2026: всё, что оплачено из кассы, — расход; слова вложений (кондиционер, стройка, мебель) расход дня не пропускают.
  // Ноябрь Премиума: 250 000 (такси, fact 200 000) → 200 000 + охрана 30 000 = 230 000 (вода — платёж, не входит); + кондиционер 1 000 000 + стройматериалы 400 000 = 1 630 000.
  // Медиана [130 000; 5 030 000; 1 630 000] = 1 630 000
  const d4 = data(null, {}, [ent("2026-11-20", "Премиум", "Кондиционер", 1000000), ent("2026-11-21", "Премиум", "Стройматериалы", 400000)]);
  eq([art2(d4, "Премиум", "day").months!.map((x) => x.a), art2(d4, "Премиум", "day").value], [[130000, 5030000, 1630000], 1630000], "кондиционер и стройка теперь расход дня");
}
{
  // U5 (20.12.2026): запись, найденная по списку вложений settings/invest (та же дата и сумма), в расходы дня не входит: «Витрина» 1 000 000 20.11 со списком —
  // ноябрь 230 000 (медиана [130 000; 5 030 000; 230 000] = 230 000); элемент на 21.11 (другой день) — запись остаётся: 1 230 000, медиана 1 230 000;
  // элемент от учредителя не ищется — тоже 1 230 000
  const vit = ent("2026-11-20", "Премиум", "Витрина", 1000000), lst = (d: string, src = "касса"): Row => ({ col: "settings", id: "invest", data: { items: [{ d, p: "Премиум", n: "Витрина", a: 1000000, src }] } });
  eq([art2(data(null, {}, [vit, lst("2026-11-20")]), "Премиум", "day").months!.map((x) => x.a), art2(data(null, {}, [vit, lst("2026-11-20")]), "Премиум", "day").value], [[130000, 5030000, 230000], 230000], "U5: вложение по списку — не расход дня");
  eq([art2(data(null, {}, [vit, lst("2026-11-21")]), "Премиум", "day").value, art2(data(null, {}, [vit, lst("2026-11-20", "учредитель")]), "Премиум", "day").value], [1230000, 1230000], "U5: другой день или учредитель — расход дня");
}
{
  // K5 (20.12.2026): расходы дня по тем же правилам, что «по деньгам» (finKind current): инкассация — перевод, слово менеджера из
  // settings/finance.mgr.match — выплата менеджеру (пропускаются); «НДФЛ от сдачи имущества» — расход (не перевод).
  // U6 (R5, R1): «Доставка из Китая» — карго, расход (как в «по деньгам»); «Комиссия за инкассацию» — расход, не перевод.
  // Ноябрь 230 000 + 150 000 + 400 000 + 20 000 = 800 000
  const k5 = data(null, {}, [ent("2026-11-20", "Премиум", "Инкассация выручки", 500000), ent("2026-11-20", "Премиум", "НДФЛ от сдачи имущества", 150000),
    ent("2026-11-21", "Премиум", "Доставка из Китая", 400000), ent("2026-11-22", "Премиум", "Выдано Вымышленову", 90000), ent("2026-11-23", "Премиум", "Комиссия за инкассацию", 20000),
    { col: "settings", id: "finance", data: { mgr: { match: ["вымышл"] } } }]);
  eq([art2(k5, "Премиум", "day").months!.map((x) => x.a), art2(k5, "Премиум", "day").value], [[130000, 5030000, 800000], 800000], "K5: расходы дня — те же слова, что «по деньгам»");
}
function art2(d: ReturnType<typeof data>, p: string, k: string) { return on(beMonth(d, M, null, T)).points[p].arts.find((a) => a.key === k)!; }

// ---------- 3. доли общих и кредита ----------
eq(r.pts.map((p) => [P[p].commonPct, P[p].basis]), [[40, "prev"], [50, "prev"], [6.67, "prev"], [3.33, "cur"]], "доли по выручке ноября (без погашений), новая точка — по декабрю");
eq(r.pts.reduce((a, p) => a + Math.round(P[p].commonPct * 100), 0), 10000, "сумма долей = 100");
eq(r.pts.map((p) => P[p].common), [1280000, 1600000, 213440, 106560], "общие по долям");
eq(r.pts.map((p) => P[p].creditShared), [2000000, 2500000, 333500, 166500], "общий кредит по долям");
eq([r.pts.reduce((a, p) => a + P[p].common, 0), r.pts.reduce((a, p) => a + P[p].creditShared, 0)], [3200000, 5000000], "суммы долей = общим и кредиту");
{
  const e = on(beMonth(data({ alloc: "equal" }), M, readBeCfg({ alloc: "equal" }), T));
  eq(e.pts.map((p) => [e.points[p].commonPct, e.points[p].basis, e.points[p].common]), PTS.map(() => [25, "equal", 800000]), "поровну");
  const t3 = toData([{ col: "settings", id: "sales", data: { points: ["А", "Б", "В"] } }, pay("x", { amount: 1000000, point: "Общее" }), sale("2026-11-02", "А", 1), sale("2026-11-02", "Б", 1), sale("2026-11-02", "В", 1)]);
  const r3 = on(beMonth(t3, M, null, T));
  eq([r3.pts.map((p) => r3.points[p].commonPct), r3.pts.map((p) => r3.points[p].common)], [[33.34, 33.33, 33.33], [333400, 333300, 333300]], "три равные доли: остаток — первой, Σ = 100");
  const t0 = toData([{ col: "settings", id: "sales", data: { points: ["А", "Б"] } }, pay("x", { amount: 1000001, point: "Общее" })]);
  const r0 = on(beMonth(t0, M, null, T));
  eq(r0.pts.map((p) => [r0.points[p].basis, r0.points[p].common]), [["equal", 500000], ["equal", 500001]], "выручки нет ни у кого — поровну (Σ = общим)");
}
{
  const c = on(beMonth(data(null, { closed: { "Сергели": "2026-11-20" } }), M, null, T));
  eq([c.pts, c.points["Сергели"].closed, c.points["Сергели"].common, c.points["Сергели"].full], [["Премиум", "Яшнабад", "C1"], true, 0, 0], "закрытая до месяца точка — не в расчёте, общих нет");
  eq(c.pts.reduce((a, p) => a + c.points[p].common, 0), 3200000, "закрытая: общие делятся на открытые");
  eq(c.other.find((x) => x.name === "p_yplan")?.note, "своя сумма месяца, точка закрыта", "платёж закрытой точки — в «Другие точки»");
  const x = planFromBe(c, "full", data(null, { closed: { "Сергели": "2026-11-20" } }));
  eq([x.shareText["Сергели"], x.beText["Сергели"]], ["0.00", ""], "planFromBe: закрытая — 0 и пустой порог");
  // закрыта внутри месяца (решение владельца 19.12.2026): точка в месяце остаётся (свои платежи и расходы дня), но доли общих и кредита
  // не получает, и её выручка не входит в веса. Веса — выручка ноября остальных: Премиум 6 000 000, Яшнабад 25 дней × 300 000 = 7 500 000,
  // C1 — декабрь 500 000 (в ноябре не торговала); всего 14 000 000 → доли 42,86 / 53,57 / 3,57 (4286 + 5357 + 357 = 10 000 сотых).
  // Общие 3 200 000: 1 371 520 / 1 714 240 / 114 240; общий кредит 5 000 000: 2 143 000 / 2 678 500 / 178 500.
  const mid = on(beMonth(data(null, { closed: { "Сергели": "2026-12-10" } }), M, null, T)), S = mid.points["Сергели"];
  eq([mid.pts.includes("Сергели"), S.closed, S.closedIn, S.common, S.creditShared, S.commonPct, S.arts.find((a) => a.key === "other")!.value], [true, false, "2026-12-10", 0, 0, 0, 600000], "закрытая в месяце: в месяце со своими платежами, без доли общих и кредита");
  eq(["Премиум", "Яшнабад", "C1"].map((p) => [mid.points[p].commonPct, mid.points[p].common, mid.points[p].creditShared]), [[42.86, 1371520, 2143000], [53.57, 1714240, 2678500], [3.57, 114240, 178500]], "закрытая в месяце: общие и кредит — между открытыми по выручке ноября");
  eq([mid.pts.reduce((a, p) => a + mid.points[p].common, 0), mid.pts.reduce((a, p) => a + mid.points[p].creditShared, 0)], [3200000, 5000000], "закрытая в месяце: Σ долей = общим и кредиту");
  // Сергели: свои 600 000 («Прочее»), расходов дня нет (записей нет) → без кредита и общих порог 600 000 / k
  eq([S.fixed, S.full, S.shared], [600000, Math.round(600000 / K), Math.round(600000 / K)], "закрытая в месяце: порог — только свои расходы");
  const last = on(beMonth(data(null, { closed: { "Сергели": "2026-12-31" } }), M, null, T));
  eq([last.points["Сергели"].closedIn, last.points["Сергели"].common], ["2026-12-31", 0], "последний рабочий день — последний день месяца: тоже «закрыта в месяце»");
  const nxt = on(beMonth(data(null, { closed: { "Сергели": "2027-01-05" } }), M, null, T));
  eq([nxt.points["Сергели"].closedIn, nxt.points["Сергели"].commonPct], [undefined, 6.67], "закрытие в следующем месяце декабрь не трогает");
  const allc = on(beMonth(data(null, { closed: { "Премиум": "2026-12-05", "Яшнабад": "2026-12-05", "Сергели": "2026-12-05", "C1": "2026-12-05" } }), M, null, T));
  eq([allc.pts.map((p) => allc.points[p].commonPct), allc.pts.map((p) => allc.points[p].closedIn)], [[40, 50, 6.67, 3.33], [undefined, undefined, undefined, undefined]], "закрыты в месяце все — делим между всеми, как раньше");
}

// ---------- 4. пороги, варианты, статусы ----------
{
  const fx = 1500000 + 2000000 + 100000 + 150000 + 230000;
  eq([P["Премиум"].fixed, P["Премиум"].own, P["Премиум"].shared, P["Премиум"].full], [fx, Math.round(fx / K), Math.round((fx + 1280000) / K), Math.round((fx + 1280000 + 800000 + 2000000) / K)], "Премиум: own / shared / full");
  eq([P["Премиум"].credit, Math.abs(P["Премиум"].full - P["Премиум"].shared - 2800000 / K) <= 1], [2800000, true], "кредит точки = свой + доля общего; с кредитом − без кредита = кредит / k");
  eq([P["Яшнабад"].full, P["Яшнабад"].shared], [Math.round(4750000 / K), Math.round(2250000 / K)], "Яшнабад: пороги");
  eq([P["Яшнабад"].fact, Math.round(P["Яшнабад"].forecast)], [3600000, 8100000], "Яшнабад: факт и прогноз (plStats)");
  eq([P["Премиум"].v.full.st, P["Яшнабад"].v.full.st, P["Яшнабад"].v.shared.st, P["Сергели"].v.full.st], ["ok", "will", "ok", "no"], "статусы: окупается / по прогнозу / не окупается; вариант без кредита отдельно");
  eq([P["Яшнабад"].v.full.left, P["Яшнабад"].v.full.over, P["Премиум"].v.full.over], [Math.round(4750000 / K) - 3600000, 0, 13000000 - P["Премиум"].full], "не хватает / в плюсе");
  eq([r.net.full, r.net.fact], [r.pts.reduce((a, p) => a + P[p].full, 0), 13000000 + 3600000 + 500000], "сеть: суммы по точкам");
  eq(Math.round(r.net.forecast), Math.round(r.pts.reduce((a, p) => a + P[p].forecast, 0)), "прогноз сети = сумма прогнозов точек");
  const past = on(beMonth(data(), M, null, "2027-01-10")), fut = on(beMonth(data(), "2027-01", null, T));
  eq([past.past, ...past.pts.map((p) => past.points[p].v.full.st)], [true, "ok", "no", "no", "no"], "прошлый месяц: только ok/no");
  eq([fut.future, ...fut.pts.map((p) => fut.points[p].v.full.st), fut.net.v.full.st], [true, null, null, null, null, null], "будущий месяц: статуса нет");
  eq(on(beMonth(data(), M, null, "2026-12-01")).points["Премиум"].v.full.st, "ok", "сегодня 1-е: продажа 02.12 ещё в будущем, но факт месяца считается как у плана");
  const empty = toData([{ col: "settings", id: "sales", data: { points: PTS } }, pay("x", { amount: 1000000, point: "Общее" })]);
  const re = on(beMonth(empty, M, null, T));
  eq([re.points["Премиум"].empty, re.points["Премиум"].fixed, re.points["Премиум"].own, re.points["Премиум"].shared], [true, 0, 0, Math.round(250000 / K)], "точка без расходов: только доля общих");
  const ev = re.points["Премиум"].v;
  eq([ev.full.need, ev.shared.need, ev.full.st, ev.shared.st], [Math.round(250000 / K), Math.round(250000 / K), "no", "no"], "точка без расходов: пороги от доли общих, статус есть");
  const z = on(beMonth(toData([{ col: "settings", id: "sales", data: { points: PTS } }, pay("x", { amount: 1000000, point: "Премиум" })]), M, null, T)).points["Сергели"];
  eq([z.empty, z.v.full.need, z.v.full.st, z.v.shared.st], [true, 0, null, null], "порога нет (need = 0) — статуса нет");
}

// ---------- 5. ручные правки и проценты ----------
{
  const cfg = { points: { "Премиум": { manual: { rent: 3000000, credit: 0 } }, "Нет такой": { manual: { rent: 1 } } }, common: { manual: { salary: 1000000 } }, credit: { manual: 1000000 } };
  const m = on(beMonth(data(cfg), M, beCfgOf(data(cfg)), T)), R = m.points["Премиум"].arts.find((a) => a.key === "rent")!;
  eq([R.value, R.auto, R.manual], [3000000, 2000000, true], "ручная статья: значение, авто рядом, пометка");
  eq([m.points["Премиум"].creditOwn.value, m.points["Премиум"].creditOwn.manual, m.credit.common.value, m.credit.common.auto], [0, true, 1000000, 5000000], "ручной кредит точки и общий");
  eq([m.common.total, m.common.arts[0].manual], [2200000, true], "ручная общая статья");
  ok(!("Нет такой" in m.points), "ручная правка неизвестной точки не создаёт точку");
  eq(on(beMonth(data(), M, readBeCfg({ rates: { cogs: 30 } }), T)).k, 1 - 37.5 / 100, "свой процент товара");
  const fin = on(beMonth(toData([{ col: "settings", id: "finance", data: { taxPct: 5 } }, ...PAYS]), M, null, T));
  eq([fin.rates.tax, fin.rateSrc.tax], [5, "finance"], "налог по умолчанию — из настроек «Аналитики»");
  eq(on(beMonth(data(), M, readBeCfg({ rates: { cogs: 90, tax: 4, bonus: 3.5 } }), T)).rates, { cogs: 26, tax: 4, bonus: 3.5 }, "сумма ≥ 95 — проценты по умолчанию");
  eq(readBeCfg({ rates: { cogs: "x", tax: -1 }, points: { "Премиум": { manual: { rent: 1.5, salary: 5, zzz: 1 } } }, credit: { manual: "x" } }),
    { rates: {}, alloc: "revenue", points: { "Премиум": { manual: { salary: 5 } } }, common: { manual: {} }, credit: { manual: null } }, "битые настройки не ломают расчёт");
  eq(readBeCfg("битый"), null, "битый документ — нет настроек");
}
{
  const good = { rates: { cogs: 25, tax: "", bonus: null }, alloc: "equal", points: { "Премиум": { manual: { rent: 5000000, day: "" } }, "Склад": { manual: { rent: 1 } } }, common: { manual: {} }, credit: { manual: "" } };
  const v = validateBeCfg(good, PTS);
  eq([v.ok, v.cfg?.rates, v.cfg?.points, v.cfg?.credit], [true, { cogs: 25 }, { "Премиум": { manual: { rent: 5000000 } } }, { manual: null }], "проверка: пустое = авто, неизвестная точка отброшена");
  const bads: [string, unknown][] = [
    ["процент больше 90", { rates: { cogs: 91 } }], ["процент отрицательный", { rates: { tax: -1 } }], ["сумма процентов ≥ 95", { rates: { cogs: 60, tax: 30, bonus: 5 } }],
    ["сумма не целая", { points: { "Премиум": { manual: { rent: 10.5 } } } }], ["сумма больше 1e10", { points: { "C1": { manual: { day: 2e10 } } } }],
    ["кредит не число", { credit: { manual: "много" } }], ["способ деления", { alloc: "по кругу" }], ["не объект", "x"],
  ];
  bads.forEach(([w, c]) => eq(validateBeCfg(c, PTS).ok, false, "проверка: " + w));
}

// ---------- 6. «Сделать планом месяца» ----------
{
  const d = data();
  for (const v of ["full", "shared"] as const) {
    const x = planFromBe(r, v, d), th = PTS.map((p) => (v === "full" ? P[p].full : P[p].shared));
    eq([x.total, Object.values(x.be)], [th.reduce((a, b) => a + b, 0), th], `planFromBe ${v}: total = Σ порогов, be = порог`);
    const s = Object.values(x.shareText).reduce((a, t) => a + parseFloat(t), 0);
    ok(Math.abs(s - 100) < 1e-9 && Object.keys(x.shareText).length === PTS.length, `planFromBe ${v}: доли у всех точек, сумма 100`);
    const b = buildPlanDoc(undefined, readPlanCfg(d), M, x.totalText, x.shareText, {}, x.beText);
    ok(b.ok, `planFromBe ${v}: buildPlanDoc принимает`);
    if (b.ok) {
      const dp = toData([{ col: "settings", id: "sales", data: { points: PTS } }, { col: "settings", id: "plan", data: b.doc }, ...PAYS, ...SALES, ...ENTS]);
      const env = planEnv(dp, T), mo = (b.doc.months as Record<string, { total: number; be: Record<string, number> }>)[M];
      eq([mo.total, mo.be], [x.total, Object.fromEntries(PTS.map((p, i) => [p, th[i]]))], `planFromBe ${v}: в документе план и снимок порогов`);
      const pb = planBeFrom(env, M, beThresholds(on(beMonthOf(dp, M, T)), v));
      eq(Object.values(pb).map((q) => q.over), PTS.map(() => false), `planFromBe ${v}: план точки = порогу, «выше плана» не срабатывает`);
      eq(Object.values(pb).map((q) => q.be), th, `planBeFrom ${v}: порог из расчёта`);
      eq(Object.values(planBe(env, M)).map((q) => q.be), th, `planBe ${v}: снимок в плане тот же`);
    }
  }
  eq(planFromBe(on(beMonth(toData([{ col: "settings", id: "sales", data: { points: PTS } }]), M, readBeCfg({}), T)), "full", d).shareText, Object.fromEntries(PTS.map((p) => [p, "0"])), "planFromBe: порогов нет — доли 0");
}

// ---------- 7. кэш, доступ ролей, круговые импорты, формат ----------
{
  const d = data();
  ok(beMonthOf(d, M, T) === beMonthOf(d, M, T) && beMonthOf(d, M, T) !== beMonthOf(d, M, "2026-12-16"), "кэш на (d, M, сегодня)");
  eq(beMonth(toData([{ col: "settings", id: "sales", data: { points: PTS } }, ...SALES]), M, null, T), { on: false, M }, "нет платежей и настроек — расчёт выключен");
  const all: Row[] = [...demoRows(), ...payDemo(), ...planDemo()];
  ok(all.some((x) => x.col === "settings" && x.id === "breakeven") && all.some((x) => x.col === "payments"), "демо: есть платежи и настройки окупаемости");
  const perms = Object.fromEntries(["sales_view", "sales_write", "sales_edit", "exp_view", "exp_add", "exp_edit", "cash_view", "debts_view", "att_view", "analytics", "export", "tasks", "chat", "plan_view"].map((k) => [k, true]));
  for (const who of [{ point: "Премиум", view: [], perms }, { point: "C1", view: ["Премиум", "Яшнабад"], perms }]) {
    const lim = limitRows(all, who), ld = toData(lim);
    eq([lim.some((x) => x.col === "payments" || x.col === "paymarks" || (x.col === "settings" && x.id === "breakeven")), Object.keys(ld.items).length, beCfgOf(ld)], [false, 0, null], "роль " + who.point + ": нет платежей и settings/breakeven");
    eq(beMonthOf(ld, M, T).on, false, "роль " + who.point + ": расчёт окупаемости выключен");
  }
  const src = (f: string) => readFileSync(new URL("../src/features/" + f, import.meta.url), "utf8");
  const imp = /from\s+["'][^"']*beLogic["']/;
  ok(!imp.test(src("plan/logic.ts")) && !imp.test(src("pay/logic.ts")) && !imp.test(src("pay/kpiLogic.ts")) && imp.test(src("../../scripts/be-check.ts")), "plan/logic, pay/logic, kpiLogic не импортируют beLogic");
  eq([fmtM1(57300000), fmtM1(57000000), fmtM1(850000), fmtM1(-2500000), fmtM1(999)], ["57,3 млн", "57 млн", "850 тыс", "−2,5 млн", "999"], "fmtM1");
}

console.log(bad ? `FAIL ${bad} из ${n}` : `Окупаемость: совпало ${n} из ${n}`);
process.exit(bad ? 1 : 0);
