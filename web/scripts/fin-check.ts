// Проверка группы «Финансы» в «Аналитике» (src/features/analytics/fin.ts) на выдуманных данных с ответами, посчитанными вручную:
// P&L «по деньгам» = «Прибыль собственнику» (ownerProfit), P&L «по месяцу» (продажи, погашение, платежи, расходы дня, налог, кредит),
// движение денег (касса как в «Кассе»: остаток прошлого месяца, сдача на счёт, резерв, пересчёт; счёт по выписке), экономика чека
// (25 чеков за месяц при пороге 10 млн, чеке 1 млн и k = 0,4), выход в ноль, разрыв, зарплаты в выручке, долги покупателей на границе
// месяца, наши долги на конец месяца, окупаемость (убыток → срока нет, нет месяцев → «мало данных»), право fin (canFin), месяцы и кэш;
// с 19.12.2026 (U3): закрытые месяцы по отчёту (settings/finance.hist), база налога taxBase (all по умолчанию / cashless / fact), кредит — тело и проценты
// (курс из текста строки), погашения в выручке и валовой без маржи, поправки себестоимости cogsAdj, штрафы и надбавки окладов в №60, остаток кредита по телу (№67).
// U4: «10 000$» курсом не считается, курс месяца только 8 000–20 000, ручные оплаты кредита — телом не больше bodyUsd в месяц, сверка цифр отчёта,
// правило 4 и №65 — погашения без маржи / без погашений.
// с 19.12.2026: вложения только по списку settings/invest (слова и тег C1 — расход, режим legacy — прежний), расширенная экономика чека
// (состав, медиана, диапазоны, дни недели, продавцы по графику смен, маржа против норматива, прошлый месяц) и рекомендации №69.
// U5 (20.12.2026): строки кассы и выписки, найденные по списку вложений (та же дата и сумма ±1 сум), — не расход «по деньгам», «по месяцу» и в №68;
// №61 остаётся (подпись «в т.ч. вложения»); «Вне P&L» — найдено / учредитель / не найдено; сверка «Отчёт и деньги» (bridge, «прочее», «не сходится»);
// K1–K5: карго и «из Китая» — товар, инкассация — перевод, «сдачи имущества» — не перевод, выплаты менеджеру по словам settings/finance.mgr.match,
// settings/finance.extra не берётся в месяце с отчётом (всё — только current).
// U6: карго и «из Китая» снова расход (cargo), комиссии и услуги — не перевод, «сдач» не ловит сдачу имущества/помещения в аренду, слова менеджера от 4 знаков,
// extra не берётся только в закрытом отчётом месяце (histOf), вложения — четыре части (убрано / учтено иначе / учредитель / не найдено), выбор кандидата по словам.
// Запуск: npx tsx scripts/fin-check.ts — падает с кодом 1 при любом расхождении. Все суммы и названия выдуманные.
import "./freeze";
import { toData, type Row } from "../src/lib/source";
import { demoRows } from "../src/lib/demo";
import { demoExtra as payDemo } from "../src/features/pay/demo";
import { demoExtra as planDemo } from "../src/features/plan/demo";
import { demoExtra as salesDemo } from "../src/features/sales/demo";
import { demoExtra as anDemo } from "../src/features/analytics/demo";
import { makeCtx, readHist, readInvest } from "../src/features/analytics/cost";
import { bankKey, entKey, finKind, invMatchOf } from "../src/features/analytics/finWords";
import type { Entry } from "../src/lib/types";
import { creditSplit, histOf, histToOwner, ownerProfit, parseRate } from "../src/features/analytics/logic";
import { FIN_IDS, finMonth, finMonths, type FinMonth, type FinRec, type FinStep } from "../src/features/analytics/fin";
import { kpiMonthOf } from "../src/features/pay/kpiLogic";
import { canFin } from "../src/lib/access";

let bad = 0, n = 0;
const eq = (a: unknown, b: unknown, w: string) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, "получено:", JSON.stringify(a), "ожидалось:", JSON.stringify(b)); } };
const ok = (c: boolean, w: string) => eq(c, true, w);
const must = (f: FinMonth | null): FinMonth => { if (!f) throw new Error("finMonth вернул null"); return f; };
/** лесенка сходится: start/total — уровень, minus — изменение; каждый total равен накопленному */
const walk = (steps: FinStep[]) => { let run = 0; for (const s of steps) { if (s.type === "minus") run += s.value; else if (s.type === "start") run = s.value; else if (run !== s.value) return false; } return steps.every((s) => Number.isInteger(s.value)); };

const PTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
const M = "2026-11", T = "2026-12-15";
let seq = 0;
const pay = (id: string, x: Record<string, unknown>): Row => ({ col: "payments", id, data: { name: id, kind: "fixed", cat: "rent", freq: "month", day: 5, src: "bank", on: true, createdAt: ++seq, ...x } });
const sale = (date: string, point: string, sum: number, x: Record<string, unknown> = {}): Row => ({ col: "sales", id: "s" + ++seq, data: { date, point, sum, qty: 1, price: sum, pay: "Наличные", cat: "Оправы", product: "Оправа", ...x } });
const ent = (date: string, branch: string, name: string, amount: number, x: Record<string, unknown> = {}): Row => ({ col: "entries", id: "e" + ++seq, data: { date, branch, name, amount, type: "exp", cat: "op", source: "day", createdAt: 1, ...x } });

// ---------- основной набор (ноябрь 2026) ----------
const ROWS: Row[] = [
  { col: "settings", id: "sales", data: { points: PTS } },
  { col: "settings", id: "finance", data: { taxPct: 4 } },
  { col: "settings", id: "breakeven", data: { rates: { cogs: 50, tax: 5, bonus: 5 }, alloc: "revenue", points: {}, common: { manual: {} }, credit: { manual: null } } }, // k = 0,4
  pay("p_rent", { cat: "rent", amount: 8500000, point: "Премиум" }),
  pay("p_sal", { cat: "salary", amount: 1000000, point: "Премиум", src: "cash" }),                 // постоянные Премиума: 9 500 000
  pay("p_cr", { cat: "credit", amount: 500000, point: "Премиум" }),                                // свой кредит Премиума
  pay("p_big", { kind: "plan", cat: "other", amount: 2000000, date: "2026-12-20", point: "Общее" }), // разрыв счёта 20.12
  pay("f_p", { kind: "debt", cat: "debt", src: "cash", group: "founder", point: "Премиум", total: 20000000 }),
  pay("f_s", { kind: "debt", cat: "debt", src: "cash", group: "founder", point: "Сергели", total: 19000000 }),
  pay("f_y", { kind: "debt", cat: "debt", src: "cash", group: "founder", point: "Яшнабад", total: 3000000 }),
  pay("f_c1", { kind: "debt", cat: "debt", src: "founder", point: "C1", total: 6000000 }),        // учредитель по src, без группы
  pay("d_c1", { kind: "debt", cat: "debt", src: "cash", point: "C1", total: 1000000 }),           // не учредитель — не вложение
  sale("2026-11-10", "Премиум", 1000000, { cost: 400000 }),
  sale("2026-11-11", "Премиум", 1000000, { cost: 400000, pay: "Терминал" }),
  sale("2026-11-12", "Яшнабад", 500000, { cat: "Погашения долгов", product: "Погашение долга Оправа (продажа 01.10)" }),
  sale("2026-11-14", "Сергели", 5000000, { cost: 1000000, pay: "Перечисление" }),
  ent("2026-11-05", "Премиум", "Премиум за такси", 100000),
  ent("2026-11-06", "Премиум", "Премиум за воду", 20000),
  ent("2026-11-01", "Общее", "Остаток кассы за прошлый месяц", 2000000, { type: "inc", cat: "", source: "manual" }),
  ent("2026-11-03", "Общее", "Приход наличных", 300000, { type: "inc", cat: "", source: "manual" }),
  ent("2026-11-07", "Общее", "Сдача наличных на счёт", 400000, { cat: "oth", source: "manual" }),
  ent("2026-11-08", "Общее", "Пополнение резерва из кассы", 250000, { type: "inc", kind: "rsv", from: "kassa", cat: "", source: "manual" }),
  ent("2026-11-09", "Общее", "Ремонт двери из резерва", 70000, { cat: "oth", fund: "reserve", source: "manual" }),
  { col: "cashlog", id: "c1", data: { amount: 3000000, at: Date.parse("2026-11-29T12:00:00+05:00"), month: "2026-11" } },
  { col: "report", id: "2026-11-02", data: { date: "2026-11-02", rsStart: 10000000, rsEnd: 10000000, bank: [] } },
  { col: "report", id: "2026-11-15", data: { date: "2026-11-15", rsStart: 10000000, rsEnd: 11000000, bank: [{ a: 500000, n: "Оплата кредита" }] } },
];
const d = toData(ROWS), c = makeCtx(d), F = must(finMonth(c, M, T));

// ---------- 60. P&L ----------
{
  const m = F.pl.money!;
  // ownerProfit (с 19.12.2026): выручка 7 500 000 (с погашением 500 000); валовая продаж 7 000 000 − 1 800 000 = 5 200 000 + погашение без маржи 500 000 = 5 700 000;
  // расходы 100 000 + 20 000 + 70 000 (из резерва); кредит по выписке 500 000 (тело не задано — всё проценты);
  // налог: taxBase не задан → «all» = 4 % × 7 500 000 = 300 000; собственнику 5 700 000 − 190 000 − 500 000 − 300 000 = 4 710 000
  eq([m.rev, m.goods, m.gp, m.op, m.tax, m.credit, m.mgr, m.owner], [7500000, 1800000, 5700000, 190000, 300000, 500000, 0, 4710000], "по деньгам: шаги вручную");
  eq([m.repaid, m.taxBase, m.taxUsed, m.creditOn, m.creditBody], [500000, "all", "all", false, 0], "по деньгам: погашения, база налога по умолчанию all, кредит без деления");
  eq(m.owner, Math.round(ownerProfit(c, M)!.owner), "по деньгам = «Прибыль собственнику» (№59)");
  ok(walk(m.steps), "по деньгам: лесенка сходится");
  const x = F.pl.month!.cur;
  // по месяцу (с 19.12.2026): выручка с погашением 7 500 000, товар 1 800 000 (погашение без маржи), платежи точек 9 500 000, расходы дня 120 000 (вода и такси),
  // прочие (Общее) 70 000 — ремонт из резерва (сдача на счёт — перевод, не входит), налог 4 % × 7 500 000 = 300 000, бонусов нет;
  // до кредита 5 700 000 − 9 500 000 − 120 000 − 70 000 − 300 000 = −4 290 000; кредит 500 000; чистая −4 790 000. Расходы по составу = «по деньгам»: 120 000 + 70 000 = 190 000
  eq([x.rev, x.goods, x.gp, x.fixed, x.day, x.common, x.other, x.tax, x.bonus, x.before, x.credit, x.mgr, x.net], [7500000, 1800000, 5700000, 9500000, 120000, 0, 70000, 300000, 0, -4290000, 500000, 0, -4790000], "по месяцу: шаги вручную");
  eq([x.rev, x.gp], [m.rev, m.gp], "оба P&L: одна выручка и валовая (погашения в обоих без маржи)");
  eq(x.day + x.other, m.op, "по месяцу: расходы Кассы те же, что «по деньгам»");
  eq([F.pl.month!.repaid, F.pl.month!.fc, F.pl.live, F.pl.month!.noBe], [500000, null, false, false], "по месяцу: погашение в выручке (показано отдельно), прошлый месяц без прогноза");
  eq(F.pl.month!.arts.filter((a) => a.a).map((a) => [a.key, a.a]), [["salary", 1000000], ["rent", 8500000], ["day", 120000], ["other_common", 70000]], "по месяцу: статьи");
  ok(walk(x.steps), "по месяцу: лесенка сходится");
}

// ---------- 61. ДДС ----------
{
  const k = F.cash.kassa;
  // начало 2 000 000 + наличные продаж 1 500 000 (Премиум 1 000 000 + погашение Яшнабада 500 000) + приход 300 000
  // − расходы 120 000 − сдача на счёт 400 000 − в резерв 250 000 = 3 030 000; пересчёт 3 000 000 → недостача 30 000
  eq([k.start, k.cashIn, k.otherIn, k.expenses, k.move, k.toReserve, k.expected, k.actual, k.diff, k.prevEnd], [2000000, 1500000, 300000, 120000, 400000, 250000, 3030000, 3000000, -30000, null], "касса: вручную");
  ok(walk(k.steps), "касса: лесенка сходится");
  eq(F.cash.reserve, { bal: 180000, mIn: 250000, mOut: 70000, inv: 0 }, "резерв: пополнено, потрачено, остаток");
  const b = F.cash.bank;
  eq([b.start, b.end, b.out, b.inn, b.sales, b.gap], [10000000, 11000000, 500000, 1500000, { term: 1000000, qr: 0, trans: 5000000, total: 6000000 }, 4500000], "счёт: поступило = конец − начало + списания; безнал продаж и «в пути»");
}

// ---------- 62. экономика чека ----------
{
  const u = F.unit!, p = u.pts["Премиум"];
  // Премиум: 2 чека по 1 000 000, k = 0,4 → остаётся 400 000; порог 9 500 000 + кредит 500 000 = 10 000 000 → 25 чеков, 25 рабочих дней → 1 в день
  eq([u.k, u.workDays, p.checks, p.avg, p.keep, p.need, p.perMonth, p.perDay, p.factDay], [0.4, 25, 2, 1000000, 400000, 10000000, 25, 1, 0.1], "чек Премиума: 25 чеков за месяц");
  const a = u.all;
  // сеть: 3 чека на 7 000 000 → средний 2 333 333, остаётся 933 333; 10 000 000 / 933 333 = 10,7 → 11 чеков, 0,4 в день
  eq([a.checks, a.avg, a.keep, a.need, a.perMonth, a.perDay], [3, 2333333, 933333, 10000000, 11, 0.4], "чек сети");
}

// ---------- 63–65 ----------
{
  const be = F.be!, pr = be.rows.find((r) => r.p === "Премиум")!;
  eq([pr.need, pr.fact, pr.st, be.past], [25000000, 2000000, "no", true], "выход в ноль: Премиум 10 000 000 / 0,4");
  eq(F.gap, null, "разрыв: только текущий месяц");
  const g = must(finMonth(c, "2026-12", T)).gap!;
  // старт: касса — пересчёт ноября 3 000 000, счёт — 11 000 000; 15.12 просроченные аренда 8 500 000 и кредит 500 000 → счёт 2 000 000,
  // оклад 1 000 000 из кассы → касса 2 000 000; 20.12 разовый 2 000 000 → счёт 0 (не минус)
  eq([g.cash0, g.bank0, g.horizon, g.first, g.minBank], [3000000, 11000000, "2026-12-31", null, { d: "2026-12-20", v: 0 }], "разрыв: старт, горизонт — конец месяца, счёт доходит до 0, минуса нет");
  const pp = F.pay!.rows.find((r) => r.p === "Премиум")!;
  eq([pp.salary, pp.bonus, pp.fot, pp.rev, pp.pct, pp.n, pp.nSrc, pp.revPer], [1000000, 0, 1000000, 2000000, 0.5, 1, "pay", 2000000], "зарплаты в выручке: Премиум");
}
{
  // разрыв: тот же набор + ещё один платёж 15.12 на 1 000 000 → счёт 15.12 = 1 000 000, 20.12 = −1 000 000
  const d2 = toData([...ROWS, pay("p_more", { kind: "plan", cat: "other", amount: 1000000, date: "2026-12-15", point: "Общее" })]);
  const g = must(finMonth(makeCtx(d2), "2026-12", T)).gap!;
  eq([g.first, g.firstTotal], [{ d: "2026-12-20", pocket: "bank", cash: 2000000, bank: -1000000 }, null], "разрыв: первый минус счёта 20.12, вместе с кассой — нет");
}

// ---------- 60, 62: идущий месяц ----------
{
  // декабрь (сегодня 15.12): рабочих дней 27, прошло 13 (без воскресений 6 и 13); расходы дня 130 000 → по прогнозу 130 000 × 27 / 13 = 270 000,
  // прочие (Общее) 26 000 → 54 000; платежи точек — те же 9 500 000
  const dl = toData([...ROWS, sale("2026-12-10", "Премиум", 3000000, { cost: 1000000 }), ent("2026-12-11", "Премиум", "Премиум за такси", 130000), ent("2026-12-12", "Общее", "Уборка офиса", 26000, { cat: "oth", source: "manual" })]);
  const p = must(finMonth(makeCtx(dl), "2026-12", T)).pl.month!;
  eq([p.cur.day, p.cur.other, p.fc!.day, p.fc!.other, p.fc!.fixed, p.cur.fixed], [130000, 26000, 270000, 54000, 9500000, 9500000], "прогноз месяца: расходы дня и прочие — до конца месяца по рабочим дням");
  ok(walk(p.fc!.steps), "прогноз месяца: лесенка сходится");
  // нет постоянных расходов → чеков до нуля не считаем
  const d0 = toData([{ col: "settings", id: "sales", data: { points: PTS } }, pay("p_zero", { cat: "rent", amount: 1000, point: "Склад" }), sale("2026-11-10", "Премиум", 1000000, { cost: 400000 })]);
  const u0 = must(finMonth(makeCtx(d0), M, T)).unit!.pts["Премиум"];
  eq([u0.need, u0.perMonth, u0.perDay], [0, null, null], "чек: нет постоянных расходов — «—»");
}

// ---------- 66. долги покупателей на границе месяца ----------
{
  const dd = toData([
    { col: "settings", id: "sales", data: { points: PTS } },
    sale("2026-11-20", "Премиум", 300000, { product: "Оправа A", note: "Чек 1 000 000, задаток 300 000; долг 700 000 не записан" }),
    sale("2026-12-03", "Премиум", 700000, { cat: "Погашения долгов", product: "Погашение долга Оправа A (продажа 20.11)", note: "Долг 700 000 от 20.11, оплачено 700 000 — долг закрыт" }),
    sale("2026-10-05", "Яшнабад", 100000, { product: "Линзы B", note: "долг 200 000 не записан" }),
    sale("2026-11-10", "Яшнабад", 50000, { cat: "Погашения долгов", product: "Погашение долга Линзы B (продажа 05.10)", note: "Долг 200 000 от 05.10, оплачено 50 000" }),
  ]);
  const cc = makeCtx(dd), nov = must(finMonth(cc, "2026-11", T)).cust, dec = must(finMonth(cc, "2026-12", T)).cust;
  eq([nov.sum, nov.n, nov.top.map((x) => [x.date, x.rest]), nov.newN, nov.newSum, nov.closedN, nov.asOf], [850000, 2, [["2026-10-05", 150000], ["2026-11-20", 700000]], 1, 700000, 0, "2026-11-30"], "ноябрь: погашение 03.12 долг на конец ноября не закрывает");
  eq([dec.sum, dec.n, dec.closedN, dec.asOf], [150000, 1, 1, T], "декабрь: закрыт, остался частичный");
}

// ---------- 67. наши долги на конец месяца ----------
{
  const dd = toData([
    { col: "settings", id: "sales", data: { points: PTS } },
    pay("od1", { name: "Долг поставщику", kind: "debt", cat: "debt", src: "cash", total: 10000000, paid0: 2000000 }),
    { col: "paymarks", id: "od1_2026-12", data: { amount: 1000000 } },
    pay("od2", { name: "Долг без суммы", kind: "debt", cat: "debt", src: "cash" }),
    pay("od3", { name: "Будущий долг", kind: "debt", cat: "debt", src: "cash", total: 5000000, from: "2027-01" }),
    pay("od4", { name: "Учредителю · C1", kind: "debt", cat: "debt", src: "cash", group: "founder", point: "C1", total: 4000000 }),
  ]);
  const cc = makeCtx(dd), nov = must(finMonth(cc, "2026-11", T)).ours, dec = must(finMonth(cc, "2026-12", T)).ours;
  eq([nov.asOf, nov.sum, nov.noSum, nov.noSumNames, nov.lines.map((l) => [l.name, l.left])], ["2026-11-30", 12000000, 1, ["Долг без суммы"], [["Долг поставщику", 8000000], ["Учредителю", 4000000]]], "ноябрь: оплата декабря не учтена, будущий долг не входит");
  eq([dec.sum, dec.rows.find((r) => r.id === "od1")!.left], [11000000, 7000000], "декабрь: оплата месяца учтена");
}

// ---------- 68. окупаемость ----------
{
  const b = must(finMonth(c, "2026-12", T)).back, row = (p: string) => b.rows.find((r) => r.p === p)!;
  // полный месяц один — ноябрь. Премиум до кредита: 1 200 000 − 9 500 000 − 120 000 − налог 4 % × 2 000 000 (база all) 80 000 = −8 500 000 → убыток;
  // Сергели 5 000 000 − 1 000 000 − налог 200 000 = 3 800 000 → 19 000 000 / 3 800 000 = 5 мес.
  eq([row("Премиум").avg, row("Премиум").months, row("Премиум").loss], [-8500000, null, true], "Премиум: прибыль ≤ 0 → срока нет");
  eq([row("Сергели").inv, row("Сергели").n, row("Сергели").avg, row("Сергели").months, row("Сергели").leftMonths], [19000000, 1, 3800000, 5, 5], "Сергели: 5 месяцев");
  eq([row("Яшнабад").few, row("Яшнабад").months], [true, null], "Яшнабад: продаж нет (только погашение) — мало данных");
  eq([row("C1").inv, row("C1").few, b.main], [6000000, true, "C1"], "C1: учредитель по src founder, чужой долг точки не вложение");
}

// ---------- 60: вложения — только по списку settings/invest (решение владельца 19.12.2026) ----------
{
  // к основному набору: «Кондиционер C1» 1 000 000 из кассы и строка с тегом C1 300 000 — теперь расходы; список вложений: ноябрь 5 000 000 + 2 000 000, декабрь — не в счёт
  const dv = toData([...ROWS,
    ent("2026-11-16", "C1", "Кондиционер C1", 1000000), ent("2026-11-17", "Общее", "Доставка мебели", 300000, { tag: "C1", cat: "oth", source: "manual" }),
    { col: "settings", id: "invest", data: { items: [
      { d: "2026-11-03", p: "C1", n: "Витрины", a: 5000000, src: "учредитель" }, { d: "2026-11-20", p: "C1", n: "Кондиционер", a: 2000000, src: "р/с" },
      { d: "2026-12-01", p: "C1", n: "Вывеска", a: 900000, src: "касса" }, { d: "битая", a: 1 }, { d: "2026-11-05", a: -5 },
    ] } },
  ]);
  const cv = makeCtx(dv), cur = ownerProfit(cv, M)!, old = ownerProfit(cv, M, "legacy")!;
  // current: расходы 190 000 + 1 000 000 + 300 000 = 1 490 000; собственнику 4 710 000 − 1 300 000 = 3 410 000; вложения 7 000 000 (справочно)
  eq([cur.op, cur.inv, Math.round(cur.owner)], [1490000, 7000000, 3410000], "current: кондиционер и тег C1 — расход, вложения по списку месяца");
  // legacy: как до 19.12 — слова и тег C1 → вложения 1 300 000, расходы 190 000, собственнику 4 641 429
  eq([old.op, old.inv, Math.round(old.owner)], [190000, 1300000, 4641429], "legacy: прежние правила (для сверки parity)");
  eq([must(finMonth(cv, M, T)).pl.money!.inv, must(finMonth(cv, M, T)).pl.money!.owner], [7000000, 3410000], "№60 по деньгам = current");
  eq([ownerProfit(c, M)!.inv], [0], "списка нет — вложений 0");
}

// ---------- 62: экономика чека — состав, медиана, диапазоны, дни, продавцы, маржа, прошлый месяц ----------
const U_ROWS: Row[] = [
  { col: "settings", id: "sales", data: { points: PTS } },
  { col: "settings", id: "breakeven", data: { rates: { cogs: 50, tax: 5, bonus: 5 }, alloc: "revenue", points: {}, common: { manual: {} }, credit: { manual: null } } },
  pay("pay_A", { name: "Продавец А", cat: "salary", amount: 1000000, point: "Премиум" }), pay("pay_B", { name: "Продавец Б", cat: "salary", amount: 1000000, point: "Премиум" }),
  { col: "settings", id: "kpi", data: { points: { "Премиум": "shift", "Яшнабад": "shared" }, shifts: { "Премиум": { anchor: "2026-11-02", order: ["A", "B"], days: 1 } },
    sellers: [{ sid: "A", point: "Премиум", pay: "pay_A" }, { sid: "B", point: "Премиум", pay: "pay_B" }] } },
  sale("2026-11-02", "Премиум", 1000000, { check: "p1", cost: 300000 }),                                                        // без линз (Пн, А)
  sale("2026-11-03", "Премиум", 600000, { check: "p2", cat: "Очковые линзы", product: "Линзы 1.56", cost: 200000 }),            // только линзы (Вт, Б)
  sale("2026-11-04", "Премиум", 800000, { check: "p3", cost: 400000 }),                                                         // оправа + линзы (Ср, А)
  sale("2026-11-04", "Премиум", 1200000, { check: "p3", cat: "Очковые линзы", product: "Линзы 1.67", cost: 300000 }),
  sale("2026-11-05", "Премиум", 300000, { check: "p4", product: "Задаток за оправу" }),                                         // задаток: чек, но не в составе (Чт, Б)
  sale("2026-11-06", "Премиум", 0, { check: "p5", note: "оправа в подарок" }),                                                   // нулевой чек — не чек
  sale("2026-11-07", "Сергели", 500000, { check: "b1", cat: "Оправа", product: "Frame X" }),                                    // Billz: категории «Оправа» и «Линзы»
  sale("2026-11-07", "Сергели", 700000, { check: "b1", cat: "Линзы", product: "Lens Y" }),
  sale("2026-11-09", "Яшнабад", 400000, { check: "y1" }),                                                                       // один чек у точки
];
{
  const F2 = must(finMonth(makeCtx(toData(U_ROWS)), M, T)), u = F2.unit!, p = u.pts["Премиум"], y = u.pts["Яшнабад"], sg = u.pts["Сергели"];
  // Премиум: чеки 1 000 000, 600 000, 2 000 000, 300 000 (задаток) → 4 чека, выручка 3 900 000, средний 975 000, медиана (600 000 + 1 000 000) / 2 = 800 000
  eq([p.checks, p.avg, p.median], [4, 975000, 800000], "Премиум: чеки, средний, медиана");
  // диапазоны (граница включительно): 300 000 → «до 300 тыс.»; 600 000 и ровно 1 000 000 → «300 тыс. – 1 млн»; 2 000 000 → «1–3 млн»
  eq(p.bands.map((b) => [b.n, b.share]), [[1, 0.25], [2, 0.5], [1, 0.25], [0, 0]], "Премиум: диапазоны");
  // состав: задаток и нулевой чек не считаются → 3 чека; с линзами 2 (p2 только линзы, p3 оправа + линзы) → 2/3; позиций (1 + 1 + 2) / 3 = 1,3
  eq([p.comp.n, Math.round(p.comp.lensShare! * 1000), p.comp.frameLens, p.comp.lensOnly, p.comp.noLens, p.comp.items],
    [3, 667, { n: 1, avg: 2000000 }, { n: 1, avg: 600000 }, { n: 1, avg: 1000000 }, 1.3], "Премиум: состав чека (без линз, только линзы, оправа + линзы)");
  // маржа: с ценой покупки 3 600 000 из 3 900 000 (покрытие 0,92), себестоимость 1 200 000 → 2/3; с чека 975 000 × 2/3 = 650 000;
  // норматив 1 − 50 % → 487 500; разница +162 500 сум на чек
  eq([p.gpCheck, p.normM, p.diff, Math.round(p.cover * 100)], [650000, 0.5, 162500, 92], "Премиум: маржа против норматива");
  // продавцы по графику (день через день с 02.11: А, Б, А, Б): А — 1 000 000 и 2 000 000 → 1 500 000; Б — 600 000 и 300 000 → 450 000
  eq(p.sellers, [{ sid: "A", name: "Продавец А", n: 2, avg: 1500000 }, { sid: "B", name: "Продавец Б", n: 2, avg: 450000 }], "Премиум: по продавцам смен");
  eq([y.sellers, u.all.sellers], [null, null], "без графика смен (режим «общий») и «Все точки» — продавцов нет");
  // дни недели: по одному чеку в Пн–Чт → «мало чеков» (нужно от 5), средний не показываем
  eq(p.wd.map((w) => [w.n, w.avg, w.few]), [[1, null, true], [1, null, true], [1, null, true], [1, null, true], [0, null, true], [0, null, true], [0, null, true]], "Премиум: дни недели — мало чеков");
  // один чек у точки: медиана = чек, диапазон «300 тыс. – 1 млн» 100 %, состав — без линз
  eq([y.checks, y.median, y.bands[1].share, y.comp.lensShare, y.comp.lensOnly.avg], [1, 400000, 1, 0, null], "Яшнабад: один чек");
  // Сергели (категории Billz «Оправа» / «Линзы»): оправа + линзы; цен покупки нет → маржи и разницы нет
  eq([sg.checks, sg.comp.lensShare, sg.comp.frameLens, sg.margin, sg.diff], [1, 1, { n: 1, avg: 1200000 }, null, null], "Сергели: категории Billz, без цен покупки");
  eq([p.prev, u.all.prev], [null, null], "прошлый месяц пуст — сравнения нет");
  eq(must(finMonth(makeCtx(toData(U_ROWS)), "2026-09", T)).unit, null, "месяц без продаж — блока нет");
  // прошлый месяц: 10 чеков Премиума в октябре по 500 000 → сравнение есть; 9 чеков — нет
  const oct = (k: number) => Array.from({ length: k }, (_, i) => sale(`2026-10-${String(5 + i).padStart(2, "0")}`, "Премиум", 500000, { check: "o" + i }));
  const p10 = must(finMonth(makeCtx(toData([...U_ROWS, ...oct(10)])), M, T)).unit!.pts["Премиум"].prev, p9 = must(finMonth(makeCtx(toData([...U_ROWS, ...oct(9)])), M, T)).unit!.pts["Премиум"].prev;
  eq([p10?.M, p10?.checks, p10?.avg, p10?.median, p10?.lensShare, p9], ["2026-10", 10, 500000, 500000, 0, null], "прошлый месяц: от 10 чеков");
  // дни недели от 5 чеков: пять понедельников ноября по 100 000
  const mons = ["02", "09", "16", "23", "30"].map((dd, i) => sale(`2026-11-${dd}`, "C1", 100000, { check: "m" + i }));
  const w = must(finMonth(makeCtx(toData([...U_ROWS, ...mons])), M, T)).unit!.pts["C1"].wd[0];
  eq([w.n, w.avg, w.few], [5, 100000, false], "дни недели: от 5 чеков — средний есть");
  // мало цен покупки (покрытие 0,5 < 0,6): разницы с нормой нет
  const lowc = must(finMonth(makeCtx(toData([...U_ROWS, sale("2026-11-10", "C1", 100000, { check: "c1", cost: 50000 }), sale("2026-11-10", "C1", 100000, { check: "c1" })])), M, T)).unit!.pts["C1"];
  eq([lowc.cover, lowc.margin, lowc.diff], [0.5, 0.5, null], "мало цен покупки — с нормой не сравниваем");
}

// ---------- 69: рекомендации ----------
const recOf = (rows: Row[], m = M, t = T) => must(finMonth(makeCtx(toData(rows)), m, t)).rec;
const has = (l: FinRec[], k: FinRec["k"], p: string) => l.filter((x) => x.k === k && x.point === p);
const BASE: Row[] = [
  { col: "settings", id: "sales", data: { points: PTS } },
  { col: "settings", id: "breakeven", data: { rates: { cogs: 50, tax: 5, bonus: 5 }, alloc: "revenue", points: {}, common: { manual: {} }, credit: { manual: null } } },
];
/** n чеков точки в ноябре по рабочим дням со 02.11, из них lens — с линзами (оправа + линзы) */
const NOV_WORK = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`).filter((x) => new Date(x + "T00:00:00Z").getUTCDay() !== 0);
const checks = (p: string, n: number, lens: number, sum = 1000000, x: Record<string, unknown> = {}): Row[] =>
  Array.from({ length: n }, (_, i) => i < lens
    ? [sale(NOV_WORK[i % NOV_WORK.length], p, sum / 2, { check: p + i, ...x }), sale(NOV_WORK[i % NOV_WORK.length], p, sum / 2, { check: p + i, cat: "Очковые линзы", product: "Линзы", ...x })]
    : [sale(NOV_WORK[i % NOV_WORK.length], p, sum, { check: p + i, ...x })]).flat();
{
  // правило 1: Премиум 10 чеков, с линзами 4 (40 %); Яшнабад 10 чеков, 6 с линзами (60 %); сеть 10 / 20 = 50 % → ниже на 10 п.п. ровно — порог «≥ 10» срабатывает
  const r1 = recOf([...BASE, ...checks("Премиум", 10, 4), ...checks("Яшнабад", 10, 6)]);
  eq([has(r1, "lens", "Премиум").length, has(r1, "lens", "Премиум")[0]?.severity, has(r1, "lens", "Яшнабад").length], [1, 2, 0], "правило 1: ниже сети ровно на 10 п.п. — сработало (≥)");
  ok((has(r1, "lens", "Премиум")[0]?.text || "").includes("40 %") && (has(r1, "lens", "Премиум")[0]?.text || "").includes("50 %"), "правило 1: в тексте доли точки и сети");
  // Яшнабад 11 чеков, 6 с линзами: сеть 10 / 21 = 47,6 % → Премиум ниже на 7,6 п.п. — не сработало
  eq(has(recOf([...BASE, ...checks("Премиум", 10, 4), ...checks("Яшнабад", 11, 6)]), "lens", "Премиум").length, 0, "правило 1: ниже сети меньше 10 п.п. — молчит");
  // у Премиума 9 чеков (меньше 10) — данных мало, молчит
  eq(has(recOf([...BASE, ...checks("Премиум", 9, 0), ...checks("Яшнабад", 10, 10)]), "lens", "Премиум").length, 0, "правило 1: мало чеков — молчит");
}
{
  // правило 3: аренда Премиума 10 000 000, k = 0,4, чек 1 000 000 → с чека 400 000, до нуля 25 чеков за месяц, рабочих дней 25 → 1 в день.
  // 20 чеков → 0,8 в день: «+0,2 чека», сократить постоянные на 10 000 000 − 400 000 × 0,8 × 25 = 2 000 000; 0,8 ≥ 0,7 → серьёзность 2
  const rent = pay("r_P", { cat: "rent", amount: 10000000, point: "Премиум" });
  const r3 = has(recOf([...BASE, rent, ...checks("Премиум", 20, 0)]), "checks", "Премиум");
  eq([r3.length, r3[0]?.severity, r3[0]?.text], [1, 2, "Премиум: нужно +0,2 чека в день или сократить постоянные на 2,0 млн"], "правило 3: чеков меньше нужного — сработало");
  // 25 чеков → 1,0 в день = нужному — не сработало (ровно на пороге)
  eq(has(recOf([...BASE, rent, ...checks("Премиум", 25, 0)]), "checks", "Премиум").length, 0, "правило 3: ровно нужное число чеков — молчит");
  // первая продажа 23.11 → рабочих дней точки 7 (23–28, 30) < 10 — молчит; без платежей (порога нет) — молчит
  eq(has(recOf([...BASE, rent, sale("2026-11-23", "Премиум", 1000000)]), "checks", "Премиум").length, 0, "правило 3: меньше 10 рабочих дней точки — молчит");
  eq(has(recOf([...BASE, ...checks("Премиум", 5, 0)]), "checks", "Премиум").length, 0, "правило 3: нет постоянных расходов — молчит");
  // 10 чеков → 0,4 в день < 0,7 × 1 → серьёзность 3
  eq(has(recOf([...BASE, rent, ...checks("Премиум", 10, 0)]), "checks", "Премиум")[0]?.severity, 3, "правило 3: меньше 70 % нужного — срочно");
}
{
  // правило 4 (ноябрь прошёл → выручка факт): платежи Премиума аренда 8 000 000 + оклады 2 000 000 = 10 000 000;
  // 20 чеков по 1 000 000 с себестоимостью 600 000 → маржа 0,4 → валовая 8 000 000 < 10 000 000 → сработало, статьи — Аренда, Оклады
  const pays = [pay("r4", { cat: "rent", amount: 8000000, point: "Премиум" }), pay("s4", { cat: "salary", amount: 2000000, point: "Премиум" })];
  const r4 = has(recOf([...BASE, ...pays, ...checks("Премиум", 20, 0, 1000000, { cost: 600000 })]), "fixed", "Премиум");
  eq([r4.length, r4[0]?.severity, r4[0]?.text], [1, 3, "Премиум не окупает постоянные: крупнейшие — Аренда, Оклады"], "правило 4: платежи выше валовой — сработало");
  // себестоимость 500 000 → маржа 0,5 → валовая 10 000 000 = платежам — не сработало (ровно)
  eq(has(recOf([...BASE, ...pays, ...checks("Премиум", 20, 0, 1000000, { cost: 500000 })]), "fixed", "Премиум").length, 0, "правило 4: валовая = платежам — молчит");
  // цен покупки нет — маржи нет, молчит
  eq(has(recOf([...BASE, ...pays, ...checks("Премиум", 20, 0)]), "fixed", "Премиум").length, 0, "правило 4: нет цен покупки — молчит");
  // сортировка: срочные (3) раньше важных (2)
  const all4 = recOf([...BASE, ...pays, ...checks("Премиум", 20, 0, 1000000, { cost: 600000 })]);
  ok(all4.every((x, i) => i === 0 || all4[i - 1].severity >= x.severity) && all4.every((x) => x.text.length <= 140), "рекомендации: по серьёзности, текст до 140 знаков");
}
{
  // правило 7 (идёт декабрь, сегодня 15.12, проверяем дни до 13.12; воскресенья 6 и 13 — выходные): Премиум продавал 01 и 02.12, дальше чеков нет →
  // 03–05, 07–12 — 9 рабочих дней подряд без чеков → сработало (срочно: месяц идёт)
  const dec = (p: string, ds: string[]) => ds.map((x, i) => sale("2026-12-" + x, p, 500000, { check: p + "d" + i }));
  const r7 = has(recOf([...BASE, ...dec("Премиум", ["01", "02"])], "2026-12"), "gap", "Премиум");
  eq([r7.length, r7[0]?.severity, r7[0]?.why.startsWith("нет чеков 03.12–12.12")], [1, 3, true], "правило 7: дни без чеков — сработало");
  // один рабочий день без чеков (08.12) — не сработало (нужно 2 подряд)
  const all = ["01", "02", "03", "04", "05", "07", "09", "10", "11", "12"];
  eq(has(recOf([...BASE, ...dec("Премиум", all)], "2026-12"), "gap", "Премиум").length, 0, "правило 7: один день без чеков — молчит");
  // 12.12 и 14.12 без чеков: 14.12 ещё не проверяем (листы вносят с опозданием) → только один день — молчит
  eq(has(recOf([...BASE, ...dec("Премиум", ["01", "02", "03", "04", "05", "07", "08", "09", "10", "11"])], "2026-12"), "gap", "Премиум").length, 0, "правило 7: вчера и позавчера не проверяем");
  // чеков в месяце нет — молчит; точка закрыта в декабре — молчит
  eq(has(recOf([...BASE, ...dec("Яшнабад", ["01"])], "2026-12"), "gap", "Премиум").length, 0, "правило 7: у точки нет чеков в месяце — молчит");
  const shut = [{ col: "settings", id: "sales", data: { points: PTS, closed: { "Премиум": "2026-12-02" } } }, BASE[1], ...dec("Премиум", ["01", "02"])] as Row[];
  eq(has(recOf(shut, "2026-12"), "gap", "Премиум").length, 0, "правило 7: точка закрыта в месяце — молчит");
}

// ---------- правки ревью 19.12.2026 (U2) ----------
{
  // R1: обналичка — перевод (current: не расход и не вложение; legacy — по-старому вложение); покупка корп. картой — расход (в legacy — вложение по слову)
  const dr = toData([...ROWS,
    { col: "report", id: "2026-11-20", data: { date: "2026-11-20", rsStart: 11000000, rsEnd: 10000000, bank: [{ a: 1000000, n: "Обналичка" }] } },
    ent("2026-11-18", "Общее", "Покупка корп картой: бумага для принтера", 50000, { cat: "oth", source: "manual" }),
  ]);
  const cr = makeCtx(dr), cur = ownerProfit(cr, M)!, old = ownerProfit(cr, M, "legacy")!;
  // current: расходы 190 000 + 50 000 = 240 000, вложений нет; legacy: расходы 190 000, вложения 1 000 000 + 50 000 = 1 050 000
  eq([cur.op, cur.inv, old.op, old.inv], [240000, 0, 190000, 1050000], "R1: обналичка — перевод, корп. карта — расход (current)");
  const fr = must(finMonth(cr, M, T));
  // по месяцу: расходы дня 120 000 + прочие (Общее) 70 000 + 50 000 = 240 000 = «по деньгам»; на счёте переводы: обналичка 1 000 000
  eq([fr.pl.month!.cur.day + fr.pl.month!.cur.other, fr.cash.bank.move], [240000, 1000000], "R1: по месяцу = по деньгам, обналичка в переводах счёта");
}
{
  // R2: доля менеджера 10 % от Премиума. Валовая Премиума: 2 000 000 × (1 − 0,4) = 1 200 000; налог 4 % × терминал 1 000 000 = 40 000.
  // Расходы базы: Премиум 100 000 + 20 000, «Общее» ремонт 70 000 + кондиционер офиса 200 000 = 390 000; «Общее» с тегом C1 (300 000) — расход C1, в базу не входит.
  // current: база 1 200 000 − 390 000 − 40 000 = 770 000 → 77 000. legacy: кондиционер и тег C1 — вложения → база 1 200 000 − 190 000 − 40 000 = 970 000 → 97 000
  const dm = toData([...ROWS.map((r) => (r.col === "settings" && r.id === "finance" ? { ...r, data: { taxPct: 4, mgr: { points: ["Премиум"], share: 10 } } } : r)),
    ent("2026-11-17", "Общее", "Доставка мебели", 300000, { tag: "C1", cat: "oth", source: "manual" }),
    ent("2026-11-18", "Общее", "Кондиционер офис", 200000, { cat: "oth", source: "manual" }),
  ]);
  const cm = makeCtx(dm), a = ownerProfit(cm, M)!.mgr!, b = ownerProfit(cm, M, "legacy")!.mgr!;
  eq([a.base, a.a, b.base, b.a], [770000, 77000, 970000, 97000], "R2: «Общее» с тегом C1 — в базу менеджера не входит, прочие «Общее» входят");
}
{
  // R4: чек с пометкой «долг 500 000 не записан» (название обычное) в состав не входит: состав по-прежнему 3 чека, всего чеков 5
  const dn = toData([...U_ROWS, sale("2026-11-05", "Премиум", 400000, { check: "p6", note: "Чек 900 000, оплачено 400 000 — долг 500 000 не записан" })]);
  const p = must(finMonth(makeCtx(dn), M, T)).unit!.pts["Премиум"];
  eq([p.checks, p.comp.n, p.comp.noLens.n], [5, 3, 1], "R4: неполный чек по пометке «долг N не записан» — не в составе");
}
{
  // R5: правило 4 при покрытии ценами покупки 0,5 (< 0,6) молчит; ровно 0,6 — сработало.
  // 20 чеков по 1 000 000, аренда 8 000 000 + оклады 2 000 000; с себестоимостью 600 000 у 10 чеков → маржа 0,4, покрытие 0,5; у 12 чеков → покрытие 0,6,
  // валовая 20 000 000 × 0,4 = 8 000 000 < 10 000 000 → сработало
  const pays = [pay("r5", { cat: "rent", amount: 8000000, point: "Премиум" }), pay("s5", { cat: "salary", amount: 2000000, point: "Премиум" })];
  const mk = (k: number) => Array.from({ length: 20 }, (_, i) => sale(NOV_WORK[i], "Премиум", 1000000, { check: "q" + i, ...(i < k ? { cost: 600000 } : {}) }));
  eq([has(recOf([...BASE, ...pays, ...mk(10)]), "fixed", "Премиум").length, has(recOf([...BASE, ...pays, ...mk(12)]), "fixed", "Премиум").length], [0, 1], "R5: правило 4 молчит при покрытии < 0,6, ровно 0,6 — сработало");
}
{
  // R7: Премиум в декабре: чек 01, без чеков 02–05 (4 рабочих дня), чеки 07–10, без чеков 11–12 (2 дня) → берём самый длинный отрезок 02–05
  const ds = ["01", "07", "08", "09", "10"].map((x, i) => sale("2026-12-" + x, "Премиум", 500000, { check: "g" + i }));
  const r7 = has(recOf([...BASE, ...ds], "2026-12"), "gap", "Премиум");
  eq([r7.length, r7[0]?.why.startsWith("нет чеков 02.12–05.12"), r7[0]?.text.startsWith("Премиум: 4 рабочих дня подряд")], [1, true, true], "R7: самый длинный отрезок без чеков");
}
{
  // R8: правило 3 — первая продажа точки без погашений и нулевых строк. Погашение 02.11 и подарок 03.11 не считаются → первая продажа 23.11,
  // рабочих дней точки 7 (< 10) — молчит (раньше первой считалась бы 02.11 → 25 дней → сработало бы)
  const rent = pay("r8", { cat: "rent", amount: 10000000, point: "Премиум" });
  const r8 = recOf([...BASE, rent, sale("2026-11-02", "Премиум", 200000, { cat: "Погашения долгов", product: "Погашение долга Оправа (продажа 01.10)" }),
    sale("2026-11-03", "Премиум", 0, { note: "оправа в подарок" }), sale("2026-11-23", "Премиум", 1000000)]);
  eq(has(r8, "checks", "Премиум").length, 0, "R8: погашение и нулевая строка — не первая продажа");
}

// ---------- месяцы, кэш, права ----------
{
  eq(finMonths(null, "2026-12-15"), ["2026-09", "2026-10", "2026-11", "2026-12"], "месяцы с сентября по текущий");
  eq(finMonths(null, "2026-08-30"), [], "до сентября — пусто");
  eq([finMonth(c, "2027-01", T), finMonth(c, "2026-08", T)], [null, null], "будущий месяц и раньше сентября — null");
  ok(finMonth(c, M, T) === finMonth(c, M, T) && finMonth(c, M, T) !== finMonth(c, M, "2026-12-16"), "кэш на (d, M, сегодня)");
  eq(FIN_IDS, [60, 61, 62, 63, 64, 65, 66, 67, 68, 69], "ids группы");
  const A = (role: string, perms: Record<string, boolean>) => ({ role, perms }) as Parameters<typeof canFin>[0];
  eq([canFin(A("owner", {})), canFin(A("owner", {}), true), canFin(A("admin", { fin: true })), canFin(A("admin", {})), canFin(A("admin", { fin: false })),
    canFin(A("seller", { fin: true })), canFin(A("cashier", { fin: true })), canFin(A("marketer", { fin: true }))],
  [true, false, true, false, false, false, false, false], "canFin: владелец всегда (кроме демо &off=fin), админ по fin, остальные никогда");
}

// ---------- U3 (19.12.2026): точный P&L по методике отчётов ----------
const finSet = (x: Record<string, unknown>): Row => ({ col: "settings", id: "finance", data: { taxPct: 4, ...x } });
const withFin = (x: Record<string, unknown>, extra: Row[] = []) => toData([...ROWS.filter((r) => !(r.col === "settings" && r.id === "finance")), finSet(x), ...extra]);
{
  // база налога: cashless — 4 % × безнал 6 000 000 = 240 000 (как раньше); fact — строка «Налог с оборота» в декабре 350 000 (за ноябрь);
  // fact без строки — откат на all: 4 % × 7 500 000 = 300 000 с пометкой
  const taxRow: Row = { col: "report", id: "2026-12-10", data: { date: "2026-12-10", rsStart: 11000000, rsEnd: 10650000, bank: [{ a: 350000, n: "Налог с оборота за ноябрь" }] } };
  const oc = ownerProfit(makeCtx(withFin({ taxBase: "cashless" })), M)!, of = ownerProfit(makeCtx(withFin({ taxBase: "fact" }, [taxRow])), M)!;
  const o0 = ownerProfit(makeCtx(withFin({ taxBase: "fact" })), M)!, ob = ownerProfit(makeCtx(withFin({ taxBase: "мусор" })), M)!;
  eq([oc.tax, oc.taxUsed, of.tax, of.taxUsed, o0.tax, o0.taxUsed, o0.taxNote !== "", ob.tax, ob.taxBase], [240000, "cashless", 350000, "fact", 300000, "all", true, 300000, "all"], "налог: cashless / fact по строке M+1 / fact без строки → all / неизвестное значение → all");
  // по месяцу при fact: налог сети = уплаченное в декабре; точкам — по доле выручки (сумма долей = 350 000 с точностью до округления)
  const ff = must(finMonth(makeCtx(withFin({ taxBase: "fact" }, [taxRow])), M, T));
  eq([ff.pl.month!.cur.tax, ff.pl.month!.taxUsed, ff.pl.outside!.taxPaid], [350000, "fact", null], "налог fact: по месяцу — уплаченное, «вне P&L» налог не дублируется");
  // база менеджера: налог всегда 4 % с безнала его магазинов (Премиум: терминал 1 000 000 → 40 000), от taxBase не зависит
  const mg = (x: Record<string, unknown>) => ownerProfit(makeCtx(withFin({ mgr: { points: ["Премиум"], share: 10 }, ...x }, [taxRow])), M)!.mgr!;
  eq([mg({ taxBase: "all" }).base, mg({ taxBase: "fact" }).base, mg({ taxBase: "cashless" }).base], [1200000 - 190000 - 40000, 1200000 - 190000 - 40000, 1200000 - 190000 - 40000], "база менеджера: налог с безнала при любой taxBase");
}
{
  // курс из текста: три формы, доллары и даты курсом не считаются
  eq([parseRate("Оплата кредита (покупка валюты по курсу 12 345,60)"), parseRate("по курсу цб 1$=11876.20"), parseRate("курс 11,765.43"), parseRate("Оплата кредита за март 640$"), parseRate("платёж 10.12.2026 кредит"), parseRate("Платёж по кредиту")],
    [12345.6, 11876.2, 11765.43, null, null, null], "курс из текста: «12 345,60», «1$=11876.20», «11,765.43»; 640$, дата и пусто — нет");
}
// кредит: долг 10 000 $ по курсу платежа 12 000, платёж 30 000 000 в месяц с октября, тело 2 000 $
const CR: Row[] = [
  { col: "settings", id: "sales", data: { points: PTS } },
  finSet({ credit: { bodyUsd: 2000 } }),
  pay("cr", { kind: "debt", cat: "credit", totalUsd: 10000, rate: 12000, amount: 30000000, from: "2026-10", match: "кредит", day: 10, point: "Общее" }),
  sale("2026-11-10", "Премиум", 10000000, { cost: 4000000 }),
  // октябрь: «500$» — курса в тексте нет → курс платежа 12 000 → 6 000 000 / 12 000 = 500 $ < 2 000 $ → вся строка — проценты
  { col: "report", id: "2026-10-10", data: { date: "2026-10-10", rsStart: 90000000, rsEnd: 84000000, bank: [{ a: 6000000, n: "Оплата кредита за октябрь 500$" }] } },
  // ноябрь: 30 000 000 по курсу 12 500 → 2 400 $ ≥ 2 000 $ → тело 2 000 × 12 500 = 25 000 000, проценты 5 000 000; вторая строка (100 $) — проценты
  { col: "report", id: "2026-11-10", data: { date: "2026-11-10", rsStart: 84000000, rsEnd: 54000000, bank: [{ a: 30000000, n: "Оплата кредита (покупка валюты по курсу 12 500,00)" }] } },
  { col: "report", id: "2026-11-20", data: { date: "2026-11-20", rsStart: 54000000, rsEnd: 52750000, bank: [{ a: 1250000, n: "Кредит проценты по курсу цб 1$=12500.00" }] } },
];
{
  const dc = toData(CR), cc = makeCtx(dc), sp = creditSplit(cc, M), so = creditSplit(cc, "2026-10");
  eq([sp.total, sp.body, sp.interest, sp.rate, sp.lines.map((x) => [x.body, x.interest, x.src])], [31250000, 25000000, 6250000, 12500, [[25000000, 5000000, "текст"], [0, 1250000, "текст"]]], "кредит ноября: тело с первой строки ≥ 2 000 $, вторая — проценты");
  eq([so.body, so.interest, so.lines[0].src, so.note !== ""], [0, 6000000, "курс платежа", true], "кредит октября: 500 $ < тела — целиком проценты (курс платежа)");
  const o = ownerProfit(cc, M)!;
  // по деньгам: выручка 10 000 000 − товар 4 000 000 = 6 000 000; налог 400 000; проценты 6 250 000 → собственнику −650 000; тело 25 000 000 — вне P&L
  eq([o.credit, o.creditBody, Math.round(o.owner)], [6250000, 25000000, -650000], "по деньгам: в P&L только проценты");
  eq(ownerProfit(cc, M, "legacy")!.credit, 31250000, "legacy: весь платёж (сверка parity не меняется)");
  const f = must(finMonth(cc, M, T));
  // по месяцу: платёж из «Платежей» 30 000 000 − тело 2 000 × 12 500 = 5 000 000 процентов; №63 считает весь платёж
  eq([f.pl.month!.cur.credit, f.pl.month!.credit.full, f.pl.month!.credit.body, f.pl.outside!.body], [5000000, 30000000, 25000000, 25000000], "по месяцу: проценты = платёж − тело; «вне P&L» — тело");
  ok(f.pl.month!.cur.steps.some((x) => x.label === "Проценты по кредиту") && walk(f.pl.month!.cur.steps), "по месяцу: шаг «Проценты по кредиту», лесенка сходится");
  // №67: тело снято один раз (ноябрь) → 10 000 − 2 000 = 8 000 $; по курсу последней строки 12 500 → 100 000 000 из 125 000 000
  const r = f.ours.rows.find((x) => x.id === "cr")!;
  eq([r.total, r.paid, r.left, r.usd], [125000000, 25000000, 100000000, { total: 10000, left: 8000, n: 1, rate: 12500 }], "№67: остаток кредита по телу в долларах");
  eq(f.ours.sum, 100000000, "№67: «мы должны» — с остатком по телу");
  // без bodyUsd — как «Платежи»: 10 000 × 12 000 − все оплаты 37 250 000
  const r0 = must(finMonth(makeCtx(toData(CR.map((x) => (x.col === "settings" && x.id === "finance" ? finSet({}) : x)))), M, T)).ours.rows.find((x) => x.id === "cr")!;
  eq([r0.total, r0.left, r0.usd], [120000000, 82750000, undefined], "№67 без тела в настройках — прежний расчёт");
  // курс не найден нигде (у платежа нет rate, в тексте нет) — вся строка проценты с пометкой
  const dn = makeCtx(toData([CR[0], CR[1], pay("cr2", { kind: "debt", cat: "credit", total: 50000000, amount: 3000000, from: "2026-11", match: "кредит" }),
    { col: "report", id: "2026-11-11", data: { date: "2026-11-11", rsStart: 1, rsEnd: 1, bank: [{ a: 3000000, n: "Платёж по кредиту" }] } }]));
  const sn = creditSplit(dn, M);
  eq([sn.body, sn.interest, sn.lines[0].rate, sn.note], [0, 3000000, null, "курс не найден — строка целиком в процентах"], "курс не найден — всё проценты");
}
{
  // поправка себестоимости: +200 000 линзы Премиума, −50 000 общая → сеть +150 000; Премиум +200 000
  const dj = withFin({ cogsAdj: { [M]: [{ n: "Линзы по листу", a: 200000, p: "Премиум" }, { n: "Общая поправка", a: -50000 }, { n: "пусто", a: 0 }] } });
  const cj = makeCtx(dj), o = ownerProfit(cj, M)!, f = must(finMonth(cj, M, T));
  eq([Math.round(o.gp), o.cogsAdj, f.pl.money!.gp, f.pl.month!.cur.gp, f.pl.month!.cur.goods, f.pl.month!.cogsAdj], [5550000, 150000, 5550000, 5550000, 1950000, 150000], "cogsAdj: валовая 5 700 000 − 150 000 в обоих P&L");
  // №62 маржа: Премиум 0,6 − 200 000 / 2 000 000 = 0,5; сеть (7 000 000 − 1 800 000) / 7 000 000 − 150 000 / 7 000 000 = 0,7214
  const u = f.unit!, r3 = (x: number | null) => (x == null ? null : Math.round(x * 10000) / 10000);
  eq([r3(u.pts["Премиум"].margin), u.pts["Премиум"].adj, r3(u.all.margin), u.all.adj, u.pts["Сергели"].adj], [0.5, 200000, 0.7214, 150000, 0], "cogsAdj в марже №62: точке — её строки, сети — все");
  eq(ownerProfit(cj, M, "legacy")!.gp, ownerProfit(c, M, "legacy")!.gp, "legacy: поправки не применяются");
}
{
  // штрафы и надбавки окладов: оклад Премиума 1 000 000 — штраф −100 000 и надбавка +30 000; общий оклад 2 000 000 — штраф −50 000;
  // оклад со своей суммой месяца — adj не действуют; штраф больше оклада — не ниже 0
  const extra: Row[] = [
    pay("p_csal", { cat: "salary", amount: 2000000, point: "Общее" }),
    pay("p_sal2", { cat: "salary", amount: 300000, point: "Сергели" }),
    pay("p_sal3", { cat: "salary", amount: 400000, point: "Сергели" }),
    { col: "paymarks", id: "p_sal_" + M, data: { adj: [{ n: "опоздание", a: -100000 }, { n: "бонус", a: 30000 }] } },
    { col: "paymarks", id: "p_csal_" + M, data: { adj: [{ n: "штраф", a: -50000 }] } },
    { col: "paymarks", id: "p_sal2_" + M, data: { plan: 300000, adj: [{ n: "не действует", a: -999999 }] } },
    { col: "paymarks", id: "p_sal3_" + M, data: { adj: [{ n: "больше оклада", a: -1000000 }] } },
  ];
  const db = withFin({}, extra), f = must(finMonth(makeCtx(db), M, T)), f0 = must(finMonth(makeCtx(withFin({}, extra.filter((r) => r.col !== "paymarks"))), M, T));
  // точки: −100 000 + 30 000 − 400 000 (оклад p_sal3 не ниже 0) = −470 000; общие: −50 000
  eq([f.pl.month!.cur.fixed - f0.pl.month!.cur.fixed, f.pl.month!.cur.common - f0.pl.month!.cur.common, f.pl.month!.fines, f.pl.month!.raises], [-470000, -50000, -550000, 30000], "штрафы и надбавки: в платежах точек и общих");
  eq(f.be!.rows.map((r) => r.need), f0.be!.rows.map((r) => r.need), "штрафы и надбавки: пороги выхода в ноль не меняются");
}
{
  // месяц по отчёту: hist ноября (новый формат, проценты отдельно) и октября (старый формат); текущий месяц из hist игнорируется
  const H = {
    [M]: { rev: 9000000, repaid: 1000000, cogs: 3000000, opex: 2500000, opexArts: [{ n: "Аренда", a: 2000000 }, { n: "Связь", a: 500000 }], opProfit: 3500000,
      tax: 360000, taxBase: "all", credit: { body: 24000000, interest: 1000000, inOpex: false }, mgr: 600000, mgrAdv: 200000, owner: 1540000, checks: 30, inv: 5000000, note: "тест", src: "отчёт" },
    "2026-10": { rev: 5000000, cogs: 2000000, opex: 1000000, tax: 100000, mgr: 0, owner: 1900000, checks: 10, profitAfterTax: 1900000 },
    "2026-12": { rev: 1, cogs: 0, opex: 0, tax: 0, mgr: 0, owner: 1 },
  };
  const ch = makeCtx(withFin({ hist: H })), fh = must(finMonth(ch, M, T));
  eq([fh.pl.month, fh.pl.hist!.h.owner, fh.pl.hist!.outside], [null, 1540000, { body: 24000000, inv: 5000000 }], "hist: «по месяцу» нет, цифры отчёта");
  // «По деньгам» в закрытом месяце — расчёт сайта (ownerProfit не читает hist), а не цифры отчёта
  const hm = ownerProfit(ch, M)!;
  ok(!!fh.pl.hist && !!fh.pl.money, "hist: есть и отчёт, и «по деньгам»");
  eq([fh.pl.money!.rev, fh.pl.money!.gp, fh.pl.money!.tax, fh.pl.money!.credit, fh.pl.money!.owner], [Math.round(hm.rev), Math.round(hm.gp), Math.round(hm.tax), Math.round(hm.credit), Math.round(hm.owner)], "hist: «по деньгам» = ownerProfit без hist");
  ok(walk(fh.pl.money!.steps), "hist: лесенка «по деньгам» сходится");
  // лесенка: 9 000 000 − 3 000 000 = 6 000 000 − 2 500 000 − налог 360 000 − проценты 1 000 000 − менеджеру 600 000 = 1 540 000
  eq(fh.pl.hist!.steps.map((x) => x.value), [9000000, -3000000, 6000000, -2500000, -360000, -1000000, -600000, 1540000], "hist: лесенка отчёта");
  ok(walk(fh.pl.hist!.steps), "hist: лесенка сходится");
  const ho = histToOwner(ch, M, histOf(ch, M, T)!);
  eq([ho.rev, ho.gp, ho.op, ho.credit, ho.tax, ho.mgr!.a, ho.owner, ho.repaid], [9000000, 6000000, 2500000, 1000000, 360000, 600000, 1540000, 1000000], "hist → №59: те же цифры");
  // старый формат: opProfit = 5 000 000 − 2 000 000 − 1 000 000 = 2 000 000, база налога cashless; не сходится с owner на 0 — без шага «Разница»
  const old = histOf(ch, "2026-10", T)!;
  eq([old.opProfit, old.taxBase, old.credit, old.repaid], [2000000, "cashless", null, 0], "hist старого формата");
  eq(histOf(ch, "2026-12", T), null, "hist текущего месяца не действует");
  eq(must(finMonth(ch, "2026-12", T)).pl.hist, null, "декабрь (идёт) — расчёт, не отчёт");
  // база налога: ноябрь по отчёту «all», октябрь — «cashless» → пометка; декабрь (all) к ноябрю (all) — без пометки
  eq([fh.pl.taxBaseDiff !== null, must(finMonth(ch, "2026-12", T)).pl.taxBaseDiff], [true, null], "▲/▼: база налога прошлого месяца другая — пометка");
  // «Разница отчёта», если цифры отчёта не сходятся
  const cx = makeCtx(withFin({ hist: { [M]: { ...H[M], owner: 1500000 } } }));
  const st = must(finMonth(cx, M, T)).pl.hist!.steps;
  eq([st[st.length - 2].label, st[st.length - 2].value, st[st.length - 1].value], ["Разница отчёта", -40000, 1500000], "hist: не сходится — шаг «Разница отчёта», итог = отчёт");
  // кредит целым платежом (body 0): шаг «Кредит», лесенка та же и сходится
  const cz = makeCtx(withFin({ hist: { [M]: { ...H[M], credit: { body: 0, interest: 1000000, inOpex: false } } } }));
  const sz = must(finMonth(cz, M, T)).pl.hist!.steps;
  eq([sz.some((x) => x.label === "Кредит"), sz.some((x) => x.label === "Проценты по кредиту"), sz.map((x) => x.value)], [true, false, [9000000, -3000000, 6000000, -2500000, -360000, -1000000, -600000, 1540000]], "hist: body 0 — шаг «Кредит»");
  ok(walk(sz), "hist: body 0 — лесенка сходится");
}

// ---------- U4 (19.12.2026): правки после ревью ----------
{
  // R1: число, за которым сразу «$», «usd», «долл», «у.е.», — сумма в долларах, не курс; «1$=11876.20» — курс 11 876,20
  eq([parseRate("Погашение кредита 10 000$"), parseRate("Погашение кредита 10 000 USD по курсу 12 100,50"), parseRate("Кредит 9 500 долл"), parseRate("кредит 15000 у.е."), parseRate("по курсу цб 1$=11876.20")],
    [null, 12100.5, null, null, 11876.2], "R1: доллары перед знаком — не курс; курс после слова «курс» — да");
  // R1 в кредите: декабрь — строка «Погашение кредита 10 000$» на 120 000 000 → курс не из текста, а платежа 12 000 → 10 000 $ ≥ 2 000 $:
  // тело 2 000 × 12 000 = 24 000 000, проценты 96 000 000 (раньше курс 10 000 → тело 20 000 000)
  const big: Row = { col: "report", id: "2026-12-10", data: { date: "2026-12-10", rsStart: 200000000, rsEnd: 80000000, bank: [{ a: 120000000, n: "Погашение кредита 10 000$" }] } };
  const cb = makeCtx(toData([...CR, big])), sb = creditSplit(cb, "2026-12");
  eq([sb.body, sb.interest, sb.rate, sb.src], [24000000, 96000000, 12000, "курс платежа"], "R1: «10 000$» в строке кредита — не курс, курс платежа");
  // R1 в №67: тело снято в ноябре и декабре → 10 000 − 4 000 = 6 000 $; курс — последний из текста (12 500), а не «10 000»
  const rb = must(finMonth(cb, "2026-12", T)).ours.rows.find((x) => x.id === "cr")!;
  eq(rb.usd, { total: 10000, left: 6000, n: 2, rate: 12500 }, "R1: №67 — «10 000$» курсом не считается");
}
{
  // R2: курс месяца из settings/finance.rates — только 8 000–20 000: 125 (опечатка) не берётся → курс платежа; 11 000 — курс месяца
  const withRates = (r: Record<string, number>) => makeCtx(toData(CR.map((x) => (x.col === "settings" && x.id === "finance" ? finSet({ credit: { bodyUsd: 2000 }, rates: r }) : x))));
  eq([creditSplit(withRates({ "2026-10": 125 }), "2026-10").lines[0].src, creditSplit(withRates({ "2026-10": 11000 }), "2026-10").lines[0].src, creditSplit(withRates({ "2026-10": 125000 }), "2026-10").lines[0].rate],
    ["курс платежа", "курс месяца", 12000], "R2: курс месяца вне 8 000–20 000 не берётся");
}
{
  // R7: ручные оплаты кредита — телом не больше 2 000 $ за месяц: отметка октября 50 000 000 (≈ 4 167 $ по курсу платежа 12 000) → 2 000 $;
  // оплата 05.11 на 30 000 000 — в ноябре тело уже снято строкой выписки → ничего; итого 10 000 − 2 000 − 2 000 = 6 000 $ × 12 500 = 75 000 000
  const crm = CR.map((x) => (x.col === "payments" && x.id === "cr" ? pay("cr", { ...(x.data as Record<string, unknown>), pays: [{ date: "2026-11-05", amount: 30000000 }] }) : x));
  const fm = must(finMonth(makeCtx(toData([...crm, { col: "paymarks", id: "cr_2026-10", data: { amount: 50000000 } }])), M, T));
  const r = fm.ours.rows.find((x) => x.id === "cr")!;
  eq([r.usd, r.left], [{ total: 10000, left: 6000, n: 2, rate: 12500 }, 75000000], "R7: ручные оплаты — тело не больше 2 000 $ в месяц");
}
{
  // R4: отчёт не сходится — статьи 2 400 000 против расходов 2 500 000 (−100 000), операционная 3 400 000 против 9 000 000 − 3 000 000 − 2 500 000 (−100 000);
  // итог 1 500 000 против суммы строк 1 540 000 → «Разница отчёта» −40 000 и в №59 (до менеджера 2 100 000 против 6 000 000 − 2 500 000 − 1 000 000 − 360 000)
  const H = { rev: 9000000, repaid: 1000000, cogs: 3000000, opex: 2500000, opexArts: [{ n: "Аренда", a: 2000000 }, { n: "Связь", a: 400000 }], opProfit: 3400000,
    tax: 360000, taxBase: "all", credit: { body: 24000000, interest: 1000000, inOpex: false }, mgr: 600000, owner: 1500000, src: "отчёт" };
  const ch = makeCtx(withFin({ hist: { [M]: H } })), hh = must(finMonth(ch, M, T)).pl.hist!, ho = histToOwner(ch, M, histOf(ch, M, T)!);
  eq([hh.artsDiff, hh.opDiff, hh.tp, ho.before - (ho.gp - ho.op - ho.credit - ho.tax)], [-100000, -100000, 4, -40000], "R4: сверка отчёта — статьи, операционная, итог");
  // R9: opProfit строкой и ownerEst не true — не берутся
  const h9 = histOf(makeCtx(withFin({ hist: { [M]: { ...H, opProfit: "3400000", ownerEst: "да" } } })), M, T)!;
  eq([h9.opProfit, h9.ownerEst], [3500000, false], "R9: opProfit — только число, ownerEst — только true");
}
{
  // R5: правило 4 в прошедшем месяце — валовая = продажи × маржа + погашения без маржи: 20 чеков по 1 000 000 с себестоимостью 600 000 (маржа 0,4) → 8 000 000
  // + погашение 2 500 000 = 10 500 000 ≥ платежей 10 000 000 → молчит (раньше: 22 500 000 × 0,4 = 9 000 000 < 10 000 000 — срабатывало)
  const pays = [pay("r5", { cat: "rent", amount: 8000000, point: "Премиум" }), pay("s5", { cat: "salary", amount: 2000000, point: "Премиум" })];
  const rp = sale("2026-11-20", "Премиум", 2500000, { cat: "Погашения долгов", product: "Погашение долга Оправа (продажа 01.10)" });
  eq(has(recOf([...BASE, ...pays, ...checks("Премиум", 20, 0, 1000000, { cost: 600000 }), rp]), "fixed", "Премиум").length, 0, "R5: правило 4 — погашения в валовой без маржи");
}
{
  // R6: №65 — выручка без погашений: Яшнабад только с погашением 500 000 → выручка 0, доля null; сеть 7 000 000 (без погашения)
  const y = F.pay!.rows.find((r) => r.p === "Яшнабад")!;
  eq([y.rev, y.pct, F.pay!.total.rev], [0, null, 7000000], "R6: №65 — выручка без погашений долгов");
}


// ---------- U5 (20.12.2026): вложения по списку — не расход; сверка «Отчёт и деньги» ----------
const inv = (...items: Record<string, unknown>[]): Row => ({ col: "settings", id: "invest", data: { items } });
const VIT = ent("2026-11-16", "C1", "Витрина", 1000000);
{
  // совпало по дате и сумме (±1 сум: в списке 1 000 001): расходы как в основном наборе 190 000, собственнику 4 710 000;
  // вложения месяца 1 000 001 (список), найдено и убрано из расходов 1 000 001 (U6: суммы «из них» — по списку, чтобы их сумма = вложениям), не найдено — нет
  const ca = makeCtx(toData([...ROWS, VIT, inv({ d: "2026-11-16", p: "C1", n: "Витрина", a: 1000001, src: "касса" })])), o = ownerProfit(ca, M)!, f = must(finMonth(ca, M, T));
  eq([o.op, Math.round(o.owner), o.inv, o.invKilled, o.invOther, o.invFounder, o.invMissing], [190000, 4710000, 1000001, 1000001, 0, 0, []], "U5: совпало по дате и сумме ±1 — не расход");
  eq([f.pl.money!.op, f.pl.money!.invKilled, f.pl.month!.cur.day, f.pl.month!.cur.other, f.pl.outside!.invKilled], [190000, 1000001, 120000, 70000, 1000001], "U5: №60 по деньгам и по месяцу без вложения (расходы дня C1 = 0)");
  eq(f.pl.month!.cur.day + f.pl.month!.cur.other, f.pl.money!.op, "U5: по месяцу = по деньгам");
  // №61 не меняется: касса считает запись (реальные деньги) и подписывает «в т.ч. вложения 1 000 000»: расходы кассы 120 000 + 1 000 000
  eq([f.cash.kassa.expenses, f.cash.kassa.inv, f.cash.bank.inv], [1120000, 1000000, 0], "U5: №61 — вложение остаётся в расходах кассы, подпись «в т.ч.»");
  // legacy со списком и без — одинаково: «Витрина» не слово вложений, расход 190 000 + 1 000 000
  const lv = ownerProfit(ca, M, "legacy")!, l0 = ownerProfit(makeCtx(toData([...ROWS, VIT])), M, "legacy")!;
  eq([lv.op, lv.inv, lv.invKilled, lv.invOther, Math.round(lv.owner)], [l0.op, l0.inv, 0, 0, Math.round(l0.owner)], "U5: legacy список не читает");
  eq(lv.op, 1190000, "U5: legacy — 190 000 + 1 000 000");
  // ±2 сум — уже не совпадение
  eq(ownerProfit(makeCtx(toData([...ROWS, VIT, inv({ d: "2026-11-16", p: "C1", n: "Витрина", a: 1000002, src: "касса" })])), M)!.op, 1190000, "U5: сумма отличается на 2 — не совпало");
}
{
  // та же сумма в другой день — не совпало: расход 1 190 000, собственнику 3 710 000; не найдено — с подсказкой «та же сумма 16.11»
  const cb = makeCtx(toData([...ROWS, VIT, inv({ d: "2026-11-17", p: "C1", n: "Витрина", a: 1000000, src: "касса" })])), o = ownerProfit(cb, M)!;
  eq([o.op, Math.round(o.owner), o.invKilled], [1190000, 3710000, 0], "U5: другой день — не совпало");
  eq(o.invMissing, [{ d: "2026-11-17", p: "C1", n: "Витрина", a: 1000000, src: "касса", near: { d: "2026-11-16", n: "Витрина" } }], "U5: не найдено, подсказка — строка с той же суммой в другой день");
  eq([must(finMonth(cb, M, T)).pl.month!.cur.day, must(finMonth(cb, M, T)).pl.outside!.invMissing.length], [1120000, 1], "U5: по месяцу — расход дня C1 остался");
}
{
  // два одинаковых элемента и одна строка: погашена одна, второй — «не найдено» (подсказки нет: строка с той же суммой только в этот день и занята)
  const it = { d: "2026-11-16", p: "C1", n: "Витрина", a: 1000000, src: "касса" };
  const o = ownerProfit(makeCtx(toData([...ROWS, VIT, inv(it, it)])), M)!;
  eq([o.op, o.inv, o.invKilled, o.invMissing], [190000, 2000000, 1000000, [it]], "U5: два элемента, одна строка — погашена одна");
  // учредитель не ищется: строка кассы остаётся расходом
  const of = ownerProfit(makeCtx(toData([...ROWS, VIT, inv({ ...it, src: "учредитель" })])), M)!;
  eq([of.op, of.invFounder, of.invKilled, of.invMissing], [1190000, 1000000, 0, []], "U5: src «учредитель» — не ищется");
}
{
  // корп. карта: два элемента по 10 000 000 и две строки выписки по 10 000 000 в один день — погашены обе; без списка расходы 20 190 000
  const day: Row = { col: "report", id: "2026-11-21", data: { date: "2026-11-21", bank: [{ a: 10000000, n: "Пополнение корп карты" }, { a: 10000000, n: "Пополнение корп карты" }] } };
  const k = { d: "2026-11-21", p: "Общее", n: "Корп. карта", a: 10000000, src: "корп карта" };
  const dk = toData([...ROWS, day, inv(k, k)]), ck = makeCtx(dk), o = ownerProfit(ck, M)!;
  eq([ownerProfit(makeCtx(toData([...ROWS, day])), M)!.op, o.op, o.invKilled, o.invMissing.length], [20190000, 190000, 20000000, 0], "U5: корп. карта — две строки выписки по 10 млн погашены");
  eq([invMatchOf(dk).kill.has(bankKey("2026-11-21", 0)), invMatchOf(dk).kill.has(bankKey("2026-11-21", 1)), must(finMonth(ck, M, T)).cash.bank.inv], [true, true, 20000000], "U5: ключи строк выписки, №61 «в т.ч. вложения» по счёту");
  // найдена строка другого класса (кредит 15.11): «найдено, учтено как закупка или перевод» (R2: invOther, не invKilled) — кредит остаётся 500 000,
  // в «не найдено» не попадает; №61 «в том числе вложения» по счёту — 0 (строка не убиралась из расходов)
  const co = makeCtx(toData([...ROWS, inv({ d: "2026-11-15", p: "Общее", n: "Платёж", a: 500000, src: "р/с" })])), oc = ownerProfit(co, M)!;
  eq([oc.credit, oc.op, oc.invKilled, oc.invOther, oc.invMissing, must(finMonth(co, M, T)).cash.bank.inv], [500000, 190000, 0, 500000, [], 0], "U5/R2: строка кредита найдена — расход и кредит не меняются, invOther");
}
{
  // порядок выбора: «резерв» берёт запись из резерва, хотя раньше по id идёт запись кассы; «р/с» без строки выписки — во втором проходе любую (кассу);
  // точка элемента важнее порядка id: две записи кассы 23.11 по 200 000 (Премиум, C1), элемент C1 — запись C1
  const kE = ent("2026-11-22", "Общее", "Шкаф", 300000), rE = ent("2026-11-22", "Общее", "Шкаф", 300000, { fund: "reserve", cat: "oth", source: "manual" });
  const pE = ent("2026-11-23", "Премиум", "Полка", 200000), cE = ent("2026-11-23", "C1", "Полка", 200000);
  const ds = toData([...ROWS, kE, rE, pE, cE, inv({ d: "2026-11-22", n: "Шкаф", a: 300000, src: "р/с" }, { d: "2026-11-22", n: "Шкаф", a: 300000, src: "резерв" }, { d: "2026-11-23", p: "C1", n: "Полка", a: 200000, src: "касса" })]);
  const im = invMatchOf(ds), key = (r: Row) => entKey({ id: r.id } as Entry);
  eq([im.kill.get(key(rE))?.src, im.kill.get(key(kE))?.src, im.kill.has(key(cE)), im.kill.has(key(pE))], ["резерв", "р/с", true, false], "U5: свой источник, затем любой; точка элемента");
  // погашены шкаф ×2 и полка C1; полка Премиума 200 000 — расход
  eq(ownerProfit(makeCtx(ds), M)!.op, 190000 + 200000, "U5: расходы без погашенных строк");
  ok(invMatchOf(ds) === im, "U5: сопоставление кэшируется на Data");
}
{
  // №68: продажа C1 2 000 000 (себестоимость 1 000 000) и витрина в кассе C1 1 000 000 по списку: до кредита 1 000 000 − налог 80 000 = 920 000
  // (без списка −80 000 → убыток); вложено 6 000 000 → 6 000 000 / 920 000 = 6,5 мес.
  const c1 = sale("2026-11-10", "C1", 2000000, { cost: 1000000 });
  const row = (rs: Row[]) => must(finMonth(makeCtx(toData(rs)), "2026-12", T)).back.rows.find((r) => r.p === "C1")!;
  const a = row([...ROWS, VIT, c1, inv({ d: "2026-11-16", p: "C1", n: "Витрина", a: 1000000, src: "касса" })]), b = row([...ROWS, VIT, c1]);
  eq([a.avg, a.months, b.avg, b.loss], [920000, 6.5, -80000, true], "U5: №68 — вложение не в расходах точки");
}
{
  // мусор в settings/invest: не массив, строка, NaN/Infinity, неизвестный src → «касса», m/cat сохраняются (пустой note — нет)
  eq([readInvest("мусор"), readInvest({ items: "x" }), readInvest(null)], [[], [], []], "U5: settings/invest не массив — пусто");
  eq(readInvest({ items: [{ d: "2026-11-16", a: NaN }, { d: "2026-11-16", a: Infinity }, { d: "2026-11-16", a: "12", src: "банк", m: "2026-11", cat: "ремонт", note: " " }, 5, null] }),
    [{ d: "2026-11-16", p: "", n: "", a: 12, src: "касса", m: "2026-11", cat: "ремонт" }], "U5: битые строки пропущены, src по умолчанию «касса»");
  const cj = makeCtx(toData([...ROWS, { col: "settings", id: "invest", data: { items: "битый" } }]));
  eq([ownerProfit(cj, M)!.op, ownerProfit(cj, M)!.inv, must(finMonth(cj, M, T)).pl.outside!.invMissing], [190000, 0, []], "U5: битый список — без исключений");
}
{
  // сверка «Отчёт и деньги»: hist ноября против «по деньгам» основного набора. Разница = деньги − отчёт:
  // выручка 7 500 000 − 9 000 000 = −1 500 000; товар 1 800 000 − 3 000 000 = −1 200 000; расходы 190 000 − 2 500 000 = −2 310 000; налог 300 000 − 360 000 = −60 000;
  // кредит 500 000 − 1 000 000 = −500 000; менеджеру 0 − 600 000 = −600 000; собственнику 4 710 000 − 1 540 000 = 3 170 000 =
  // −1 500 000 + 1 200 000 + 2 310 000 + 60 000 + 500 000 + 600 000 → сходится. Статьи −2 000 000 и −300 000 → «прочее» −2 310 000 + 2 300 000 = −10 000
  const H = { rev: 9000000, repaid: 1000000, cogs: 3000000, opex: 2500000, opexArts: [{ n: "Аренда", a: 2000000 }, { n: "Связь", a: 500000 }], opProfit: 3500000,
    tax: 360000, taxBase: "all", credit: { body: 24000000, interest: 1000000, inOpex: false }, mgr: 600000, mgrAdv: 200000, owner: 1540000, checks: 30, inv: 5000000, src: "отчёт" };
  const br = [{ n: "Аренда оплачена в декабре", a: -2000000 }, { n: "Связь", a: -300000 }, { n: "мусор", a: NaN }, { n: 5, a: 100 }, { n: "Ноль", a: 0 }, { n: "Строкой", a: "7" }, { n: "Бесконечность", a: Infinity }];
  const rc = must(finMonth(makeCtx(withFin({ hist: { [M]: { ...H, bridge: br } } })), M, T)).pl.hist!.recon!;
  eq(rc.rows.map((r) => [r.key, r.rep, r.money, r.diff]), [["rev", 9000000, 7500000, -1500000], ["goods", 3000000, 1800000, -1200000], ["op", 2500000, 190000, -2310000], ["tax", 360000, 300000, -60000],
    ["credit", 1000000, 500000, -500000], ["mgr", 600000, 0, -600000], ["owner", 1540000, 4710000, 3170000]], "U5: сверка — строки и разница «деньги − отчёт»");
  eq([rc.bridge, rc.other, rc.mismatch], [[{ n: "Аренда оплачена в декабре", a: -2000000 }, { n: "Связь", a: -300000 }], -10000, 0], "U5: статьи bridge (мусор пропущен), «прочее», сходится");
  // «прочее» до 10 сум не показывается: статья −2 309 995 → прочее −5
  const r2 = must(finMonth(makeCtx(withFin({ hist: { [M]: { ...H, bridge: [{ n: "Всё", a: -2309995 }] } } })), M, T)).pl.hist!.recon!;
  eq(r2.other, null, "U5: |прочее| ≤ 10 — не показывать");
  // отчёт не сходится на 40 000 (итог 1 500 000 при сумме строк 1 540 000): разница итога 3 210 000 против 3 170 000 → «не сходится на 40 000»; bridge строкой — пусто
  const r3 = must(finMonth(makeCtx(withFin({ hist: { [M]: { ...H, owner: 1500000, bridge: "x" } } })), M, T)).pl.hist!.recon!;
  eq([r3.mismatch, r3.bridge, r3.other], [40000, [], null], "U5: не сходится — mismatch; bridge строкой — без статей");
  // проценты внутри opex: в сверке расходы отчёта без процентов (2 500 000 − 1 000 000), кредит — проценты
  const r4 = must(finMonth(makeCtx(withFin({ hist: { [M]: { ...H, credit: { body: 0, interest: 1000000, inOpex: true }, owner: 2540000 } } })), M, T)).pl.hist!.recon!;
  eq([r4.rows.find((r) => r.key === "op")!.rep, r4.rows.find((r) => r.key === "credit")!.rep, r4.mismatch], [1500000, 1000000, 0], "U5: проценты внутри opex — отдельно");
  // месяц по отчёту без продаж — «по деньгам» нет, сверки нет; bridge больше 30 — обрезан; название до 80 знаков, сумма округлена
  eq(must(finMonth(makeCtx(withFin({ hist: { "2026-10": H } })), "2026-10", T)).pl.hist!.recon, null, "U5: нет «по деньгам» — сверки нет");
  eq(readHist({ ...H, bridge: Array.from({ length: 40 }, (_, i) => ({ n: "Статья " + i, a: 1000 + i })) })!.bridge.length, 30, "U5: bridge не больше 30");
  eq(readHist({ ...H, bridge: [{ n: "x".repeat(100), a: 1.6 }] })!.bridge, [{ n: "x".repeat(80), a: 2 }], "U5: название до 80 знаков, сумма округлена");
}

// ---------- K1–K5 (20.12.2026): слова-правила по сверке с отчётами, только current ----------
{
  // K1/R5 (U6, решение Fable): карго — расход (cargo, в op), как до U5. «Доставка из Китая» 400 000 и «Карго» 300 000: current op 190 000 + 700 000 = 890 000,
  // закупка 0; legacy — как было: «Китая» прежнее слово не ловит (расход), «Карго» — cargo (расход) → 890 000. По месяцу прочие «Общее» 70 000 + 700 000 = 770 000
  const k1 = makeCtx(toData([...ROWS, ent("2026-11-18", "Общее", "Доставка из Китая", 400000, { cat: "oth", source: "manual" }), ent("2026-11-19", "Общее", "Карго", 300000, { cat: "oth", source: "manual" })]));
  const o = ownerProfit(k1, M)!, f = must(finMonth(k1, M, T));
  eq([o.op, o.goods, ownerProfit(k1, M, "legacy")!.op, f.pl.month!.cur.other], [890000, 0, 890000, 770000], "K1/R5: карго и «из Китая» — расход (current), legacy без изменений");
  // «доставка товаров из Китая» — карго, а не товар (проверка карго раньше товара); «Китайская стена», «кафе Китай» — не карго (обычный расход)
  eq([finKind("доставка товаров из Китая", "", "current"), finKind("Карго Ташкент", "", "current"), finKind("Китайская стена", "", "current"), finKind("кафе Китай", "", "current"), finKind("Линзы", "", "current")],
    ["cargo", "cargo", "op", "op", "goods"], "R5: распознавание карго");
}
{
  // K2: «Инкассация выручки» 500 000 — перевод (op не меняется, переводы 400 000 + 500 000 = 900 000); «НДФЛ от сдачи имущества» 150 000 — расход:
  // op 190 000 + 150 000 = 340 000; legacy: «сдачи» — перевод, op 190 000 + 500 000 (инкассации в legacy нет) = 690 000.
  // По месяцу: прочие «Общее» 70 000 + 150 000 = 220 000 = по деньгам − расходы дня 120 000; №61: «Сдача и размен» 900 000
  const k2 = makeCtx(toData([...ROWS, ent("2026-11-18", "Общее", "Инкассация выручки", 500000, { cat: "oth", source: "manual" }), ent("2026-11-19", "Общее", "НДФЛ от сдачи имущества", 150000, { cat: "oth", source: "manual" })]));
  const o = ownerProfit(k2, M)!, f = must(finMonth(k2, M, T));
  eq([o.op, o.move, ownerProfit(k2, M, "legacy")!.op, f.pl.month!.cur.other, f.cash.kassa.move], [340000, 900000, 690000, 220000, 900000], "K2: инкассация — перевод, «сдачи имущества» — расход");
}
{
  // R1: комиссия и услуги — расход, даже со словом перевода; R4: «сдач» не ловит сдачу имущества или помещения в аренду
  const k = (n: string) => finKind(n, "", "current");
  eq([k("Инкассация выручки"), k("Комиссия за инкассацию"), k("Услуги инкассации"), k("Плата за инкассацию"), k("Комиссия за межбанк"), finKind("Комиссия за инкассацию", "", "legacy")],
    ["move", "op", "op", "op", "op", "op"], "R1: комиссия и услуги — не перевод");
  eq([k("Сдача наличных на счёт"), k("НДФЛ от сдачи имущества"), k("Сдача имущества в аренду"), k("Налог от сдачи в аренду имущества"), k("Доход от сдачи помещения"), k("Сдачи в банк")],
    ["move", "op", "op", "op", "op", "move"], "R4: «сдач» — только размен и сдача денег");
  // в «по деньгам»: «Комиссия за инкассацию» 20 000 — расход: op 190 000 + 20 000; переводы 400 000 (только «Сдача наличных на счёт»)
  const kc = makeCtx(toData([...ROWS, ent("2026-11-18", "Общее", "Комиссия за инкассацию", 20000, { cat: "oth", source: "manual" })])), oc = ownerProfit(kc, M)!;
  eq([oc.op, oc.move, must(finMonth(kc, M, T)).cash.kassa.move], [210000, 400000, 400000], "R1: комиссия за инкассацию — расход, №61 не размен");
}
{
  // K3: settings/finance.mgr.match ["Вымышл"] (мусор 5, "", "  " пропускается): «Выдано Вымышленову» 300 000 — выплата менеджеру: op 190 000, аванс менеджеру 300 000;
  // без слова — расход: op 490 000; legacy слова не читает — 490 000. По месяцу: прочие «Общее» 70 000 (со словом) и 370 000 (без)
  const row = ent("2026-11-18", "Общее", "Выдано Вымышленову", 300000, { cat: "oth", source: "manual" });
  const mg = { points: ["Премиум"], share: 10 };
  const kw = makeCtx(withFin({ mgr: { ...mg, match: ["Вымышл", 5, "", "  "] } }, [row])), k0 = makeCtx(withFin({ mgr: mg }, [row]));
  const o = ownerProfit(kw, M)!, o0 = ownerProfit(k0, M)!;
  eq([o.op, o.mgr!.adv, o0.op, o0.mgr!.adv, ownerProfit(kw, M, "legacy")!.op], [190000, 300000, 490000, 0, 490000], "K3: слова менеджера из настроек — выплата менеджеру");
  eq([must(finMonth(kw, M, T)).pl.month!.cur.other, must(finMonth(k0, M, T)).pl.month!.cur.other], [70000, 370000], "K3: по месяцу — те же слова");
  // R7: слова короче 4 знаков не берутся ни из настройки («Выд» — пропущено), ни переданные напрямую в finKind (пустое и короткое не делают любую строку менеджерской)
  const ks = makeCtx(withFin({ mgr: { ...mg, match: ["Выд", "ов"] } }, [row]));
  eq([ownerProfit(ks, M)!.op, finKind("Такси", "", "current", [""]), finKind("Такси", "", "current", ["  ", "та"]), finKind("Выдано Вымышленову", "", "current", ["ВЫМЫШЛ"])],
    [490000, "op", "op", "mgr"], "R7: короткие и пустые слова менеджера не считаются");
}
{
  // K4/R6: settings/finance.extra не берётся только в месяце, закрытом отчётом (histOf: hist[M] есть и M раньше текущего месяца).
  // «Сегодня» сверок — 25.11.2026: октябрь закрыт, ноябрь идёт. Октябрь: продажа 1 000 000 и «Аренда начислена» 1 000 000 в extra —
  // с отчётом за октябрь op 0, без отчёта — 1 000 000; ноябрь с заготовкой отчёта (месяц идёт) берёт extra: 190 000 + 1 000 000; legacy берёт всегда
  const H = { rev: 9000000, cogs: 3000000, opex: 2500000, tax: 360000, mgr: 600000, owner: 1540000 }, ex = { [M]: [{ n: "Аренда начислена", a: 1000000 }], "2026-10": [{ n: "Аренда начислена", a: 1000000 }] };
  const oct = sale("2026-10-10", "Премиум", 1000000, { cost: 400000 });
  const kh = makeCtx(withFin({ hist: { [M]: H, "2026-10": H }, extra: ex }, [oct])), kn = makeCtx(withFin({ extra: ex }, [oct]));
  eq([ownerProfit(kh, "2026-10")!.op, ownerProfit(kn, "2026-10")!.op, ownerProfit(kh, "2026-10", "legacy")!.op, ownerProfit(kh, M)!.op, ownerProfit(kn, M)!.op],
    [0, 1000000, 1000000, 1190000, 1190000], "K4/R6: extra не берётся только в закрытом отчётом месяце (current)");
  // тот же признак, что у histOf: с «сегодня» 15.12 ноябрь закрыт — extra не берётся (op 190 000)
  eq(ownerProfit(kh, M, "current", T)!.op, 190000, "R6: ноябрь закрыт при сегодня 15.12");
}
{
  // R2: вложения месяца = найдено и убрано из расходов + найдено, учтено как закупка или перевод + учредитель + не найдено (суммы по списку).
  // Витрина 1 000 001 (строка 1 000 000 — убрана), Платёж 500 000 (строка кредита 15.11 — invOther), Стол 2 000 000 учредитель, Шкаф 300 000 (строки нет)
  const ci = makeCtx(toData([...ROWS, VIT, inv({ d: "2026-11-15", n: "Платёж", a: 500000, src: "р/с" },
    { d: "2026-11-16", p: "C1", n: "Витрина", a: 1000001, src: "касса" }, { d: "2026-11-20", n: "Стол", a: 2000000, src: "учредитель" }, { d: "2026-11-24", n: "Шкаф", a: 300000, src: "касса" })]));
  const o = ownerProfit(ci, M)!;
  eq([o.inv, o.invKilled, o.invOther, o.invFounder, o.invMissing.reduce((a, m) => a + m.a, 0)], [3800001, 1000001, 500000, 2000000, 300000], "R2: четыре части вложений");
  eq(o.invKilled + o.invOther + o.invFounder + o.invMissing.reduce((a, m) => a + m.a, 0), o.inv, "R2: сумма четырёх = вложения по списку");
}
{
  // R3: выбор кандидата — сначала строка-расход, потом точка, потом общее слово названия от 4 букв, потом порядок.
  // 31.10: «Такси» и «Доплата за коробки» по 105 000 (обе «Общее», раньше по id — такси); элемент «Коробки» гасит вторую
  const tx = ent("2026-10-31", "Общее", "Такси", 105000), kb = ent("2026-10-31", "Общее", "Доплата за коробки", 105000);
  const key = (r: Row) => entKey({ id: r.id } as Entry);
  const i3 = invMatchOf(toData([...ROWS, tx, kb, inv({ d: "2026-10-31", n: "Коробки", a: 105000, src: "касса" })]));
  eq([i3.kill.has(key(kb)), i3.kill.has(key(tx))], [true, false], "R3: общее слово названия");
  // строка товара раньше по id и с той же точкой, строка расхода позже — гасится расход (товар остаётся закупкой)
  const gd = ent("2026-10-30", "Премиум", "Линзы Блок", 200000), op2 = ent("2026-10-30", "Общее", "Ремонт", 200000);
  const i4 = invMatchOf(toData([...ROWS, gd, op2, inv({ d: "2026-10-30", p: "Премиум", n: "Линзы", a: 200000, src: "касса" })]));
  eq([i4.kill.has(key(op2)), i4.found.has(key(gd))], [true, false], "R3: сначала строка-расход");
}
// ---------- демо: все блоки без ошибок, по деньгам = №59, бонусы = KPI ----------
{
  const all: Row[] = [...demoRows(), ...payDemo(), ...planDemo(), ...salesDemo(), ...anDemo()];
  const dd = toData(all), cc = makeCtx(dd), today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  for (const m of finMonths(cc, today)) {
    const f = must(finMonth(cc, m, today)), o = ownerProfit(cc, m);
    // прошлый месяц демо — по отчёту (hist): «по месяцу» нет, итог — owner отчёта, «по деньгам» — расчёт сайта (= №59)
    if (f.pl.hist) {
      eq([f.pl.month, f.pl.hist.steps[f.pl.hist.steps.length - 1].value, walk(f.pl.hist.steps)], [null, f.pl.hist.h.owner, true], "демо " + m + ": по отчёту");
      eq(f.pl.money ? f.pl.money.owner : null, o ? Math.round(o.owner) : null, "демо " + m + ": по деньгам при отчёте = №59");
    } else eq(f.pl.money ? f.pl.money.owner : null, o ? Math.round(o.owner) : null, "демо " + m + ": по деньгам = №59");
    if (f.pl.month) {
      eq(f.pl.month.cur.bonus, Math.round(Object.values(kpiMonthOf(dd, m, today).sellers).reduce((a, s) => a + s.total, 0)), "демо " + m + ": бонусы = Σ KPI продавцов");
      if (f.pay) eq(f.pay.rows.reduce((a, r) => a + r.bonus, 0), f.pl.month.cur.bonus, "демо " + m + ": №65 — Σ бонусов строк (с «Общее») = Σ KPI");
      ok(walk(f.pl.month.cur.steps) && (!f.pl.month.fc || walk(f.pl.month.fc.steps)), "демо " + m + ": лесенки по месяцу сходятся");
    }
    ok(walk(f.cash.kassa.steps), "демо " + m + ": касса сходится");
    // демо-отчёт нарочно не сходится на 150 000 (шаг «Разница отчёта»): сверка показывает ту же сумму с обратным знаком («не сходится на …»)
    if (f.pl.hist && f.pl.money) eq([!!f.pl.hist.recon, f.pl.hist.recon && f.pl.hist.recon.bridge.length > 0, f.pl.hist.recon?.mismatch], [true, true, -(f.pl.hist.steps.find((x) => x.label === "Разница отчёта")?.value || 0)], "демо " + m + ": сверка «Отчёт и деньги» со статьями");
  }
}

console.log(bad ? `FAIL ${bad} из ${n}` : `Финансы: совпало ${n} из ${n}`);
process.exit(bad ? 1 : 0);
