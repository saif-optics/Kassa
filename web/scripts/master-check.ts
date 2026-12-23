// Проверка работы мастера (src/features/pay/masterLogic.ts) на выдуманных чеках: шкала «по цене без доплаты», признак нашей оправы,
// ключ чека Billz, долги, возвраты, ручные поправки, получатели, слой строки зарплаты и фиксация, P&L, прогноз, Главная, роли, настройки.
// Запуск: npm run master-check — падает с кодом 1 при любом расхождении. Имена выдуманные; демо-данные мастера сюда не подключаются.
import "./freeze";
import { limitRows, toData, type Row } from "../src/lib/source";
import type { KpiBand, PayMark } from "../src/lib/types";
import { MASTER_DEFAULT_SCALE, isOwnFrame, masterByPoint, masterCfgOf, masterItems, masterMonth, masterOn, masterRate, masterToggle, masterWhere, payAlive, readMasterCfg, strictSum, validateMasterCfg } from "../src/features/pay/masterLogic";
import { kpiCfgOf, kpiMonth, KPI_DEFAULT_SCALE } from "../src/features/pay/kpiLogic";
import { canFreeze, dueLeft, dueOf, freezePatch, needMonth, planVal, row } from "../src/features/pay/logic";
import { forecast } from "../src/features/pay/forecast";
import { homeData } from "../src/features/home/logic";
import { makeCtx } from "../src/features/analytics/cost";
import { finMonth } from "../src/features/analytics/fin";
import type { SaleRow } from "../src/features/plan/logic";

let bad = 0, n = 0;
const eq = (a: unknown, b: unknown, w: string) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, "получено:", JSON.stringify(a), "ожидалось:", JSON.stringify(b)); } };

const PTS = ["Премиум", "Яшнабад", "Сергели", "C1"], J = "2027-01", F = "2027-02", MR = "2027-03", AFTER = "2027-04-10";
let seq = 0;
type X = Record<string, unknown>;
/** строка чека Billz на C1: одна строка линз = пара */
const bz = (billz: string, date: string, sum: number, x: X = {}): Row => ({ col: "sales", id: "bz" + ++seq, data: { date, point: "C1", cat: "Очковые линзы", product: "Линзы", qty: sum < 0 ? -1 : 1, price: Math.abs(sum), sum, pay: "Наличные", pays: null, check: "001", billz, src: "billz", createdAt: seq, ...x } });
/** строка ручной продажи: без ключа Billz */
const man = (date: string, sum: number, x: X = {}): Row => ({ col: "sales", id: "mn" + ++seq, data: { date, point: "C1", cat: "Очковые линзы", product: "Линзы тест", qty: 1, price: Math.abs(sum), sum, pay: "Наличные", pays: null, createdAt: seq, ...x } });
const frame = (billz: string, date: string, sum: number, x: X = {}) => bz(billz, date, sum, { cat: "Оправы", product: "Оправа 1", ...x });
const pay = (id: string, x: X = {}): Row => ({ col: "payments", id, data: { name: "Мастер " + id, kind: "fixed", cat: "salary", amount: 3000000, day: 5, freq: "month", src: "cash", point: "C1", on: true, createdAt: 1, ...x } });
const mark = (id: string, M: string, data: PayMark): Row => ({ col: "paymarks", id: id + "_" + M, data: data as unknown as X });
const baseCfg = (): X => ({ scale: MASTER_DEFAULT_SCALE.map((b) => ({ ...b })), points: { "C1": true }, from: "2027-01-01", workers: [{ pay: "w1", point: "C1", from: null, to: null }], skip: [], force: [] });
const data = (sales: Row[], cfg: X | null = baseCfg(), extra: Row[] = [pay("w1")]) => toData([{ col: "settings", id: "sales", data: { points: PTS } }, ...(cfg ? [{ col: "settings", id: "master", data: cfg }] : []), ...sales, ...extra]);
const run = (d: ReturnType<typeof data>, M = J, today = AFTER) => masterMonth(d, M, masterCfgOf(d), today);
const w1 = (d: ReturnType<typeof data>, M = J, today = AFTER) => { const r = run(d, M, today).workers.w1; return r ? [r.sum, r.pending, r.ask] : null; };

// ---------- 1. шкала: диапазон по цене без доплаты ----------
([[999999, 50000], [1000000, 50000], [1030000, 50000], [1049999, 50000], [1050000, 100000], [6000000, 100000], [6099999, 100000], [6100000, 500000], [6400000, 500000], [20000000, 500000], [50000, 50000]] as [number, number][])
  .forEach(([p, a]) => { eq(masterRate(MASTER_DEFAULT_SCALE, p).a, a, "ставка " + p); eq(w1(data([bz("a", "2027-01-05", p)])), [a, 0, 0], "начислено за пару " + p); });
eq(masterRate(MASTER_DEFAULT_SCALE, 1030000), { a: 50000, i: 0, base: 980000, low: false }, "база — цена без ставки");
eq(masterRate(MASTER_DEFAULT_SCALE, 49999), { a: 50000, i: 0, base: 0, low: true }, "дешевле ставки: база 0, пометка");
{
  const r = run(data([bz("a", "2027-01-05", 49999)])).workers.w1;
  eq([r.sum, r.lines[0].low, r.lines[0].state], [0, true, "acc"], "дешевле ставки: мастеру 0, строка видна");
}

// ---------- 2. наша оправа в чеке ----------
const D = "2027-01-06";
const one = (x: X, sum = 300000) => w1(data([bz("a", D, 800000), bz("a", D, sum, x)]))![0];
eq(one({ cat: "Оправы", product: "Оправа 1" }), 0, "чек с оправой — нет");
eq(one({ cat: "Детские оправы", product: "Детская оправа" }), 0, "детская оправа — нет");
eq(one({ cat: "Оправа", product: "Frame X" }), 0, "категория Billz «Оправа» — нет");
eq(one({ cat: "Оправы", product: "Оправа 1" }, 0), 0, "оправа в подарок (сумма 0) — всё равно наша");
eq(one({ cat: "Солнцезащитные очки", product: "С/З 1" }), 0, "солнцезащитные — нет");
eq(one({ cat: "", product: "Оправа 5" }), 0, "строка без категории: по названию");
["Оправа Rastvor 350ml", "Salfetka", "Shnurok", "Remont", "Uslugi mastera", "Kapli", "Futlyar", "Linza 1.56", "Линза 1.61", "Жидкость 120 мл", "Набор 350ml", "Чехол", "Оправа Раствор 60 мл", "Оправа Avizor 120ml", "Оправа капли", "Оправа футляр", "Оправа салфетка", "Оправа шнурок", "Ремонт оправы", "Услуга: установка"].forEach((p) => eq(one({ cat: "Оправы", product: p }), 50000, "не оправа: " + p));
eq(one({ cat: "Ремонт и услуги", product: "Замена винта оправы" }), 50000, "слово «оправа» в услуге чек с оправой не делает");
eq(w1(data([bz("a", D, 800000, { product: "Линзы в оправу клиента" })]))![0], 50000, "слово «оправа» в названии линз");
eq(one({ cat: "Аксессуары", product: "Футляр" }), 50000, "линзы и футляр — работа мастера");
["Hamlet 12", "Оправа ML 2031", "ML 2031", "Оправа 2031 ML", "Fremont 12", "Kaplan 5", "Оправа 5501"].forEach((p) => eq(isOwnFrame({ cat: "Оправы", product: p } as SaleRow), true, "оправа: " + p));
eq(w1(data([bz("a", D, 300000, { cat: "Контактные линзы", product: "к/л Тест" })]))![0], 0, "контактные линзы — нет");
eq(w1(data([bz("a", D, 0)]))![0], 0, "линзы в подарок (сумма 0) — нет");

// ---------- 3. пары, чеки, точки, даты ----------
eq(w1(data([bz("a", D, 800000), bz("a", D, 1500000)])), [150000, 0, 0], "две строки линз в чеке — две пары");
eq(w1(data([man(D, 2000000, { check: "5", qty: 2 })])), [100000, 0, 0], "qty 2: цена пары 1 000 000, ставка × 2");
eq(w1(data([bz("a", D, 800000), frame("b", D, 500000)])), [50000, 0, 0], "одинаковый номер чека, разный заказ Billz — разные чеки");
eq(w1(data([bz("a", D, 800000), frame("a", D, 500000)])), [0, 0, 0], "тот же заказ Billz — один чек");
eq(w1(data([man(D, 800000), man(D, 500000, { cat: "Оправы", product: "Оправа 2" })])), [50000, 0, 0], "ручные без номера — отдельные чеки");
eq(w1(data([man(D, 800000, { check: "7" }), man(D, 500000, { check: "7", cat: "Оправы", product: "Оправа 2" })])), [0, 0, 0], "ручные с одним номером — один чек");
eq(w1(data([bz("a", "2026-12-31", 800000), bz("b", "2027-01-01", 800000)])), [50000, 0, 0], "до даты начала — нет");
eq(run(data([bz("a", "2026-12-31", 800000)]), "2026-12").workers, {}, "декабрь 2026 — пусто");
eq(w1(data([bz("a", D, 800000, { point: "Сергели" })])), [0, 0, 0], "другая точка — нет");
eq([w1(data([bz("a", D, 800000)], { ...baseCfg(), points: { "C1": false } })), masterOn(readMasterCfg({}))], [null, false], "точка выключена; пустая настройка — выключено");
eq(run(data([bz("a", D, 800000)]), J, "2026-12-23").workers, {}, "будущий месяц — пусто");

// ---------- 4. долги ----------
{
  const d = data([bz("a", D, 400000, { debt: 700000, price: 1100000 })]);
  eq([w1(d), w1(d, F)], [[0, 100000, 0], [0, 100000, 0]], "долг Billz: не начислено, ждёт по полной цене и в следующем месяце");
  const fd = data([bz("a", D, 400000, { debt: 700000, price: 1100000 })], { ...baseCfg(), force: ["a"] });
  eq([w1(fd), w1(fd, F)], [[100000, 0, 0], [0, 0, 0]], "долг Billz включён вручную: месяц продажи, один раз");
  eq(w1(data([bz("a", D, 800000), bz("a", D, 100000, { cat: "Аксессуары", product: "Футляр", debt: 50000 })])), [0, 50000, 0], "долг на другой строке чека — весь чек ждёт");
  eq(w1(data([bz("a", D, 0, { debt: 800000, price: 800000 })])), [0, 50000, 0], "весь чек в долг (оплачено 0) — ждёт, не подарок");
}
{
  const note = "Чек 1 200 000, задаток 500 000; долг 700 000 не записан";
  const open = [man(D, 500000, { check: "9", note })], rep = man("2027-02-10", 700000, { cat: "Погашения долгов", product: "Погашение долга Линзы (продажа 06.01)", note: "Долг 700 000 от 06.01, оплачено 700 000 — долг закрыт" });
  eq([w1(data(open)), w1(data(open), F)], [[0, 100000, 0], [0, 100000, 0]], "ручной долг не закрыт — ждёт");
  const c = data([...open, rep]);
  eq([w1(c), w1(c, F), w1(c, MR)], [[0, 0, 0], [100000, 0, 0], [0, 0, 0]], "ручной долг закрыт в феврале — начислен в феврале, один раз; в январе клиент больше не должен");
  const stJ = (x: ReturnType<typeof data>, today: string) => run(x, J, today).workers.w1.lines.map((l) => [l.state, l.accDate]);
  eq([stJ(c, AFTER), w1(c, J, "2027-02-09"), stJ(c, "2027-02-09")], [[["later", "2027-02-10"]], [0, 100000, 0], [["wait", "2027-02-10"]]], "январь: чек остаётся справкой «начислено 10.02»; до дня погашения клиент ещё должен");
  const jz = data([...open, rep], baseCfg(), [pay("w1"), mark("w1", J, { master: { sum: 0, pending: 100000, items: {} } })]); eq(row(jz, jz.items.w1, J, AFTER)!.master?.pending, 0, "январь зафиксирован с долгом: после погашения плашки «клиент должен» нет");
  eq(w1(data([man(D, 100000, { product: "Задаток за линзы", check: "3" })])), [0, 50000, 0], "задаток — ждёт");
  // цена долга — та же, что в KPI продавцов: сравниваем с kpiMonth на одних строках
  const mix = [man(D, 300000, { check: "20", cat: "Аксессуары", product: "Набор", note }), man(D, 200000, { check: "20", note }), man(D, 0, { check: "21", price: 300000, note: "Чек 400 000; долг 400 000 не записан" }), man(D, 0, { check: "21", price: 100000, note: "Чек 400 000; долг 400 000 не записан" }),
    man(D, 0, { check: "22", price: 0, note: "Чек 500 000; долг 500 000 не записан" }), man(D, 0, { check: "22", price: 0, note: "Чек 500 000; долг 500 000 не записан" })];
  const kd = data(mix, baseCfg(), [pay("w1"), { col: "settings", id: "kpi", data: { points: { "C1": "shared" }, sellers: [{ sid: "s1", email: "a@example.com", point: "C1", from: "2027-01-01" }] } }]);
  const ku = kpiMonth(kd, J, kpiCfgOf(kd), AFTER).points.C1.pending.items.map((x) => x.unit).sort((a, b) => a - b), mu = masterItems(kd, masterCfgOf(kd)).map((x) => x.unit).sort((a, b) => a - b);
  eq([mu.length, mu], [5, ku], "цена строк с долгом = цене в KPI");
}

// ---------- 5. возвраты ----------
eq(w1(data([bz("a", D, 800000), bz("r", "2027-01-20", -800000)])), [0, 0, 0], "возврат снимает начисление");
{
  const d = data([bz("a", D, 1500000), bz("r", "2027-02-03", -1500000)]);
  eq([w1(d), w1(d, F)], [[100000, 0, 0], [-100000, 0, 0]], "возврат в следующем месяце — минус в месяце возврата");
  eq(row(d, d.items.w1, F, AFTER)!.am.a, 2900000, "строка зарплаты: минус к окладу");
}
eq(w1(data([bz("a", D, 800000), bz("r", "2027-01-20", -700000)])), [50000, 0, 1], "возврат с другой ценой — «уточнить», без минуса");
eq(w1(data([bz("a", D, 800000), bz("r", "2027-01-20", -800000), bz("r2", "2027-01-21", -800000)])), [0, 0, 1], "второй возврат той же цены — уже сторнировано");
eq([w1(data([bz("a", "2027-01-01", 800000), bz("r", "2027-03-02", -800000)]), MR), w1(data([bz("a", "2027-01-01", 800000), bz("r", "2027-03-03", -800000)]), MR)], [[-50000, 0, 0], [0, 0, 1]], "60 дней — ещё находим, 61 — «уточнить»");
eq(w1(data([bz("a", "2026-12-28", 800000), bz("r", "2027-01-20", -800000)])), [0, 0, 1], "продажа до даты начала — «уточнить»");
eq(w1(data([bz("a", D, 800000), frame("a", D, 500000), bz("r", "2027-01-20", -800000)])), [0, 0, 1], "продажа была с нашей оправой — начисления не было");
eq(w1(data([bz("a", D, 800000), bz("r", "2027-01-20", -800000), frame("r", "2027-01-20", -500000)])), [50000, 0, 0], "вернули линзы вместе с нашей оправой — работы мастера не касается");
eq(w1(data([bz("r", "2027-01-20", -800000)], { ...baseCfg(), force: ["r"] })), [-50000, 0, 0], "«уточнить» включён вручную — минус");
eq(w1(data([bz("r", "2027-01-05", -800000), bz("a", D, 800000)])), [50000, 0, 1], "возврат раньше продажи с ней не связывается");
{
  const two = { ...baseCfg(), workers: [{ pay: "w1", point: "C1", from: null, to: "2027-01-15" }, { pay: "w2", point: "C1", from: "2027-01-16", to: null }] };
  const r = run(data([bz("a", D, 800000), bz("b", "2027-01-20", 1500000), bz("r", "2027-01-25", -800000)], two, [pay("w1"), pay("w2")]));
  eq([r.workers.w1.sum, r.workers.w2.sum], [0, 100000], "получатель — по дате продажи; возврат снимается с того, кому начисляли");
}

// ---------- 6. ручные поправки ----------
const st = (d: ReturnType<typeof data>, k: string, M = J, today = AFTER) => run(d, M, today).workers.w1?.lines.filter((x) => x.key === k).map((x) => x.state) || [];
const L = (d: ReturnType<typeof data>, k: string, M = J, today = AFTER) => run(d, M, today).workers.w1.lines.filter((x) => x.key === k);
const asCfg = (c: unknown) => c as X;
{
  const S = [bz("a", D, 800000), bz("b", D, 1500000)], d = data(S), cfg = masterCfgOf(d)!;
  const off = masterToggle(d, cfg, L(d, "a"), false, AFTER), doff = data(S, asCfg(off));
  eq([off.skip, off.force, w1(doff), st(doff, "a")], [["a"], [], [100000, 0, 0], ["off"]], "«не считать»: чек исключён, остаётся в списке");
  const on = masterToggle(doff, off, L(doff, "a"), true, AFTER);
  eq([on.skip, on.force], [[], []], "«считать» обратно — поправок нет");
  const Q = [bz("q", D, 400000, { debt: 100000, price: 500000 })], dq = data(Q), f = masterToggle(dq, cfg, L(dq, "q"), true, "2027-01-20"), df = data(Q, asCfg(f));
  eq([f.force, w1(df)], [[{ k: "q", at: "2027-01-20" }], [50000, 0, 0]], "ожидающий чек включён: дата включения записана");
  const back = masterToggle(df, f, L(df, "q"), false, "2027-01-21");
  eq([back.skip, back.force], [[], []], "выключили обратно — снова ожидает");
  eq(w1(data([...S, bz("r", "2027-01-20", -800000)], { ...baseCfg(), skip: ["a"] })), [100000, 0, 1], "исключённый чек возвратом не сторнируется");
  // включён вручную, потом долг закрыли: выключение возвращает к автоматике, а не исключает чек
  const note = "Чек 800 000; долг 300 000 не записан", R = [man(D, 500000, { check: "9", note }), man("2027-02-10", 300000, { cat: "Погашения долгов", product: "Погашение долга Линзы (продажа 06.01)", note: "Долг 300 000 от 06.01 — долг закрыт" })], K = D + "|C1|9";
  const df2 = data(R, { ...baseCfg(), force: [{ k: K, at: "2027-01-20" }] }), un = masterToggle(df2, masterCfgOf(df2)!, L(df2, K), false, "2027-02-20");
  eq([w1(df2), w1(df2, F), un.skip, un.force, w1(data(R, asCfg(un)), F)], [[50000, 0, 0], [0, 0, 0], [], [], [50000, 0, 0]], "был в force — «выключить» только убирает оттуда, дальше начисляет погашение");
  const both = readMasterCfg({ ...baseCfg(), skip: ["a"], force: ["a", { k: "a", at: "2027-02-01" }, { k: "b", at: "не дата" }, "b", "c", { at: "2027-02-01" }, 5] })!;
  eq([both.skip, both.force], [["a"], [{ k: "b", at: null }, { k: "c", at: null }]], "ключ и в skip, и в force — остаётся skip; прежние строки без даты, повторы и мусор убраны");
  eq(w1(data(S, { ...baseCfg(), skip: ["a"], force: ["a"] })), [100000, 0, 0], "ключ в обоих списках — не считается");
  // долг закрыт в другом месяце и исключён: виден выключенным и в месяце продажи, и в месяце закрытия
  const ds = data(R, { ...baseCfg(), skip: [K] });
  eq([st(ds, K), st(ds, K, F), st(ds, K, MR), w1(ds, F)], [["off"], ["off"], [], [0, 0, 0]], "исключённый долг: выключен и в месяце закрытия");
  eq(w1(data(R, asCfg(masterToggle(ds, masterCfgOf(ds)!, L(ds, K, F), true, "2027-02-20"))), F), [50000, 0, 0], "включили обратно в месяце закрытия — начислен");
}

// ---------- 6а. включён вручную: месяц начисления, фиксация, двойная оплата ----------
{
  const S = [bz("q", D, 400000, { debt: 100000, price: 500000 }), bz("a", D, 800000)], d0 = data(S);
  const jan = freezePatch(row(d0, d0.items.w1, J, "2027-02-03")!, 1)!, fz = [pay("w1"), mark("w1", J, jan)], d = data(S, baseCfg(), fz), cfg = masterCfgOf(d)!;
  eq(jan.master?.items, { a: 50000 }, "фиксация хранит чеки и ставки (ожидающий не входит)");
  const f = masterToggle(d, cfg, L(d, "q"), true, "2027-02-05"), df = data(S, asCfg(f), fz);
  eq([masterWhere(df, f, "q"), w1(df, J), w1(df, F), w1(df, MR)], [{ M: F, sum: 50000, frozen: false }, [50000, 0, 0], [50000, 0, 0], [0, 0, 0]], "январь зафиксирован, чек включён 05.02 — начислен в феврале, один раз");
  eq([row(df, df.items.w1, J, AFTER)!.am.a, row(df, df.items.w1, F, AFTER)!.am.a, masterByPoint(df, J, AFTER), masterByPoint(df, F, AFTER)], [3050000, 3050000, { "C1": 50000 }, { "C1": 50000 }], "зарплата и P&L: январь прежний, февраль + 50 000");
  eq([st(df, "q", J), st(df, "q", F)], [["later"], ["acc"]], "в январе — справочно, в феврале — начислен");
  eq(w1(data(S, { ...baseCfg(), force: [{ k: "q", at: "2027-02-05" }] }), F), [50000, 0, 0], "январь не зафиксирован, но включён в феврале — тоже февраль");
  eq([w1(data(S, { ...baseCfg(), force: ["q"] })), w1(data(S, { ...baseCfg(), force: [{ k: "q", at: "2026-12-30" }] }))], [[100000, 0, 0], [100000, 0, 0]], "без даты или раньше продажи — месяц продажи");
  // февраль с этим чеком зафиксирован; выключили и включили в марте — остаётся в феврале
  const feb = freezePatch(row(df, df.items.w1, F, "2027-03-02")!, 2)!, fz2 = [pay("w1"), mark("w1", J, jan), mark("w1", F, feb)], off = masterToggle(df, f, L(df, "q", F), false, "2027-03-05"), doff = data(S, asCfg(off), fz2);
  const on = masterToggle(doff, off, L(doff, "q", F), true, "2027-03-05"), don = data(S, asCfg(on), fz2);
  eq([feb.master?.items, w1(doff, F), w1(don, J), w1(don, F), w1(don, MR), masterWhere(don, on, "q").frozen], [{ q: 50000 }, [0, 50000, 0], [50000, 0, 0], [50000, 0, 0], [0, 0, 0], false], "оплаченный в зафиксированном феврале чек в марте второй раз не начисляется");
  // чек исключили до фиксации, а после неё передумали — платим в месяц включения
  const ds = data(S, { ...baseCfg(), skip: ["a"] }), jan0 = freezePatch(row(ds, ds.items.w1, J, "2027-02-03")!, 1)!, dz = data(S, { ...baseCfg(), skip: ["a"] }, [pay("w1"), mark("w1", J, jan0)]), re = masterToggle(dz, masterCfgOf(dz)!, L(dz, "a"), true, "2027-02-05"), dr = data(S, asCfg(re), [pay("w1"), mark("w1", J, jan0)]);
  eq([re.skip, re.force, w1(dr, F), row(dr, dr.items.w1, J, AFTER)!.am.a], [[], [{ k: "a", at: "2027-02-05" }], [50000, 50000, 0], 3000000], "исключённый вернули после фиксации — начислен в месяц включения");
  // включили в том же зафиксированном месяце: начисление в нём, сообщение подскажет «Взять»
  const same = masterToggle(d, cfg, L(d, "q", J, "2027-01-25"), true, "2027-01-25"); eq(masterWhere(data(S, asCfg(same), fz), same, "q"), { M: J, sum: 50000, frozen: true }, "включён в зафиксированном идущем месяце — месяц тот же, пометка");
}

// ---------- 6б. чеки с нашей оправой видны и включаются ----------
{
  const S = [bz("a", D, 800000), frame("a", D, 500000), bz("b", D, 1500000)], d = data(S), cfg = masterCfgOf(d)!;
  eq([w1(d), st(d, "a"), st(d, "a", F), run(d).workers.w1.pairs], [[100000, 0, 0], ["frame"], [], 1], "с нашей оправой: в списке месяца продажи, без денег");
  const on = masterToggle(d, cfg, L(d, "a"), true, "2027-01-20"), don = data(S, asCfg(on));
  eq([w1(don), st(don, "a")], [[150000, 0, 0], ["acc"]], "оправу распознали неверно — включили");
  const off = masterToggle(don, on, L(don, "a"), false, "2027-01-21"); eq([off.skip, off.force], [[], []], "выключили — снова в списке «с нашей оправой»");
  eq(run(data(S.slice(0, 2), baseCfg(), [])).nobody, null, "только чеки с нашей оправой — карточки «без получателя» нет");
}

// ---------- 6в. возвраты: неоднозначные, зафиксированные, при открытом долге ----------
eq(w1(data([bz("a", D, 800000), bz("b", "2027-01-08", 800000), frame("b", "2027-01-08", 500000), bz("r", "2027-01-20", -800000)])), [50000, 0, 1], "есть и начисленный чек, и такая же продажа с нашей оправой — «проверить»");
eq(w1(data([bz("a", D, 800000), bz("b", "2027-01-08", 800000), bz("r", "2027-01-20", -800000)])), [100000, 0, 1], "два подходящих начисления — «проверить»");
eq(w1(data([bz("a", D, 800000), bz("b", "2027-01-25", 800000), bz("r", "2027-01-20", -800000)])), [50000, 0, 0], "вторая продажа позже возврата — не мешает");
eq(w1(data([bz("a", "2027-02-20", 800000), bz("b", "2027-01-08", 800000), frame("b", "2027-01-08", 500000), bz("r", "2027-03-15", -800000)]), MR), [-50000, 0, 0], "такая же продажа с оправой старше 60 дней — не мешает");
eq(w1(data([bz("a", D, 800000), bz("o", "2026-12-20", 800000), bz("r", "2027-01-20", -800000)])), [50000, 0, 1], "такая же продажа до даты начала — «проверить»");
eq(w1(data([bz("a", D, 800000), bz("a", D, 800000), bz("r", "2027-01-20", -800000)])), [50000, 0, 0], "две одинаковые пары в одном чеке — чек один, снимаем одну");
eq(w1(data([bz("a", D, 800000), bz("b", "2027-01-08", 800000), bz("r", "2027-01-20", -800000)], { ...baseCfg(), force: [{ k: "r", at: "2027-01-22" }] })), [50000, 0, 0], "неоднозначный возврат включён — снято одно начисление");
{
  const S = [bz("a", D, 1500000)], R = [...S, bz("r", "2027-02-03", -1500000)], d = data(S), jan = freezePatch(row(d, d.items.w1, J, AFTER)!, 1)!, low = { ...baseCfg(), scale: [{ to: null, a: 10000 }] };
  eq([w1(data(R, low, [pay("w1"), mark("w1", J, jan)]), F), w1(data(R, low), F)], [[-100000, 0, 0], [-10000, 0, 0]], "месяц зафиксирован по 100 000 — возврат снимает 100 000, а не ставку новой шкалы");
  const noItems = { master: { sum: 100000, pending: 0, by: { "C1": 100000 } } }, noKey = { master: { sum: 0, pending: 0, items: {} } };
  eq([w1(data(R, baseCfg(), [pay("w1"), mark("w1", J, noItems)]), F), w1(data(R, baseCfg(), [pay("w1"), mark("w1", J, noKey)]), F)], [[0, 0, 1], [0, 0, 1]], "в фиксации нет ставки чека — «проверить»");
  const mix = [bz("a", D, 800000), bz("a", D, 1500000)], dm = data(mix), pm = freezePatch(row(dm, dm.items.w1, J, AFTER)!, 1)!;
  eq([pm.master?.items, w1(data([...mix, bz("r", "2027-02-03", -800000)], low, [pay("w1"), mark("w1", J, pm)]), F)], [{ "a@800000": 50000, "a@1500000": 100000 }, [-50000, 0, 0]], "разные пары в одном чеке — ставка по цене пары");
}
{
  const note = "Чек 800 000; долг 300 000 не записан", K = D + "|C1|9", sale = man(D, 500000, { check: "9", note }), rep = man("2027-02-10", 300000, { cat: "Погашения долгов", product: "Погашение долга Линзы (продажа 06.01)", note: "Долг 300 000 от 06.01 — долг закрыт" });
  for (const [sum, w] of [[-800000, "на полную цену"], [-500000, "на оплаченное"]] as [number, string][]) {
    const open = data([sale, bz("r", "2027-01-20", sum)]), shut = data([sale, bz("r", "2027-01-20", sum), rep]);
    eq([w1(open), st(open, K), w1(shut), w1(shut, F), st(shut, K, F), w1(shut, MR)], [[0, 0, 2], ["ask"], [0, 0, 2], [0, 0, 1], ["ask"], [0, 0, 0]], `линзы вернули до погашения (${w}): после погашения само не начисляется, «проверить возврат»`);
  }
  eq(w1(data([sale, rep, bz("r", "2027-02-15", -800000)]), F), [0, 0, 0], "вернули после погашения — обычный возврат: начислено и снято");
  eq(w1(data([sale, bz("r", "2027-01-20", -800000), rep], { ...baseCfg(), force: [{ k: K, at: "2027-02-12" }] }), F), [50000, 0, 0], "владелец проверил и включил — начислено");
}
{
  // 30 000 продаж, 30 % возвратов: и с десятком цен, и с одной
  for (const kinds of [10, 1]) {
    const S: Row[] = []; for (let i = 0; i < 30000; i++) { const back = i % 10 < 3, day = new Date(Date.UTC(2027, 0, 1 + (i % 90))).toISOString().slice(0, 10); S.push(bz("n" + i, day, (back ? -1 : 1) * (200000 + ((i * 7) % kinds) * 50000))); }
    const d = data(S), c = masterCfgOf(d), t0 = performance.now(), k = masterItems(d, c).length, ms = performance.now() - t0;
    eq([k, ms < 1500], [30000, true], `30 000 продаж, цен ${kinds}: быстрее 1,5 с (${Math.round(ms)} мс)`);
  }
}

// ---------- 6г. «Взять»: после записи живая сумма равна записанной ----------
{
  const low = { ...baseCfg(), scale: [{ to: null, a: 10000 }] }, T = "2027-04-10", A = bz("a", D, 1500000), z = (sum: number, items: Record<string, number>): PayMark => ({ master: { sum, pending: 0, items } });
  type Case = [string, Row[], X, Record<string, PayMark>, string, number];
  // месяц → что записано до «Взять»; последнее число — живая сумма месяца, посчитанная руками
  const cases: Case[] = [
    ["продажа и возврат в январе, январь записан по 100 000, шкалу сменили на 10 000", [A, bz("r", "2027-01-20", -1500000)], low, { [J]: z(0, { a: 100000, r: -100000 }) }, J, 0],
    ["записано 20.01; продажа 22.01 и возврат 27.01 учтены сразу", [A, bz("b", "2027-01-22", 800000), bz("r", "2027-01-27", -800000)], baseCfg(), { [J]: z(100000, { a: 100000 }) }, J, 100000],
    ["записано 20.01; продажа 22.01 без возврата", [A, bz("b", "2027-01-22", 800000)], baseCfg(), { [J]: z(100000, { a: 100000 }) }, J, 150000],
    ["возврат в другом месяце снимает записанные 100 000, а не 10 000", [A, bz("r", "2027-02-03", -1500000)], low, { [J]: z(100000, { a: 100000 }), [F]: z(0, {}) }, F, -100000],
    ["возврат 20.01 включён вручную в феврале — месяц другой, снимаются записанные 100 000", [A, bz("r", "2027-01-20", -1500000)], { ...low, force: [{ k: "r", at: "2027-02-05" }] }, { [J]: z(100000, { a: 100000 }), [F]: z(0, {}) }, F, -100000],
    ["возврат 20.01 включён вручную в январе — месяц один, ставка живая", [A, bz("r", "2027-01-20", -1500000)], { ...low, force: [{ k: "r", at: "2027-01-25" }] }, { [J]: z(100000, { a: 100000 }) }, J, 0],
    ["возврат уже записан в январе, а включён ещё раз в феврале — остаётся в январе, ставка живая", [A, bz("r", "2027-01-20", -1500000)], { ...low, force: [{ k: "r", at: "2027-02-05" }] }, { [J]: z(0, { a: 100000, r: -100000 }) }, J, 0],
  ];
  for (const [w, S, cfg, marks, M, want] of cases) {
    const at = (m: Record<string, PayMark>) => { const d = data(S, cfg, [pay("w1"), ...Object.entries(m).map(([k, v]) => mark("w1", k, v))]); return row(d, d.items.w1, M, T)!; };
    const before = at(marks), after = at({ ...marks, [M]: freezePatch(before, 1, "master")! });
    eq([before.master?.live?.sum, after.master?.sum, after.master?.live?.sum], [want, want, want], "«Взять»: " + w);
  }
}

// ---------- 7. получатель ----------
{
  const no = run(data([bz("a", D, 800000)], baseCfg(), [])), off = run(data([bz("a", D, 800000)], baseCfg(), [pay("w1", { on: false })])), gap = run(data([bz("a", D, 800000)], { ...baseCfg(), workers: [{ pay: "w1", point: "C1", from: "2027-01-10", to: null }] }));
  eq([no.nobody?.sum, Object.keys(no.workers)], [50000, []], "строка зарплаты удалена — «без получателя»");
  eq(off.nobody?.sum, 50000, "строка зарплаты выключена — «без получателя»");
  eq([gap.nobody?.sum, gap.workers.w1.sum], [50000, 0], "на дату продажи мастера нет — «без получателя»");
  const v: X[] = [{}, { on: false }, { cat: "rent" }, { from: "2027-02" }, { to: "2026-12" }, { freq: "year", mon: 1 }, { freq: "year", mon: 2 }, { kind: "plan", date: "2027-01-09" }, { kind: "plan", date: "2027-02-09" }, { kind: "debt" }, { kind: "debt", amount: 0 }];
  v.forEach((x, i) => { const it = toData([pay("w1", x)]).items.w1; eq(payAlive(it, J), it.cat === "salary" && !!dueOf(it, J), "строка действует в месяце — как dueOf, случай " + i); });
}

// ---------- 8. слой строки зарплаты, фиксация ----------
{
  const S = [bz("a", D, 800000), bz("b", D, 1500000)], d = data(S), r = row(d, d.items.w1, J, AFTER)!;
  eq([r.am.a, r.am.noKpi, planVal(r), r.master?.sum, r.kpi ?? null], [3150000, 3000000, 3000000, 150000, null], "оклад + работа мастера, KPI нет");
  eq(row(d, d.items.w1, "2026-12", AFTER)!.master ?? null, null, "декабрь — слоя нет");
  eq(row(d, d.items.w1, "2027-05", AFTER)!.master ?? null, null, "будущий месяц — слоя нет");
  const none = data(S, null); eq([row(none, none.items.w1, J, AFTER)!.am, row(none, none.items.w1, J, AFTER)!.master ?? null], [{ a: 3000000 }, null], "настройки нет — строка как раньше");
  const own = data(S, baseCfg(), [pay("w1"), mark("w1", J, { plan: 5000000 })]); eq(row(own, own.items.w1, J, AFTER)!.am.a, 5150000, "своя сумма месяца + работа мастера");
  const adj = data(S, baseCfg(), [pay("w1"), mark("w1", J, { adj: [{ n: "За работу мастера", a: 150000 }] })]), ra = row(adj, adj.items.w1, J, AFTER)!;
  eq([ra.am.a, ra.master?.dup], [3300000, true], "надбавка про мастера — пометка о двойном счёте");
  const p = freezePatch(r, 1)!; eq(p, { master: { sum: 150000, pending: 0, by: { "C1": 150000 }, items: { a: 50000, b: 100000 }, at: 1 } }, "фиксация: только работа мастера");
  const fz = data(S, { ...baseCfg(), scale: [{ to: null, a: 10000 }] }, [pay("w1"), mark("w1", J, p)]), rf = row(fz, fz.items.w1, J, AFTER)!;
  eq([rf.am.a, rf.master?.frozen, rf.master?.live?.sum, canFreeze(rf), freezePatch(rf, 2), masterByPoint(fz, J, AFTER)], [3150000, true, 20000, false, null, { "C1": 150000 }], "зафиксированное важнее новой шкалы, и в P&L тоже");
  eq(freezePatch(rf, 2, "master")?.master?.sum, 20000, "«Взять» — переписать живым расчётом");
  const gone = data(S, { ...baseCfg(), points: {} }, [pay("w1"), mark("w1", J, p)]); eq(row(gone, gone.items.w1, J, AFTER)!.am.a, 3150000, "функцию выключили — фиксация остаётся");
  // оба слоя у одного человека
  const kpi: Row = { col: "settings", id: "kpi", data: { scale: KPI_DEFAULT_SCALE as unknown as KpiBand[], planBonus: 0, points: { "C1": "shared" }, sellers: [{ sid: "s1", email: "a@example.com", pay: "w1", point: "C1", from: "2027-01-01" }] } };
  const b = data(S, baseCfg(), [pay("w1"), kpi]), rb = row(b, b.items.w1, J, AFTER)!;
  eq([rb.am.a, rb.am.noKpi, rb.kpi?.lens, rb.master?.sum], [3000000 + 160000 + 150000, 3000000, 160000, 150000], "KPI и работа мастера складываются один раз");
  const only = data(S, null, [pay("w1"), kpi]); eq(rb.kpi, row(only, only.items.w1, J, AFTER)!.kpi, "KPI с настройкой мастера и без неё — одинаковый");
  const pb = freezePatch(rb, 5)!; eq([pb.kpi?.lens, pb.master?.sum], [160000, 150000], "фиксация: одна запись, оба поля");
  const bf = data(S, { ...baseCfg(), scale: [{ to: null, a: 10000 }] }, [pay("w1"), kpi, mark("w1", J, pb)]), rbf = row(bf, bf.items.w1, J, AFTER)!;
  eq([Object.keys(freezePatch(rbf, 6, "master")!), Object.keys(freezePatch(rbf, 6, "kpi")!)], [["master"], ["kpi"]], "«Обновить» в блоке меняет только свой слой");
  const half = data(S, baseCfg(), [pay("w1"), kpi, mark("w1", J, { kpi: { lens: 1000, planBonus: 0, pending: 0 } })]), rh = row(half, half.items.w1, J, AFTER)!;
  eq([canFreeze(rh), freezePatch(rh, 6)?.kpi ?? null, freezePatch(rh, 6)?.master?.sum], [true, null, 150000], "KPI уже зафиксирован — дофиксируем только работу мастера");
}

// ---------- 8а. «Оплачено» — только при нулевом остатке; «клиент должен» — один источник ----------
{
  const S = [bz("a", D, 800000)], at = (amount: number, x: X = {}, cfg: X | null = baseCfg()) => { const d = data(S, cfg, [pay("w1", { amount: 5000000, ...x }), mark("w1", J, { amount })]), r = row(d, d.items.w1, J, AFTER)!; return [r.st, r.left]; };
  eq([at(5000000), at(5050000), at(5049999)], [["part", 50000], ["ok", 0], ["part", 1]], "выдан только оклад: 50 000 мастеру не прячутся под «Оплачено»");
  eq([at(4950000, {}, null), at(4950000, { id: "w1" }, { ...baseCfg(), points: { "C1": false } })], [["ok", 50000], ["ok", 50000]], "без работы мастера — допуск 2 % как был");
  const Q = [...S, bz("q", D, 400000, { debt: 100000, price: 500000 }), bz("q2", D, 400000, { debt: 100000, price: 500000 })], d = data(Q, baseCfg(), [pay("w1"), mark("w1", J, { master: { sum: 50000, pending: 50000, items: { a: 50000 } } })]), r = row(d, d.items.w1, J, AFTER)!;
  eq([r.master?.pending, run(d).workers.w1.pending, r.master?.frozen], [100000, 100000, true], "зафиксированный месяц: плашка и список «клиент должен» — одна сумма");
}

// ---------- 9. идущий месяц: не просрочка, не дважды ----------
{
  const T = "2027-01-20", S = [bz("a", D, 5000000)], paidE: Row = { col: "entries", id: "e1", data: { date: "2027-01-05", name: "Зарплата мастер тест", type: "exp", cat: "op", amount: 1000000, branch: "C1", source: "day", createdAt: 1 } };
  const it = pay("w1", { amount: 1000000, match: "мастер тест", from: "2027-01" }), d = data(S, baseCfg(), [it, paidE]), r = row(d, d.items.w1, J, T)!;
  eq([r.am.a, r.left, r.st, dueLeft(r)], [1100000, 100000, "part", 0], "оклад выдан, копится работа мастера: частично, к оплате сегодня 0");
  const late = (x: ReturnType<typeof data>, t = T) => homeData(x, t).alerts.filter((a) => a.icon === "pay").map((a) => a.sub);
  eq(late(d), [], "Главная: просрочки нет");
  const un = data(S, baseCfg(), [it]), ru = row(un, un.items.w1, J, T)!;
  eq([ru.st, dueLeft(ru), late(un).length, late(un)[0]?.includes("1,0 млн")], ["late", 1000000, 1, true], "оклад не выдан: просрочен только оклад");
  const zero = data(S, baseCfg(), [pay("w1", { amount: 0 })]); eq([row(zero, zero.items.w1, J, T)!.st, late(zero)], ["soon", []], "оклада нет, только работа мастера — не просрочено");
  const f = forecast(d, T, F, 0, 0)!, on = (x: string) => f.days.find((y) => y.d === x)!.cashOut;
  eq([on(T), on("2027-01-31"), on("2027-02-05"), f.days.reduce((a, x) => a + x.cashOut, 0)], [0, 100000, 1000000, 1100000], "прогноз: работа мастера один раз, на конец месяца");
  const soon = data(S, baseCfg(), [pay("w1", { amount: 1000000, day: 25, to: J })]), fs = forecast(soon, T, J, 0, 0)!, outs = (x: typeof fs) => x.days.filter((y) => y.cashOut).map((y) => [y.d, y.cashOut]);
  eq([outs(fs), dueLeft(row(soon, soon.items.w1, J, T)!)], [[["2027-01-25", 1000000], ["2027-01-31", 100000]], 1000000], "прогноз: в день оклада — только оклад, как в «Ближайших 7 днях»; работа мастера — в конце месяца");
  const plain = data(S, null, [pay("w1", { amount: 1000000, day: 25, to: J })]); eq(outs(forecast(plain, T, J, 0, 0)!), [["2027-01-25", 1000000]], "прогноз без работы мастера — как раньше");
  eq(needMonth(d, T).cash, 100000, "«нужно до конца месяца»: один раз");
  eq([row(d, d.items.w1, J, "2027-02-10")!.st, dueLeft(row(d, d.items.w1, J, "2027-02-10")!)], ["part", 100000], "месяц закончился — остаток к оплате");
}

// ---------- 10. P&L ----------
{
  const be: Row = { col: "settings", id: "breakeven", data: { rates: { cogs: 50, tax: 5, bonus: 5 }, alloc: "revenue", points: {}, common: { manual: {} }, credit: { manual: null } } };
  const S = [bz("a", D, 1500000, { cost: 500000 }), bz("b", D, 800000, { cost: 300000 })];
  const fm = (cfg: X | null, extra: Row[] = []) => finMonth(makeCtx(data(S, cfg, [pay("w1"), be, ...extra])), J, "2027-02-10")!;
  const a = fm(baseCfg()), z = fm(null), A = a.pl.month!.cur, Z = z.pl.month!.cur;
  eq([A.master, Z.master, A.fixed - Z.fixed, A.bonus - Z.bonus, Z.net - A.net], [150000, 0, 0, 0, 150000], "P&L: отдельная строка, оклад и бонусы не изменились, прибыль меньше ровно на неё");
  eq([A.steps.filter((x) => x.label === "Мастеру за работу").map((x) => x.value), Z.steps.some((x) => x.label === "Мастеру за работу")], [[-150000], false], "P&L: шаг лесенки только когда есть сумма");
  eq(A.steps.filter((x) => x.type !== "total").reduce((x, s) => x + s.value, 0), A.net, "P&L: лесенка сходится");
  const pr = a.pay!.rows.find((x) => x.p === "C1")!; eq([pr.salary, pr.master, pr.fot, a.pay!.total.master], [3000000, 150000, 3150000, 150000], "зарплаты в выручке: оклад + работа мастера");
  eq([a.be?.net.need, a.be?.net.fact], [z.be?.net.need, z.be?.net.fact], "выход в ноль (окупаемость) не меняется");
  // месяц по отчёту (hist): цифры отчёта, начисление мастера на них не влияет
  const H: Row = { col: "settings", id: "finance", data: { hist: { [J]: { rev: 9000000, cogs: 3000000, opex: 2500000, tax: 360000, interest: 1000000, mgr: 600000 } } } };
  const ha = fm(baseCfg(), [H]).pl, hz = fm(null, [H]).pl; eq([ha.month, !!ha.hist, ha.hist?.steps, ha.hist?.steps.some((x) => /мастер/i.test(x.label))], [null, true, hz.hist?.steps, false], "месяц по отчёту: лесенка та же, шага мастера нет");
  const nob = finMonth(makeCtx(data(S, baseCfg(), [be, pay("w2")])), J, "2027-02-10")!; eq(nob.pl.month!.cur.master, 0, "без получателя — в P&L не входит");
}

// ---------- 11. роли: ни настройки, ни сумм ----------
{
  const perms = Object.fromEntries(["sales_view", "sales_write", "sales_edit", "exp_view", "exp_add", "exp_edit", "analytics", "tasks", "plan_view", "chat"].map((k) => [k, true]));
  const lim = limitRows([{ col: "settings", id: "master", data: baseCfg() }, pay("w1"), mark("w1", J, { master: { sum: 1, pending: 0 } }), bz("a", D, 800000)], { point: "C1", view: [], perms }), ld = toData(lim);
  eq([lim.some((x) => x.id === "master" || x.col === "payments" || x.col === "paymarks"), masterCfgOf(ld), ld.sales.length], [false, null, 1], "роль: настройки и начислений мастера нет");
}

// ---------- 12. настройки ----------
{
  const items = toData([pay("w1"), pay("w2"), pay("off", { on: false }), pay("rent", { cat: "rent" })]).items, bads: [string, (c: Record<string, any>) => void][] = [
    ["границы не по возрастанию", (c) => { c.scale[1].to = 500000; }], ["последняя граница не пустая", (c) => { c.scale[2].to = 9000000; }], ["ставка отрицательная", (c) => { c.scale[0].a = -1; }],
    ["ставка не число", (c) => { c.scale[0].a = null; }], ["нет строк", (c) => { c.scale = []; }], ["13 строк", (c) => { c.scale = Array.from({ length: 13 }, (_, i) => ({ to: i === 12 ? null : (i + 1) * 1000, a: 1 })); }],
    ["даты начала нет", (c) => { c.from = ""; }], ["дата не дата", (c) => { c.from = "2027-02-31"; }], ["строки зарплаты нет", (c) => { c.workers[0].pay = "нет"; }], ["строка выключена", (c) => { c.workers[0].pay = "off"; }],
    ["платёж не зарплата", (c) => { c.workers[0].pay = "rent"; }], ["два получателя на одни дни", (c) => { c.workers.push({ pay: "w2", point: "C1", from: "2027-03-01", to: null }); }], ["точка без получателя", (c) => { c.points["Премиум"] = true; }],
    ["с позже по", (c) => { c.workers[0].from = "2027-02-01"; c.workers[0].to = "2027-01-01"; }],
  ];
  eq(validateMasterCfg(baseCfg(), items).ok, true, "настройки: правильные");
  eq(validateMasterCfg({ ...baseCfg(), workers: [{ pay: "w1", point: "C1", from: null, to: "2027-02-28" }, { pay: "w2", point: "C1", from: "2027-03-01", to: null }] }, items).ok, true, "настройки: смена мастера по датам");
  bads.forEach(([w, f]) => { const c = structuredClone(baseCfg()); f(c); eq(validateMasterCfg(c, items).ok, false, "настройки: " + w); });
  eq([validateMasterCfg("x", items).ok, readMasterCfg("битый"), readMasterCfg({})], [false, null, { scale: MASTER_DEFAULT_SCALE, points: {}, from: "2027-01-01", workers: [], skip: [], force: [] }], "битый документ и значения по умолчанию");
  const where = (f: (c: Record<string, any>) => void) => { const c = structuredClone(baseCfg()) as Record<string, any>; f(c); return validateMasterCfg(c, items).at; };
  eq([where((c) => { c.scale[1].to = 5; }), where((c) => { c.scale[0].a = null; }), where((c) => { c.from = ""; }), where((c) => { c.workers[0].pay = ""; }), where((c) => { c.points["Премиум"] = true; })], [["to-1"], ["a-0"], ["from"], ["worker-0"], ["point-Премиум"]], "место ошибки для формы");
  eq(["1 000 000", "1\u00a0000\u202f000", " 50000 ", "0"].map(strictSum), [1000000, 1000000, 50000, 0], "поле шкалы: цифры и пробелы");
  eq(["1.000.000", "1 млн", "50 тыс", "1e9", "1,5", "-5", "", "  ", "1_000"].map(strictSum), Array(9).fill(null), "поле шкалы: любой другой знак — ошибка, а не другое число");
  eq(masterItems(data([bz("a", D, 800000)], {}), readMasterCfg({})), [], "настройка по умолчанию — ничего не считается");
}

console.log(bad ? `FAIL ${bad} из ${n}` : `Работа мастера: совпало ${n} из ${n}`);
process.exit(bad ? 1 : 0);
