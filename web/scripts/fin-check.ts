// Проверка группы «Финансы» в «Аналитике» (src/features/analytics/fin.ts) на выдуманных данных с ответами, посчитанными вручную:
// P&L «по деньгам» = «Прибыль собственнику» (ownerProfit), P&L «по месяцу» (продажи, погашение, платежи, расходы дня, налог, кредит),
// движение денег (касса как в «Кассе»: остаток прошлого месяца, сдача на счёт, резерв, пересчёт; счёт по выписке), экономика чека
// (25 чеков за месяц при пороге 10 млн, чеке 1 млн и k = 0,4), выход в ноль, разрыв, зарплаты в выручке, долги покупателей на границе
// месяца, наши долги на конец месяца, окупаемость (убыток → срока нет, нет месяцев → «мало данных»), право fin (canFin), месяцы и кэш;
// с 19.12.2026: вложения только по списку settings/invest (слова и тег C1 — расход, режим legacy — прежний), расширенная экономика чека
// (состав, медиана, диапазоны, дни недели, продавцы по графику смен, маржа против норматива, прошлый месяц) и рекомендации №69.
// Запуск: npx tsx scripts/fin-check.ts — падает с кодом 1 при любом расхождении. Все суммы и названия выдуманные.
import "./freeze";
import { toData, type Row } from "../src/lib/source";
import { demoRows } from "../src/lib/demo";
import { demoExtra as payDemo } from "../src/features/pay/demo";
import { demoExtra as planDemo } from "../src/features/plan/demo";
import { demoExtra as salesDemo } from "../src/features/sales/demo";
import { demoExtra as anDemo } from "../src/features/analytics/demo";
import { makeCtx } from "../src/features/analytics/cost";
import { ownerProfit } from "../src/features/analytics/logic";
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
  // ownerProfit: выручка 7 500 000 (с погашением), маржа 5,2 / 7 на непокрытые 500 000 → валовая 5 571 429; расходы 100 000 + 20 000 + 70 000 (из резерва);
  // кредит по выписке 500 000; налог 4 % × безнал 6 000 000 = 240 000; собственнику 4 641 429
  eq([m.rev, m.goods, m.gp, m.op, m.tax, m.credit, m.mgr, m.owner], [7500000, 1928571, 5571429, 190000, 240000, 500000, 0, 4641429], "по деньгам: шаги вручную");
  eq(m.owner, Math.round(ownerProfit(c, M)!.owner), "по деньгам = «Прибыль собственнику» (№59)");
  ok(walk(m.steps), "по деньгам: лесенка сходится");
  const x = F.pl.month!.cur;
  // по месяцу: выручка без погашения 7 000 000, товар 1 800 000, платежи точек 9 500 000, расходы дня 120 000 (вода и такси),
  // прочие (Общее) 70 000 — ремонт из резерва (сдача на счёт — перевод, не входит), налог 4 % × 6 000 000 = 240 000, бонусов нет;
  // до кредита −4 730 000; кредит 500 000; чистая −5 230 000. Расходы по составу = «по деньгам»: 120 000 + 70 000 = 190 000
  eq([x.rev, x.goods, x.gp, x.fixed, x.day, x.common, x.other, x.tax, x.bonus, x.before, x.credit, x.mgr, x.net], [7000000, 1800000, 5200000, 9500000, 120000, 0, 70000, 240000, 0, -4730000, 500000, 0, -5230000], "по месяцу: шаги вручную");
  eq(x.day + x.other, m.op, "по месяцу: расходы Кассы те же, что «по деньгам»");
  eq([F.pl.month!.repaid, F.pl.month!.fc, F.pl.live, F.pl.month!.noBe], [500000, null, false, false], "по месяцу: погашение отдельно, прошлый месяц без прогноза");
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
  eq(F.cash.reserve, { bal: 180000, mIn: 250000, mOut: 70000 }, "резерв: пополнено, потрачено, остаток");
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
  // полный месяц один — ноябрь. Премиум до кредита −8 460 000 → убыток; Сергели 5 000 000 − 1 000 000 − налог 200 000 = 3 800 000 → 19 000 000 / 3 800 000 = 5 мес.
  eq([row("Премиум").avg, row("Премиум").months, row("Премиум").loss], [-8460000, null, true], "Премиум: прибыль ≤ 0 → срока нет");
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
  // current: расходы 190 000 + 1 000 000 + 300 000 = 1 490 000; собственнику 4 641 429 − 1 300 000 = 3 341 429; вложения 7 000 000 (справочно)
  eq([cur.op, cur.inv, Math.round(cur.owner)], [1490000, 7000000, 3341429], "current: кондиционер и тег C1 — расход, вложения по списку месяца");
  // legacy: как до 19.12 — слова и тег C1 → вложения 1 300 000, расходы 190 000, собственнику 4 641 429
  eq([old.op, old.inv, Math.round(old.owner)], [190000, 1300000, 4641429], "legacy: прежние правила (для сверки parity)");
  eq([must(finMonth(cv, M, T)).pl.money!.inv, must(finMonth(cv, M, T)).pl.money!.owner], [7000000, 3341429], "№60 по деньгам = current");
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

// ---------- демо: все блоки без ошибок, по деньгам = №59, бонусы = KPI ----------
{
  const all: Row[] = [...demoRows(), ...payDemo(), ...planDemo(), ...salesDemo(), ...anDemo()];
  const dd = toData(all), cc = makeCtx(dd), today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  for (const m of finMonths(cc, today)) {
    const f = must(finMonth(cc, m, today)), o = ownerProfit(cc, m);
    eq(f.pl.money ? f.pl.money.owner : null, o ? Math.round(o.owner) : null, "демо " + m + ": по деньгам = №59");
    if (f.pl.month) {
      eq(f.pl.month.cur.bonus, Math.round(Object.values(kpiMonthOf(dd, m, today).sellers).reduce((a, s) => a + s.total, 0)), "демо " + m + ": бонусы = Σ KPI продавцов");
      if (f.pay) eq(f.pay.rows.reduce((a, r) => a + r.bonus, 0), f.pl.month.cur.bonus, "демо " + m + ": №65 — Σ бонусов строк (с «Общее») = Σ KPI");
      ok(walk(f.pl.month.cur.steps) && (!f.pl.month.fc || walk(f.pl.month.fc.steps)), "демо " + m + ": лесенки по месяцу сходятся");
    }
    ok(walk(f.cash.kassa.steps), "демо " + m + ": касса сходится");
  }
}

console.log(bad ? `FAIL ${bad} из ${n}` : `Финансы: совпало ${n} из ${n}`);
process.exit(bad ? 1 : 0);
