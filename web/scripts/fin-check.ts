// Проверка группы «Финансы» в «Аналитике» (src/features/analytics/fin.ts) на выдуманных данных с ответами, посчитанными вручную:
// P&L «по деньгам» = «Прибыль собственнику» (ownerProfit), P&L «по месяцу» (продажи, погашение, платежи, расходы дня, налог, кредит),
// движение денег (касса как в «Кассе»: остаток прошлого месяца, сдача на счёт, резерв, пересчёт; счёт по выписке), экономика чека
// (25 чеков за месяц при пороге 10 млн, чеке 1 млн и k = 0,4), выход в ноль, разрыв, зарплаты в выручке, долги покупателей на границе
// месяца, наши долги на конец месяца, окупаемость (убыток → срока нет, нет месяцев → «мало данных»), право fin (canFin), месяцы и кэш.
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
import { FIN_IDS, finMonth, finMonths, type FinMonth, type FinStep } from "../src/features/analytics/fin";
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

// ---------- месяцы, кэш, права ----------
{
  eq(finMonths(null, "2026-12-15"), ["2026-09", "2026-10", "2026-11", "2026-12"], "месяцы с сентября по текущий");
  eq(finMonths(null, "2026-08-30"), [], "до сентября — пусто");
  eq([finMonth(c, "2027-01", T), finMonth(c, "2026-08", T)], [null, null], "будущий месяц и раньше сентября — null");
  ok(finMonth(c, M, T) === finMonth(c, M, T) && finMonth(c, M, T) !== finMonth(c, M, "2026-12-16"), "кэш на (d, M, сегодня)");
  eq(FIN_IDS, [60, 61, 62, 63, 64, 65, 66, 67, 68], "ids группы");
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
