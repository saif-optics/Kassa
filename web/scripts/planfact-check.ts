// Проверка «План-факта» (№70, analytics/planFact.ts) и «Выручки на сотрудника» (№71, analytics/perHead.ts) на выдуманных данных с ответами,
// посчитанными вручную: классификатор названий; план — среднее по отчётам, оклады и аренда из «Платежей», свои суммы; факт — сходимость с итогом P&L
// (№60) и «по деньгам» до сума; месяц с отчётом (без статей, проценты внутри расходов, не сходится сам с собой); идущий месяц — «план на сегодня»;
// выручка на сотрудника — неполный месяц, два месяца, приход и уход, закрытая точка, совпадение с №65 за полный месяц, период до декабря 2026.
// Запуск: npm run planfact-check — падает с кодом 1 при любом расхождении. Все суммы и названия выдуманные.
import "./freeze";
import { toData, type Row } from "../src/lib/source";
import { demoRows } from "../src/lib/demo";
import { demoExtra as payDemo } from "../src/features/pay/demo";
import { demoExtra as planDemo } from "../src/features/plan/demo";
import { demoExtra as salesDemo } from "../src/features/sales/demo";
import { demoExtra as anDemo } from "../src/features/analytics/demo";
import { demoMaster } from "../src/features/pay/demoMaster";
import { demoPlanFact } from "../src/features/analytics/demoPlanFact";
import { makeCtx } from "../src/features/analytics/cost";
import { ownerProfit } from "../src/features/analytics/logic";
import { FIN_ALL, FIN_IDS, finMonth, finMonths, HIST_TOL } from "../src/features/analytics/fin";
import { ALL_IDS } from "../src/features/analytics/texts";
import { PF_EDIT, PF_ERR, PF_OP, PF_NO_CREDIT, pfDiff, pfGroup, pfMerge, pfOwnOf, pfParse, pfPct, planFact, type PfRowKey, type PlanFact } from "../src/features/analytics/planFact";
import { perHead } from "../src/features/analytics/perHead";

let bad = 0, n = 0;
const eq = (a: unknown, b: unknown, w: string) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, "получено:", JSON.stringify(a), "ожидалось:", JSON.stringify(b)); } };
const ok = (c: boolean, w: string) => eq(c, true, w);
const must = <T,>(x: T | null | undefined): T => { if (x == null) throw new Error("пустой результат"); return x; };

const PTS = ["Премиум", "Яшнабад", "Сергели", "C1"], M = "2026-12", T = "2026-12-15"; // рабочих дней 27, прошло с сегодняшним 13
let seq = 0;
const pay = (id: string, x: Record<string, unknown>): Row => ({ col: "payments", id, data: { name: id, kind: "fixed", cat: "rent", freq: "month", day: 5, src: "bank", on: true, createdAt: ++seq, ...x } });
const sale = (date: string, point: string, sum: number, x: Record<string, unknown> = {}): Row => ({ col: "sales", id: "s" + ++seq, data: { date, point, sum, qty: 1, price: sum, pay: "Наличные", cat: "Оправы", product: "Оправа", ...x } });
const ent = (date: string, branch: string, name: string, amount: number, x: Record<string, unknown> = {}): Row => ({ col: "entries", id: "e" + ++seq, data: { date, branch, name, amount, type: "exp", cat: "op", source: "day", createdAt: 1, ...x } });
const bank = (date: string, l: [string, number][]): Row => ({ col: "report", id: date, data: { date, rsStart: 0, rsEnd: 0, bank: l.map(([n, a]) => ({ n, a })) } });
const set = (id: string, data: Record<string, unknown>): Row => ({ col: "settings", id, data });
type Rep = Record<string, unknown>;
/** отчёт: выручка 100 млн, товар 30 млн, статьи; цифры сходятся сами с собой */
const rep = (ads: number, x: Rep = {}, arts?: [string, number][]): Rep => {
  const l = arts || [["Аренда помещений", 20000000], ["Зарплата", 10000000], ["Реклама", ads], ["Такси", 1000000], ["Интернет", 2000000], ["Ремонт", 3000000], ["Карго", 4000000], ["НДФЛ", 1000000], ["Непонятное", 500000]] as [string, number][];
  const opex = l.reduce((a, y) => a + y[1], 0);
  return { rev: 100000000, cogs: 30000000, opex, tax: 4000000, taxBase: "all", mgr: 3000000, owner: 100000000 - 30000000 - opex - 4000000 - 3000000, opexArts: l.map(([n, a]) => ({ n, a })), ...x };
};
const SALES = set("sales", { points: PTS });
const fin = (hist: Record<string, Rep>, x: Rep = {}) => set("finance", { taxPct: 4, hist, ...x });
const plan = (m: Record<string, number>) => set("plan", { months: Object.fromEntries(Object.entries(m).map(([k, total]) => [k, { total, shares: {} }])), sellers: {}, off: [0] });
const PF = (rows: Row[], m = M, t = T) => must(planFact(makeCtx(toData(rows)), m, t));
const R_ = (f: PlanFact, k: PfRowKey) => must(f.table.find((r) => r.key === k));
const plans = (f: PlanFact) => PF_OP.map((k) => R_(f, k).plan);

// ---------- классификатор ----------
{
  const G: [string, string][] = [
    ["Зарплата за месяц", "salary"], ["ЗП продавца", "salary"], ["Оклад", "salary"], ["Аванс", "salary"], ["Бонус продавцам", "salary"], ["oylik", "salary"], ["avans", "salary"], ["з/п за ноябрь", "salary"],
    ["Аренда магазина", "rent"], ["За аренду", "rent"], ["ijara", "rent"], ["arenda", "rent"],
    ["Реклама в метро", "ads"], ["Таргет", "ads"], ["Блогеру", "ads"], ["SMM", "ads"], ["Выплаты врачам", "ads"], ["reklama", "ads"], ["Соцсети", "ads"], ["соц. сети", "ads"], ["Соц сети ведение", "ads"],
    ["Премиум за такси", "transport"], ["Яндекс", "transport"], ["Доставка", "transport"], ["Обеды", "transport"], ["Вода", "transport"], ["Премиум за воду", "transport"], ["taksi", "transport"], ["yetkazib berish", "transport"],
    ["Интернет", "service"], ["Связь", "service"], ["Billz", "service"], ["ККМ", "service"], ["Комиссия банка", "service"], ["Свет", "service"], ["За свет", "service"], ["svet", "service"], ["Коммунальные", "service"], ["Водоснабжение", "service"], ["Подписка", "service"],
    ["Хозрасходы", "house"], ["Ремонт двери", "house"], ["Уборка", "house"], ["Мебель", "house"], ["Канцтовары", "house"], ["Светильник", "house"], ["Хоз. товары", "house"],
    ["Карго", "cargo"], ["Доставка из Китая", "cargo"],
    ["НДФЛ", "taxes"], ["ИНПС", "taxes"], ["Соц. налог", "taxes"], ["Налог на имущество", "taxes"], ["soliq", "taxes"], ["НДФЛ с аренды", "taxes"],
    ["Налог с оборота", "turnover"], ["Оплата кредита", "credit"], ["Аванс менеджеру", "mgr"],
    ["Что-то непонятное", "other"], ["", "other"], ["   ", "other"], ["Водитель", "other"], ["Премиум", "other"], ["Хозяину", "other"], ["В связи с переездом", "other"],
    ["РЕКЛАМА", "ads"], ["рекламные съёмки", "ads"], ["ОБЕД", "transport"], ["Расчёт за уборку", "house"], ["ПОДЪЁМ МЕБЕЛИ", "house"], ["Реклама и такси", "ads"], ["Аванс за рекламу", "ads"],
    // врачи: выплаты за направления — реклама, а одиночное «врач» ничего не значит
    ["Бонус врачам за направления", "ads"], ["Врачам за ноябрь", "ads"], ["Отчисления врачам", "ads"], ["Отчисления в фонд", "taxes"], ["Пополнение карты — 2 моноблока (для врача и для склада)", "house"], ["Стул для врача", "other"], ["Врачам", "other"], ["Доставка очков врачу", "transport"],
    // банк: только комиссии и услуги; «банк» в назначении — нет
    ["Комиссия банка за перевод аренды", "service"], ["Комиссия за перевод зарплаты", "service"], ["Эквайринг", "service"], ["Обслуживание расчётного счёта", "service"], ["Обслуживание счетчика", "other"], ["Выпуск новой карты", "service"], ["Выпуск корпоративной карты", "service"], ["Выпуск картин", "other"], ["Подключение кассы", "service"], ["Подключение кассира", "other"],
    ["Стол и декор (в назначении банка — прочее)", "house"], ["Оплата по банку", "other"], ["Такси до банка", "transport"], ["Услуги связи", "service"],
    // люди: слабые слова уступают всему более точному
    ["За мастера", "salary"], ["Мастер", "salary"], ["Мастеру", "salary"], ["Работа с мастером", "salary"], ["За мастеров", "salary"], ["Мас. без оправы", "salary"], ["Масло", "other"], ["Мастерская", "other"], ["Заплата за январь", "salary"], ["Заплатили за коробки", "other"], ["Доплата", "salary"], ["Оптометрист доплата", "salary"], ["Проценты продавцу", "salary"],
    ["Доплата за вывеску", "ads"], ["Такси мастеру", "transport"], ["Обед мастеру", "transport"], ["Стол для оптометриста", "house"], ["Доплата: мебель в зал", "house"],
    // дорога и обеды
    ["Перевозка груза", "transport"], ["Деньги на дорогу", "transport"], ["Дорога туда и обратно", "transport"], ["Дорогой подарок", "other"], ["Дорогие призы", "other"], ["Поездка на склад", "transport"], ["Поедка на склад", "transport"], ["Йўлкира домой", "transport"], ["Йўлкира до электросети", "transport"], ["Йулкира (свет)", "transport"], ["Yo'lkira", "transport"], ["yo‘lkira", "transport"], ["Кофе", "transport"], ["coffee beans", "transport"], ["Кофемашина", "other"],
    ["Коммунальные: вода и тепло", "service"], ["Аренда и коммунальные", "rent"],
    // реклама
    ["Шоколад для гостей", "ads"], ["За диктора", "ads"], ["Наклейки на зеркала", "ads"], ["Пригласительные", "ads"], ["Рекламщику", "ads"], ["Реклащики на фасаде", "ads"], ["Баннер", "ads"], ["Вывеска", "ads"],
    // хозрасходы и ремонт
    ["Вызов электрика", "house"], ["Электрику за работу", "house"], ["Новый стол", "house"], ["Покупка столов", "house"], ["Столовая", "other"], ["Украшения на праздник", "house"], ["Декор", "house"], ["Декабрь", "other"], ["Витрина", "house"], ["Установка экрана", "house"], ["Моноблок", "house"], ["Демонтаж кондиционера", "house"], ["Моющие средства", "house"], ["Салфетки и стаканы", "house"], ["За краску", "house"], ["Покраска деталей", "house"], ["Санки", "house"], ["Покупка санок", "house"], ["Санкции", "other"], ["3д печать", "house"], ["3D печать фигур", "house"], ["Доставка санок", "transport"],
    // похожие слова, которые значат другое
    ["Доплата за коробки", "other"], ["Доплата — за коробки", "other"], ["Доплаты за коробки", "other"], ["Доплата за мебель в зал", "house"], ["Доплата продавцу за субботу", "salary"], ["Доплата замещающему", "salary"], ["Доплата заведующей", "salary"],
    ["Санкнижки", "other"], ["Санкнижка продавцу", "salary"], ["Доставка санок детям", "transport"],
    ["Блок питания", "other"], ["Кофемолка", "other"], ["Кофейный столик", "house"], ["Питание сотрудников", "transport"], ["Питание для персонала", "transport"], ["Питание, обед", "transport"], ["Кофе и чай", "transport"],
    ["Комиссия продавцу", "salary"], ["Комиссия продавцу: перевод на карту", "salary"], ["Перевод комиссии продавцу", "salary"], ["Банковские комиссии", "service"], ["Комиссия за обслуживание", "service"], ["Комиссия за эквайринг", "service"], ["Перевод на карту, комиссия", "service"], ["Комиссия", "other"], ["Комиссия партнёру", "other"],
    ["Аванс врачу", "ads"], ["Аванс врачам за декабрь", "ads"], ["Аванс", "salary"],
    // свет и связь
    ["Электросеть за январь", "service"], ["Эл. энергия", "service"], ["Эл энергия", "service"], ["Электроэнергия", "service"], ["Обслуживание фискального модуля", "service"],
  ];
  for (const [name, g] of G) eq(pfGroup(name), g, `классификатор: «${name}»`);
  eq([pfGroup("Выдано", { cat: "salary" }), pfGroup("Такси", { cat: "rent" }), pfGroup("Аванс менеджеру", { cat: "salary" }), pfGroup("Соцналог", { cat: "service" }), pfGroup("Вымпел", { cat: "service" }), pfGroup("Ремонт", { cat: "other" }), pfGroup("Комиссия за перевод аренды", { cat: "rent" })],
    ["salary", "rent", "mgr", "taxes", "service", "house", "service"], "классификатор: класс важнее категории, категория важнее слов, «Прочее» решают слова");
}

// ---------- отклонение и цвет ----------
{
  eq([pfDiff(110, 100), pfDiff(111, 100), pfDiff(90, 100), pfDiff(89, 100)].map((x) => x.tone), [null, "minus", null, "plus"], "расход: ровно 10 % — нейтрально, больше — цвет");
  eq([pfDiff(111, 100, true), pfDiff(89, 100, true), pfDiff(100, 100, true)].map((x) => x.tone), ["plus", "minus", null], "выручка: зеркально");
  eq([pfDiff(50, 0), pfDiff(50, null), pfDiff(null, 50), pfDiff(-5, 100, true)], [{ diff: 50, pct: null, tone: null }, { diff: null, pct: null, tone: null }, { diff: null, pct: null, tone: null }, { diff: -105, pct: null, tone: "minus" }], "план 0 и прочерк — без доли и цвета; убыток вместо плановой прибыли — «минус» без процента");
  eq([pfDiff(-5, 0, true), pfDiff(-5, -9, true), pfDiff(-5, 100)].map((x) => [x.pct, x.tone]), Array(3).fill([null, null]), "убыток при плане 0 или плановом убытке и отрицательный расход — без цвета");
  // мелкая база: больше 200 % или план меньше 1 % расходов — «в N раз» или только сумма
  eq([pfPct(2, 100, 1000), pfPct(2.3, 100, 1000), pfPct(0.5, 100, 10000), pfPct(0.5, 99, 10000), pfPct(0.2, 99, 10000), pfPct(-0.9, 99, 10000), pfPct(150, 100, 1000), pfPct(null, 1, 1)].map((x) => [x.pct, x.times]),
    [[2, null], [null, 3.3], [0.5, null], [null, 1.5], [null, null], [null, null], [null, null], [null, null]], "процент от мелкой базы не показывается");
}

// ---------- свои суммы: чтение и запись ----------
{
  const raw = { "2026-11": { ads: 5, x: 1 }, [M]: { ads: 7, rent: 0, taxi: 3, house: -1, other: 1.5, rev: 9, cargo: 1e10, mgr: 1e10 + 1 } };
  eq(pfOwnOf(raw, M), { rent: 0, ads: 7, cargo: 1e10 }, "свои суммы: битые, чужие строки и выручка пропускаются, 0 — это сумма");
  eq([pfOwnOf(null, M), pfOwnOf("x", M), pfOwnOf({ [M]: 5 }, M)], [{}, {}, {}], "свои суммы: битый документ — пусто");
  const m = pfMerge(raw, M, { ads: 8, rent: null });
  eq([m.doc, m.errors], [{ "2026-11": { ads: 5, x: 1 }, [M]: { ads: 8, cargo: 1e10 } }, []], "запись: меняются только переданные строки своего месяца, остальные — как в базе");
  eq(pfMerge(raw, M, {}).doc, { "2026-11": { ads: 5, x: 1 }, [M]: { rent: 0, ads: 7, cargo: 1e10 } }, "запись: ничего не изменено — месяц остаётся");
  eq(pfMerge(raw, M, { ads: null, rent: null, cargo: null }).doc, { "2026-11": { ads: 5, x: 1 } }, "запись: всё убрано — месяц убирается");
  // вторая вкладка: форма открыта до чужой правки рекламы и меняет только аренду
  eq(pfMerge({ [M]: { ads: 99 } }, M, { rent: 5 }).doc, { [M]: { ads: 99, rent: 5 } }, "запись: чужая правка другой строки не теряется");
  // ввод
  eq(["", "  ", "1500000", "1 500 000", "1\u00a0500\u00a0000", "1\u202f500\u202f000", "5 000 000,00", "5000000.5", "0", "10 000 000 000"].map(pfParse), [null, null, 1500000, 1500000, 1500000, 1500000, 5000000, 5000000, 0, 1e10].map((v) => ({ v })), "ввод: цифры, пробелы, копейки отбрасываются");
  eq(["1,5 млн", "-500", "1e5", "−5", "5 000 000,000", "1.500.000", "5,", "сто", "1,2,3", "1,5", "1.5", "150,00", "0001,5", "12 5,5"].map((s) => pfParse(s).err), Array(14).fill(PF_ERR.num), "ввод: остальное — ошибка, а не другое число");
  eq([pfParse("1000,5"), pfParse("1 000.50"), pfParse("999")], [{ v: 1000 }, { v: 1000 }, { v: 999 }], "ввод: копейки — только после целой части от 4 цифр");
  eq([pfParse("10 000 000 001"), pfParse("9".repeat(40)).err], [{ v: null, err: PF_ERR.max }, PF_ERR.max], "ввод: больше 10 млрд");
  eq([pfMerge({}, M, { ads: 1e10 + 1 }).errors.length, pfMerge({}, M, { ads: -1 }).errors.length, pfMerge(null, M, { ads: 0 }).doc], [1, 1, { [M]: { ads: 0 } }], "запись: границы 0…10 млрд");
  ok(!PF_EDIT.includes("rev") && !PF_EDIT.includes("mgr"), "выручка и выплата менеджеру здесь не правятся");
}

// ---------- план ----------
const REP5 = { "2026-07": rep(50000000), "2026-08": rep(40000000), "2026-09": rep(4000000), "2026-10": rep(5000000), "2026-11": rep(9000000) };
const PAYS: Row[] = [
  pay("Продавец А", { cat: "salary", amount: 3000000, point: "Премиум", src: "cash", match: "вымыслов" }), pay("Продавец Б", { cat: "salary", amount: 2000000, point: "Сергели", src: "cash" }),
  pay("Бухгалтерия", { cat: "salary", amount: 1000000, point: "Общее" }), pay("Аренда П", { cat: "rent", amount: 7000000, point: "Премиум" }),
  pay("Долг по аренде", { kind: "debt", cat: "rent", accrue: 12000000, from: "2026-07", point: "Премиум" }), // аренда-долг: копится, но в план и факт не входит
  pay("Кредит", { cat: "credit", kind: "debt", amount: 6000000, point: "Общее", total: 90000000, match: "кредит" }),
  pay("Касса онлайн", { cat: "service", amount: 400000, point: "Общее", src: "cash", match: "касса онлайн" }), pay("ИНПС за всех", { cat: "service", amount: 300000, point: "Общее" }),
  pay("Электричество", { cat: "utility", amount: 500000, point: "Премиум" }),
];
{
  const base = [SALES, ...PAYS, sale("2026-12-10", "Премиум", 1000000, { cost: 400000 })];
  // нет отчётов: плана нет, факт есть
  const f0 = PF([...base, plan({ [M]: 200000000 })]);
  eq([plans(f0), f0.opex.plan, f0.profit.plan, f0.base, R_(f0, "rev").plan], [PF_OP.map(() => null), null, null, [], 200000000], "нет отчётов: плана расходов нет");
  ok(f0.opex.fact != null && R_(f0, "salary").fact === 6000000, "нет отчётов: факт есть");
  // один отчёт (ноябрь): реклама 9 млн
  const f1 = PF([...base, fin({ "2026-11": REP5["2026-11"] }), plan({ [M]: 200000000 })]);
  eq([f1.base, R_(f1, "ads").plan], [["2026-11"], 9000000], "один отчёт");
  // три и пять отчётов: одинаково — три последних: (4 + 5 + 9) / 3 = 6 млн
  const f3 = PF([...base, fin({ "2026-09": REP5["2026-09"], "2026-10": REP5["2026-10"], "2026-11": REP5["2026-11"] }), plan({ [M]: 200000000 })]), f5 = PF([...base, fin(REP5), plan({ [M]: 200000000 })]);
  eq([f3.base, plans(f3)], [f5.base, plans(f5)], "пять отчётов = три последних");
  // зарплаты: 3 + 2 + 1 = 6 млн + бонус 3,5 % × 200 млн = 7 млн; аренда 7 млн (долга 12 млн нет); сервисы: в «Платежах» касса 0,4 + свет 0,5 = 0,9, в отчётах 2 — берётся
  // большее, 2 млн; налоги: ИНПС 0,3 против 1 в отчётах — 1 млн; остальное — среднее по отчётам
  eq(plans(f5), [13000000, 7000000, 6000000, 1000000, 2000000, 3000000, 4000000, 1000000, 500000], "план строк 3–11 вручную");
  // товар 30 % × 200 млн; налог 4 % × 200 млн; кредит 6 млн; менеджеру плана нет; расходы 37,5 млн; прибыль до менеджера 200 − 60 − 37,5 − 8 − 6 = 88,5 млн
  eq([R_(f5, "cogs").plan, R_(f5, "turnover").plan, R_(f5, "credit").plan, R_(f5, "mgr").plan, f5.opex.plan, f5.before.plan, f5.profit.plan], [60000000, 8000000, 6000000, null, 37500000, 88500000, null], "план: товар, налог, кредит, менеджеру, итоги");
  eq([R_(f5, "salary").ref, R_(f5, "rent").ref, R_(f5, "ads").ref], [10000000, 20000000, undefined], "план: зарплаты и аренда отчётов — только справочно");
  eq([R_(f5, "ads").avg!.map((x) => [x.M, x.a, x.l.map((i) => i.n)]), R_(f5, "rent").avg!.length, R_(f5, "cogs").avg], [[["2026-09", 4000000, ["Реклама"]], ["2026-10", 5000000, ["Реклама"]], ["2026-11", 9000000, ["Реклама"]]], 3, undefined], "план: состав среднего — статьи по месяцам");
  // сервисы и налоги — большее из двух, в раскрытии оба числа: + сервис 3 млн и налог 0,9 млн → 3,9 против 2 и 1,2 против 1
  const fm = PF([...base, fin(REP5), plan({ [M]: 200000000 }), pay("Новая программа", { cat: "service", amount: 3000000, point: "Общее" }), pay("Соцналог за всех", { cat: "service", amount: 900000, point: "Общее" })]);
  eq((["service", "taxes"] as const).flatMap((k) => [f5, fm].map((f) => [R_(f, k).plan, R_(f, k).pick, R_(f, k).ref ?? null, R_(f, k).avg!.length])), [
    [2000000, { pay: 900000, avg: 2000000, took: "avg" }, null, 3], [3900000, { pay: 3900000, avg: 2000000, took: "pay" }, 2000000, 3],
    [1000000, { pay: 300000, avg: 1000000, took: "avg" }, null, 3], [1200000, { pay: 1200000, avg: 1000000, took: "pay" }, 1000000, 3]], "план сервисов и налогов — большее из «Платежей» и среднего");
  // кредита нет ни в «Платежах», ни в отчётах — план 0, а не прочерк: план прибыли 200 − 60 − 37,5 − 8 = 94,5 млн
  const noCr = base.filter((r) => r.id !== "Кредит"), fc = PF([...noCr, fin(REP5), plan({ [M]: 200000000 })]);
  eq([R_(fc, "credit").plan, R_(fc, "credit").note, fc.before.plan], [0, PF_NO_CREDIT, 94500000], "кредита нет — план 0, план прибыли есть");
  // выбран октябрь: отчёты только до него
  eq(PF([...base, fin(REP5)], "2026-10").base, ["2026-07", "2026-08", "2026-09"], "отчёты — только раньше выбранного месяца");
  // нет плана выручки: товар — среднее в сумах, налог и прибыль — прочерк, зарплаты — без бонусов
  const fn = PF([...base, fin(REP5)]);
  eq([R_(fn, "rev").plan, R_(fn, "cogs").plan, R_(fn, "turnover").plan, R_(fn, "salary").plan, fn.opex.plan, fn.before.plan], [null, 30000000, null, 6000000, 30500000, null], "нет плана выручки");
  eq([R_(fn, "cogs").tone, R_(fn, "cogs").pct, R_(fn, "cogs").why], [null, null, "нет плана выручки — долю не сравнить"], "нет плана выручки: себестоимость без цвета, с причиной");
  // база налога «с безнала» — среднее налога отчётов
  eq([R_(PF([...base, fin(REP5, { taxBase: "cashless" }), plan({ [M]: 200000000 })]), "turnover").plan, R_(PF([...base, fin(REP5, { taxBase: "fact" })]), "turnover").plan], [4000000, 4000000], "налог cashless и fact — среднее по отчётам");
  // своя сумма важнее расчёта; 0 — тоже своя сумма
  const fo = PF([...base, fin(REP5), plan({ [M]: 200000000 }), set("planfact", { [M]: { ads: 1000000, salary: 0 }, "2026-11": { rent: 5 } })]);
  eq([R_(fo, "ads").plan, R_(fo, "ads").auto, R_(fo, "ads").own, R_(fo, "salary").plan, R_(fo, "rent").own, fo.ownN, fo.opex.plan], [1000000, 6000000, true, 0, false, 2, 19500000], "своя сумма строки");
  eq(R_(PF([...base, set("planfact", { [M]: { ads: 1000000 } })]), "ads").plan, 1000000, "своя сумма работает и без отчётов");
  // отчёт без статей (старый формат): в среднее по расходам не идёт
  const old = { ...rep(1), opexArts: undefined } as Rep;
  const fw = PF([...base, fin({ "2026-08": REP5["2026-09"], "2026-09": REP5["2026-09"], "2026-10": REP5["2026-09"], "2026-11": old }), plan({ [M]: 200000000 })]);
  eq([fw.base, R_(fw, "ads").plan, R_(fw, "other").plan], [["2026-08", "2026-09", "2026-10"], 4000000, 500000], "отчёт без статей в среднее не идёт");
  // отчёты только без статей: среднего нет — сервисы из «Платежей», одно число
  const fz = PF([...base, fin({ "2026-11": old }), plan({ [M]: 200000000 })]);
  eq([R_(fz, "service").plan, R_(fz, "service").pick, R_(fz, "service").parts.length, R_(fz, "ads").plan], [900000, undefined, 1, null], "отчёты без статей: сервисы — из «Платежей»");
  // проценты внутри расходов: статья уходит из групп и из среднего
  const inop = rep(4000000, { credit: { body: 0, interest: 6000000, inOpex: true } }, [["Реклама", 4000000], ["Кредит банку", 6000000], ["Непонятное", 500000]]);
  const fi = PF([...base, fin({ "2026-11": inop }), plan({ [M]: 200000000 })]);
  eq([R_(fi, "other").plan, R_(fi, "ads").plan], [500000, 4000000], "проценты внутри расходов — не в среднем");
  const h = PF([...base, fin({ "2026-11": inop })], "2026-11");
  eq([R_(h, "credit").fact, R_(h, "other").fact, h.opex.fact, h.rest], [6000000, 500000, 4500000, 0], "месяц с отчётом: проценты — в «Кредит»");
  // закрытая точка: до 7 декабря — оклад и аренда остаются в плане месяца; пометка про среднее
  const cl = [set("sales", { points: PTS, closed: { "Яшнабад": "2026-12-07" } }), ...base.slice(1), pay("Аренда Я", { amount: 5000000, point: "Яшнабад" }), fin(REP5), plan({ [M]: 200000000, "2027-01": 200000000 })];
  eq([R_(PF(cl), "rent").plan, PF(cl).closed], [12000000, ["Яшнабад"]], "точка закрыта внутри месяца: аренда остаётся, пометка есть");
  eq([R_(PF(cl, "2027-01", "2027-01-12"), "rent").plan, R_(PF(cl, "2027-01", "2027-01-12"), "rent").fact], [7000000, null], "после закрытия аренды точки нет");
  eq(PF([...base, fin(REP5)]).closed, [], "закрытых точек нет — пометки нет");
}

// ---------- факт: месяц без отчёта ----------
const MONTH: Row[] = [
  SALES, ...PAYS, fin(REP5, { extra: { [M]: [{ n: "Интернет вне кассы", a: 123000 }] }, mgr: { points: ["Премиум"], share: 10, match: [] } }), plan({ [M]: 100000000 }),
  set("breakeven", { rates: {}, alloc: "revenue", points: { "C1": { manual: { rent: 9000000, service: 250000 } } }, common: { manual: {} }, credit: { manual: null } }),
  { col: "paymarks", id: "Продавец А_" + M, data: { adj: [{ n: "Штраф", a: -200000 }, { n: "Надбавка", a: 500000 }] } },
  set("invest", { items: [{ d: "2026-12-04", p: "C1", n: "Витрина", a: 5000000, src: "касса" }] }),
  sale("2026-12-02", "Премиум", 40000000, { cost: 10000000 }), sale("2026-12-03", "Сергели", 10000000, { cost: 4000000, pay: "Терминал" }), sale("2026-12-05", "C1", 6000000, { cost: 2000000 }),
  sale("2026-12-05", "Премиум", 2000000, { cat: "Погашения долгов", product: "Погашение долга Оправа (продажа 01.11)" }),
  ent("2026-12-02", "Премиум", "Такси", 300000), ent("2026-12-03", "Премиум", "Вымыслову на обед", 90000), ent("2026-12-03", "Сергели", "Реклама", 2500000), ent("2026-12-04", "C1", "Непонятная трата", 70000),
  ent("2026-12-04", "C1", "Витрина", 5000000), ent("2026-12-05", "C1", "Касса онлайн", 400000), // вложение по списку и расход, который уже есть платежом
  ent("2026-12-06", "Общее", "Карго", 1500000, { cat: "oth", source: "manual" }), ent("2026-12-07", "Общее", "Ремонт", 800000, { cat: "oth", source: "manual", fund: "reserve" }),
  ent("2026-12-07", "Общее", "Аванс менеджеру", 700000, { cat: "oth", source: "manual" }), ent("2026-12-07", "Премиум", "Аванс Вымыслову", 1000000), ent("2026-12-08", "Общее", "Сдача на счёт", 3000000, { cat: "oth", source: "manual" }),
  bank("2026-12-02", [["Оплата кредита", 6000000], ["Комиссия банка", 45000], ["НДФЛ", 210000], ["Оплата за товар", 8000000]]), bank("2026-12-10", [["Налог с оборота за ноябрь", 3500000], ["Аренда офиса", 7000000]]),
];
{
  const f = PF(MONTH), c = makeCtx(toData(MONTH)), fm = must(finMonth(c, M, T)), x = fm.pl.month!.cur;
  eq([f.mode, f.live, f.elapsed, f.work], ["month", true, 13, 27], "идущий месяц: 13 из 27 рабочих дней");
  // оклады 6 млн + надбавка 0,5 − штраф 0,2 = 6,3 млн; «Вымыслову на обед» и аванс подхватил платёж — второй раз не считаются
  eq([R_(f, "salary").fact, R_(f, "salary").items.map((i) => [i.part, i.a])], [6300000, [["оклады", 3000000], ["оклады", 2000000], ["оклады", 1000000], ["надбавки и штрафы", 500000], ["надбавки и штрафы", -200000]]], "факт: оклады, надбавка и штраф");
  // аренда: платёж 7 млн + ручная сумма C1 9 млн; сервисы: 0,4 + свет 0,5 + ручная 0,25 (запись «Касса онлайн» — это платёж); ИНПС — в налоги
  eq([R_(f, "rent").fact, R_(f, "service").fact, R_(f, "taxes").fact], [16000000, 1150000, 300000], "факт: ручная сумма окупаемости, сервисы без задвоения, ИНПС — налоги");
  eq(R_(f, "rent").items.map((i) => i.s), ["ручная сумма «Окупаемости»", "платёж · Премиум"], "факт: ручная сумма подписана");
  eq([R_(f, "ads").fact, R_(f, "transport").fact, R_(f, "house").fact, R_(f, "cargo").fact, R_(f, "other").fact], [2500000, 300000, 800000, 1500000, 70000], "факт: расходы дня и прочие (Общее); вложения нет");
  eq([f.rest, f.opex.fact], [0, x.fixed + x.day + x.common + x.other + x.bonus + x.master], "факт: сумма записей = расходы P&L до сума");
  eq([R_(f, "rev").fact, R_(f, "cogs").fact, R_(f, "turnover").fact, R_(f, "credit").fact, R_(f, "mgr").fact, f.profit.fact], [x.rev, x.goods, x.tax, x.credit, x.mgr, x.net], "факт: остальные строки — из P&L");
  eq([R_(f, "rev").fact, R_(f, "rev").forecast], [58000000, fm.pl.month!.fc!.rev], "выручка с погашением; прогноз — из P&L «по прогнозу»");
  eq(R_(f, "rev").fact! - R_(f, "cogs").fact! - f.opex.fact! - R_(f, "turnover").fact! - R_(f, "credit").fact! - R_(f, "mgr").fact!, f.profit.fact, "прибыль = выручка − все строки");
  // оплачено деньгами: вложение и сдача на счёт исключены, extra — есть
  const o = ownerProfit(c, M, "current", T)!;
  eq([f.opex.paid, f.paidRest], [Math.round(o.op), 0], "деньги: сумма строк = расходы «по деньгам» до сума");
  eq([R_(f, "salary").paid, R_(f, "service").paid, R_(f, "rent").paid, R_(f, "taxes").paid, R_(f, "cargo").paid, R_(f, "transport").paid], [1090000, 568000, 7000000, 210000, 1500000, 300000], "деньги: имя сотрудника узнаётся по словам платежа, вне кассы — в связь");
  eq([R_(f, "cogs").paid, R_(f, "turnover").paid, R_(f, "credit").paid, R_(f, "mgr").paid], [8000000, 3500000, 6000000, 700000], "деньги: закуп, уплаченный налог, кредит, менеджеру");
  ok(![...f.rows].some((r) => [...r.items, ...r.paidItems].some((i) => i.n === "Витрина" || i.n === "Сдача на счёт")), "вложения и переводы не попали ни в одну строку");
  // план на сегодня: реклама — ровная (6 млн × 13/27 = 2 888 889), оклады, аренда, сервисы и кредит — разовые, без цвета
  eq([R_(f, "ads").planToday, R_(f, "ads").diff, R_(f, "ads").tone], [2888889, -388889, "plus"], "реклама: отклонение и цвет — от плана на сегодня");
  eq([R_(f, "rev").planToday, R_(f, "rev").tone], [48148148, "plus"], "выручка: от плана на сегодня");
  eq((["salary", "rent", "service", "taxes", "credit", "mgr"] as const).map((k) => [R_(f, k).once, R_(f, k).planToday, R_(f, k).tone]), Array(6).fill([true, null, null]), "разовые строки: ни плана на сегодня, ни цвета");
  eq([f.before.pct, f.before.tone, f.opex.tone, f.before.diff != null], [null, null, null, true], "идущий месяц: прибыль — только разница");
  // итоги идущего месяца — прогноз P&L на конец месяца; «на сегодня» — рядом
  const y = fm.pl.month!.fc!, yo = y.fixed + y.day + y.common + y.other + y.bonus + y.master;
  eq([f.opex.forecast, f.opex.diff, f.before.forecast, f.before.diff, f.profit.forecast, f.opex.why, f.before.why], [yo, yo - f.opex.plan!, y.net + y.mgr, y.net + y.mgr - f.before.plan!, y.net, "прогноз на конец месяца", "прогноз на конец месяца"], "идущий месяц: итоги сравниваются по прогнозу");
  eq([f.before.fact, f.table.map((r) => r.key).slice(-5)], [x.net + x.mgr, ["turnover", "credit", "before", "mgr", "profit"]], "прибыль до менеджера = чистая + менеджеру; порядок строк");
  eq([R_(f, "mgr").plan, R_(f, "mgr").tone, R_(f, "mgr").note, f.profit.plan, f.profit.diff], [null, null, "зависит от прибыли месяца, плана нет", null, null], "менеджеру и собственнику — только факт");
  // у каждой неокрашенной строки с отклонением — причина словами
  ok(f.table.every((r) => !r.diff || !!r.tone || !!r.why), "идущий месяц: причина у каждой строки без цвета");
  eq([R_(f, "salary").why, R_(f, "service").why, R_(f, "taxes").why, R_(f, "rent").why], ["за весь месяц", "за весь месяц", "за весь месяц", undefined], "идущий месяц: начисленное сразу — «за весь месяц»; ровно по плану — без слов");
  // товар: 16 из 58 млн выручки против плановых 30 % — 16 / 17,4 = −8 %: в пределах; налог 4 % при плане 4 %
  eq([R_(f, "cogs").shares!.plan, Math.round(R_(f, "cogs").shares!.fact * 1e4), R_(f, "cogs").diff, R_(f, "cogs").tone, R_(f, "cogs").why, R_(f, "cogs").planToday], [0.3, Math.round((x.goods / x.rev) * 1e4), x.goods - 17400000, null, "в пределах 10 %", null], "товар сравнивается долей от выручки");
  eq([R_(f, "turnover").diff, R_(f, "turnover").tone, R_(f, "turnover").shares], [0, null, { plan: 0.04, fact: 0.04 }], "налог с оборота: доля та же — отклонения нет");
  // по статье ещё нет ни одной записи — без цвета: это не экономия (на карго и ремонт декабря — только план)
  const q = PF([SALES, ...PAYS, fin(REP5), plan({ [M]: 200000000 }), sale("2026-12-10", "Премиум", 1000000, { cost: 400000 }), ent("2026-12-10", "Премиум", "Такси", 100000), ent("2026-12-10", "Премиум", "Реклама", 500000)]);
  eq([R_(q, "cargo").fact, R_(q, "cargo").tone, R_(q, "transport").tone], [0, null, "plus"], "идущий месяц: статья без записей — без цвета");
  eq((["cargo", "ads"] as const).map((k) => [R_(q, k).diff, R_(q, k).pct, R_(q, k).tone, R_(q, k).why]), [[null, null, null, "ещё не было"], [null, null, null, "почти не было"]], "идущий месяц: записей нет или почти нет — слова вместо «−100 %»");
  // товар 40 % выручки при плане 30 % — минус, хотя в сумах до плана далеко (выручка сильно ниже плана)
  eq([R_(q, "cogs").fact! < R_(q, "cogs").plan!, R_(q, "cogs").tone, R_(q, "cogs").diff], [true, "minus", 100000], "товар: ложной экономии при провале выручки нет");
  // платёж в группе делает строку разовой, но перерасход против полного плана месяца виден сразу: план хозрасходов 3 млн; уборка 0,5 + ремонт 30 = 30,5 — в 10,2 раза
  const hs = (a: number) => R_(PF([SALES, ...PAYS, pay("Уборка", { cat: "other", amount: 500000, point: "Премиум" }), fin(REP5), plan({ [M]: 200000000 }), sale("2026-12-10", "Премиум", 1000000, { cost: 300000 }), ent("2026-12-10", "Премиум", "Ремонт", a)]), "house");
  eq([hs(30000000)].map((r) => [r.fact, r.once, r.planToday, r.diff, Math.round(r.times! * 10) / 10, r.tone, r.why]), [[30500000, true, null, 27500000, 10.2, "minus", undefined]], "разовая строка: перерасход больше 10 % полного плана — «минус»");
  // 0,5 + 2,8 = 3,3 — ровно +10 %, ещё без цвета; + 1 сум — «минус»; 0,5 + 0,5 = 1 млн — экономию до конца месяца не красим
  eq([hs(2800000), hs(2800001), hs(500000)].map((r) => [r.diff, r.tone, r.why]), [[300000, null, "за весь месяц"], [300001, "minus", undefined], [-2000000, null, "за весь месяц"]], "разовая строка: порог 10 % и экономия");
  // тот же месяц закрыт: план целиком, цвет у всех строк
  const p = PF(MONTH, M, "2027-01-15");
  eq([p.live, p.share, R_(p, "ads").planToday, R_(p, "ads").diff, R_(p, "ads").tone, R_(p, "rent").diff, R_(p, "rent").tone, R_(p, "rev").tone, p.rest], [false, 1, null, -3500000, "plus", 0, null, "minus", 0], "закрытый месяц: от полного плана; аренда ровно по плану");
  ok(p.table.every((r) => !r.diff || !!r.tone || !!r.why) && p.opex.forecast === null && p.opex.diff === p.opex.fact! - p.opex.plan!, "закрытый месяц: итоги — по факту, причина у строк без цвета");
  // первый день месяца — воскресенье: доля 0
  const s0 = [SALES, ...PAYS, fin({ "2026-10": rep(4000000) }), plan({ "2026-11": 90000000 }), sale("2026-11-01", "Премиум", 1000000, { cost: 1 }), ent("2026-11-01", "Премиум", "Такси", 50000)], z = PF(s0, "2026-11", "2026-11-01");
  eq([z.share, R_(z, "transport").planToday, R_(z, "transport").pct, R_(z, "transport").tone, z.rest], [0, 0, null, null, 0], "доля месяца 0: ни процента, ни цвета");
  // план на сегодня ещё 0, а такси уже 2 млн при плане месяца 1 млн — перерасход против полного плана
  const z2 = R_(PF([...s0, ent("2026-11-01", "Премиум", "Такси", 1950000)], "2026-11", "2026-11-01"), "transport");
  eq([z2.planToday, z2.diff, z2.pct, z2.tone, z2.why], [0, 1000000, 1, "minus", undefined], "доля месяца 0: перерасход полного плана виден");
  // нет продаж: план есть, факта нет, деньги видны
  const e0 = PF([SALES, ...PAYS, fin(REP5), plan({ [M]: 200000000 }), ent("2026-12-02", "Премиум", "Такси", 300000)]);
  eq([e0.mode, e0.opex.fact, e0.profit.fact, R_(e0, "ads").fact, e0.opex.plan, R_(e0, "transport").paid], ["none", null, null, null, 37500000, 300000], "месяц без продаж: план есть, факта нет");
  eq([planFact(c, "2027-01", T), planFact(c, "2026-08", T)], [null, null], "будущий месяц и раньше сентября — нет");
}
{
  // бонус KPI и работа мастера: 2 пары линз в чеке без оправы у продавца со строкой зарплаты
  const J = "2027-01", TJ = "2027-01-20";
  const rows: Row[] = [SALES, fin({ "2026-12": rep(4000000) }), plan({ [J]: 100000000 }),
    pay("Продавец В", { cat: "salary", amount: 3000000, point: "Премиум", src: "cash" }), pay("Мастер", { cat: "salary", amount: 4000000, point: "Премиум", src: "cash" }),
    set("kpi", { points: { "Премиум": "shared" }, planBonus: 0, shifts: {}, sellers: [{ sid: "s1", point: "Премиум", from: "2026-12-01", to: null, pay: "Продавец В" }] }),
    set("master", { scale: [{ to: null, a: 50000 }], points: { "Премиум": true }, from: "2026-12-01", workers: [{ pay: "Мастер", point: "Премиум", from: null, to: null }], skip: [], force: [] }),
    sale("2026-12-10", "Премиум", 900000, { cat: "Очковые линзы", product: "Линзы", check: "1", qty: 1, cost: 300000 }), sale("2027-01-11", "Премиум", 900000, { cat: "Очковые линзы", product: "Линзы", check: "7", qty: 1, cost: 300000 }), sale("2027-01-12", "Премиум", 800000, { cat: "Очковые линзы", product: "Линзы", check: "8", qty: 1, cost: 300000 })];
  const f = PF(rows, J, TJ), cur = must(finMonth(makeCtx(toData(rows)), J, TJ)).pl.month!.cur, it = (p: string) => R_(f, "salary").items.filter((i) => i.part === p).reduce((a, i) => a + i.a, 0);
  ok(cur.bonus > 0 && cur.master === 100000, "бонус и мастер начислены");
  eq([it("оклады"), it("бонусы"), it("мастер"), R_(f, "salary").fact, f.rest], [7000000, cur.bonus, 100000, 7000000 + cur.bonus + 100000, 0], "бонусы и мастер — в строке зарплат, сумма сходится");
  // план: оклады 7 млн + 3,5 % × 100 млн + мастер (в декабре одна пара — 50 000)
  eq(R_(f, "salary").parts.map((x) => x.a), [7000000, 3500000, 50000], "план зарплат: оклады, бонусы, мастер — среднее прошлых месяцев");
}

// ---------- факт: месяц с отчётом ----------
{
  const N = "2026-11", rows = (h: Rep, x: Row[] = []) => [SALES, ...PAYS, fin({ "2026-08": rep(4000000), [N]: h }), plan({ [N]: 90000000 }), sale("2026-11-10", "Премиум", 1000000, { cost: 400000 }), ...x];
  const f = PF(rows(rep(9000000)), N);
  eq([f.mode, PF_OP.map((k) => R_(f, k).fact), f.opex.fact, f.rest], ["hist", [10000000, 20000000, 9000000, 1000000, 2000000, 3000000, 4000000, 1000000, 500000], 50500000, 0], "отчёт: статьи по строкам");
  eq([R_(f, "rev").fact, R_(f, "cogs").fact, R_(f, "mgr").fact, f.profit.fact, f.before.fact, f.rows.some((r) => r.key === "gap")], [100000000, 30000000, 3000000, 12500000, 15500000, false], "отчёт: прибыль = собственнику отчёта, до менеджера — плюс его выплата");
  // ноябрь: «Платежи» действуют (строки зарплаты без даты начала) — план из них; строки начинаются с декабря — нынешние платежи прошлый месяц не описывают
  const from12 = (l: Row[]) => l.map((r) => (r.col === "payments" && r.data && (r.data as { cat?: string }).cat === "salary" && (r.data as { point?: string }).point !== "Общее" ? { ...r, data: { ...(r.data as object), from: "2026-12" } } : r)) as Row[];
  const crd = { credit: { body: 0, interest: 5000000, inOpex: false } }, pr = [...from12(rows(rep(9000000))), fin({ "2026-09": rep(4000000, crd), "2026-10": rep(6000000), [N]: rep(9000000) })];
  const a = PF(pr, N), b0 = PF([...from12(rows(rep(9000000))), fin({ [N]: rep(9000000) })], N);
  eq([f.payPlan, R_(f, "rent").plan, a.payPlan, R_(a, "salary").plan, R_(a, "rent").plan, R_(a, "service").plan, R_(a, "credit").plan], [true, 7000000, false, 10000000, 20000000, 2000000, 5000000], "прошлый месяц без зарплат по сотрудникам: оклады, аренда, сервисы и кредит — среднее по отчётам");
  eq([R_(a, "rent").tone, R_(a, "rent").diff, R_(a, "credit").avg!.map((x) => x.M)], [null, 0, ["2026-09"]], "прошлый месяц: аренда без ложных сотен процентов; кредит — из отчётов, где он есть");
  eq([b0.payPlan, plans(b0), b0.table.every((r) => r.key === "rev" || (r.plan == null && r.tone == null))], [false, PF_OP.map(() => null), true], "прошлый месяц без предыдущих отчётов: прочерки без цвета");
  eq(PF(from12([...rows(rep(9000000)), sale("2026-12-10", "Премиум", 1000000)])).payPlan, true, "первый месяц зарплат по сотрудникам — план из «Платежей»");
  // кредита нет ни в отчётах, ни в «Платежах» — 0; платёж есть, а в отчётах его не было — прочерк
  const nc = (l: Row[]) => PF([...l, fin({ "2026-09": rep(4000000), [N]: rep(9000000) })], N), p12 = from12(rows(rep(9000000)));
  eq([nc(p12.filter((r) => r.id !== "Кредит")), nc(p12)].map((f) => [f.payPlan, R_(f, "credit").plan, R_(f, "credit").note, f.before.plan != null]), [[false, 0, PF_NO_CREDIT, true], [false, null, undefined, false]], "прошлый месяц: кредита нет нигде — план 0");
  // убыток вместо плановой прибыли. Факт: 40 − 30 − 50,5 − 4 = −44,5. План: выручка 90, товар 27, налог 3,6, кредит 6, расходы 6 + 3,15 + 7 + 4 + 1 + 2 + 3 + 4 + 1 + 0,5 = 31,65 → 21,75
  const ls = PF(rows(rep(9000000, { rev: 40000000, owner: -47500000 })), N).before;
  eq([ls.fact, ls.plan, ls.diff, ls.pct, ls.times, ls.tone, ls.why], [-44500000, 21750000, -66250000, null, null, "minus", undefined], "убыток при плановой прибыли — «минус», только разница");
  // проценты внутри расходов: статья без слова «кредит» находится по сумме и помечается
  const cr6 = { credit: { body: 0, interest: 6000000, inOpex: true } }, s1 = PF(rows(rep(0, cr6, [["Реклама", 4000000], ["Банку по договору", 6000000]])), N), s2 = PF(rows(rep(0, cr6, [["Реклама", 6000000], ["Проценты", 6000000]])), N);
  eq([R_(s1, "credit").items.map((i) => [i.n, i.a, /по совпадению суммы/.test(i.s || "")]), R_(s2, "credit").items.map((i) => [i.n, /по совпадению суммы/.test(i.s || "")]), R_(s2, "ads").fact], [[["Банку по договору", 6000000, true]], [["Проценты", false]], 6000000], "проценты: статья, найденная по сумме, помечена; слово важнее суммы");
  // итог отчёта на 150 000 меньше суммы строк, статей на 100 000 меньше расходов
  const b = rep(9000000), g = PF(rows({ ...b, opex: 50600000, owner: 12500000 - 250000 }), N);
  eq([g.profit.fact, R_(g, "gap").fact, g.rest, g.opex.fact], [12250000, -150000, 100000, 50600000], "отчёт не сходится: разница отдельной строкой, в «Прочее» не спрятана");
  // отчёт без статей: расходы одной строкой
  const o = PF(rows({ ...b, opexArts: undefined }), N);
  eq([R_(o, "noarts").fact, PF_OP.map((k) => R_(o, k).fact), o.opex.fact, o.profit.fact, o.rest], [50500000, PF_OP.map(() => null), 50500000, 12500000, 0], "отчёт без статей: одной строкой");
  // имя сотрудника в статье отчёта узнаётся по словам платежа
  eq(R_(PF(rows(rep(0, {}, [["Вымыслову", 700000], ["Реклама", 100000]])), N), "salary").fact, 700000, "отчёт: статья с именем — зарплата по словам платежа");
  // extra в месяце с отчётом не берётся ни в отчёте, ни в деньгах
  const ex = [...rows(b), fin({ [N]: b }, { extra: { [N]: [{ n: "Интернет", a: 999 }] } }), ent("2026-11-05", "Премиум", "Такси", 5000)];
  eq([PF(ex, N).opex.paid, PF(ex, N).paidRest], [5000, 0], "отчёт: extra в деньги не входит");
}

// ---------- демо: сходимость во всех месяцах ----------
{
  const rows = [...demoRows(), ...anDemo(), ...payDemo(), ...planDemo(), ...salesDemo(), ...demoMaster()], full = [...rows, ...demoPlanFact(rows)];
  for (const [w, l, t] of [["без отчётов demoPlanFact", rows, undefined], ["полное", full, undefined], ["конец месяца", full, "2026-11-30"]] as [string, Row[], string | undefined][]) {
    const c = makeCtx(toData(l));
    for (const m of finMonths(c, t)) {
      const f = must(planFact(c, m, t)), art = must(finMonth(c, m, t)).pl.hist?.artsDiff || 0;
      ok(Math.abs(f.rest + art) <= HIST_TOL, `демо (${w}) ${m}: сумма строк = расходы P&L`);
      if (f.paidRest != null) ok(Math.abs(f.paidRest) <= HIST_TOL, `демо (${w}) ${m}: сумма строк = расходы «по деньгам»`);
      if (f.opex.fact != null) {
        const v = (k: PfRowKey) => f.rows.find((r) => r.key === k)?.fact || 0;
        ok(Math.abs(v("rev") - v("cogs") - f.opex.fact - v("turnover") - v("credit") - v("mgr") + v("gap") - f.profit.fact!) <= HIST_TOL && f.before.fact! - v("mgr") === f.profit.fact, `демо (${w}) ${m}: прибыль = выручка − строки`);
      }
    }
  }
  const f = must(planFact(makeCtx(toData(full)), "2026-11"));
  ok(f.base.length === 3 && f.before.plan != null && f.ownN === 1, "демо: три отчёта, план прибыли, одна своя сумма");
}

// ---------- №71: выручка на сотрудника ----------
{
  const sal = (id: string, point: string, x: Record<string, unknown> = {}) => pay(id, { cat: "salary", amount: 1000000, point, src: "cash", from: "2026-12", ...x });
  const S: Row[] = [
    set("sales", { points: PTS, closed: { "Яшнабад": "2026-12-10" } }),
    sal("a1", "Премиум"), sal("a2", "Премиум"), sal("a3", "Премиум", { from: "2027-01" }), sal("a4", "Премиум", { on: false }), sal("a5", "Премиум", { kind: "plan", date: "2026-12-20" }), sal("a6", "Общее"), sal("a7", ""),
    sal("y1", "Яшнабад", { to: "2026-12" }), sal("s1", "Сергели", { to: "2026-12" }), sal("s2", "Сергели"),
    set("kpi", { points: { "Премиум": "shared" }, sellers: [{ sid: "k1", point: "Премиум", from: "2026-12-01", to: "2026-12-15" }, { sid: "k2", point: "Премиум", from: "2026-12-16", to: null }] }),
    sale("2026-11-20", "Премиум", 9000000), sale("2026-12-05", "Премиум", 6000000), sale("2026-12-20", "Премиум", 4000000), sale("2026-12-20", "Премиум", 777000, { cat: "Погашения долгов", product: "Погашение долга Оправа (продажа 01.11)" }),
    sale("2027-01-10", "Премиум", 20000000), sale("2026-12-05", "Яшнабад", 3100000), sale("2026-12-06", "Сергели", 8000000), sale("2026-12-07", "C1", 5000000),
  ];
  const c = makeCtx(toData(S)), T2 = "2027-02-10", H = (a: string, b: string, t = T2, pts = PTS) => perHead(c, a, b, pts, t), at = (h: ReturnType<typeof perHead>, p: string) => must(h.rows.find((r) => r.p === p));
  const dec = H("2026-12-01", "2026-12-31"), p = at(dec, "Премиум");
  // Премиум: сотрудников 2 (выключенный, разовый, январский и «Общее» — нет), продавцов по KPI — двое, но сменили друг друга: по дням один
  eq([p.rev, p.staff, p.sellers, p.perStaff, p.perSeller], [10000000, 2, 1, 5000000, 10000000], "декабрь: без погашения долга, выключенных и «Общего»");
  // за полный месяц без приходов, уходов и переходов (и без флагов head) «на продавца» = №65
  const S65 = [...S, set("kpi", { points: { "Премиум": "shared" }, sellers: [{ sid: "k1", point: "Премиум", from: "2026-12-01", to: null }, { sid: "k2", point: "Премиум", from: null, to: null }] })], c65 = makeCtx(toData(S65)), dec65 = perHead(c65, "2026-12-01", "2026-12-31", PTS, T2);
  const f65 = must(finMonth(c65, "2026-12", T2)).pay!;
  for (const r of f65.rows) if (r.p !== "Общее" && r.rev) eq(at(dec65, r.p).perSeller, r.revPer, `декабрь ${r.p}: на продавца = №65`);
  eq([dec65.moved, dec.moved], [false, false], "смена продавцов на одной точке — не переход между точками");
  // закрытая точка: 10 дней работы, одна строка зарплаты
  eq([at(dec, "Яшнабад").staff, at(dec, "Яшнабад").perStaff, at(dec, "Яшнабад").closed], [1, 3100000, "2026-12-10"], "закрытая точка — до даты закрытия");
  // C1: выручка есть, людей нет — прочерк и не в сети
  eq([at(dec, "C1").perStaff, at(dec, "C1").perSeller, dec.net.skipped], [null, null, ["C1"]], "точка без сотрудников: прочерк, не деление на ноль");
  // сеть: (2 × 31 + 1 × 10 + 2 × 31) / 31 = 4,3226 чел.; выручка 10 + 3,1 + 8 = 21,1 млн → 134/31: 21 100 000 × 31 / 134 = 4 881 343
  eq([Math.round(dec.net.staff * 1e4), dec.net.perStaff], [43226, 4881343], "сеть: средний штат по дням, без точки без людей");
  // внутри месяца
  const w1 = H("2026-12-01", "2026-12-10"), w2 = H("2026-12-18", "2026-12-31");
  eq([at(w1, "Премиум").rev, at(w1, "Премиум").perStaff, at(w1, "Премиум").sellers, at(w2, "Премиум").sellers, w2.rows.some((r) => r.p === "Яшнабад")], [6000000, 3000000, 1, 1, false], "часть месяца: продавцы — кто числился в эти дни; закрытой точки нет");
  // два месяца: Премиум 2 чел. в декабре и 3 в январе — в среднем по дням 2,5; выручка 30 млн → 12 млн; Сергели 2 и 1 → 1,5
  const two = H("2026-12-01", "2027-01-31");
  eq([at(two, "Премиум").staff, at(two, "Премиум").rev, at(two, "Премиум").perStaff, at(two, "Сергели").staff], [2.5, 30000000, 12000000, 1.5], "два месяца: пришёл и ушёл — средний штат по дням");
  // до декабря 2026 и пересечение границы
  eq([H("2026-11-01", "2026-11-30").state, H("2026-11-01", "2026-11-30").net.perStaff], ["before", null], "период до декабря 2026 — прочерк");
  const x = H("2026-11-15", "2026-12-31"); eq([x.clipped, x.from, at(x, "Премиум").rev], [true, "2026-12-01", 10000000], "период через границу: только месяцы с данными, ноябрьская выручка не входит");
  // будущее обрезается по сегодня
  const n1 = H("2026-12-01", "2026-12-31", "2026-12-10"); eq([n1.to, at(n1, "Премиум").rev, at(n1, "Премиум").perStaff], ["2026-12-10", 6000000, 3000000], "будущие дни отрезаются по сегодня");
  eq(H("2027-03-01", "2027-03-31").state, "empty", "период целиком в будущем");
  eq([H("2026-12-01", "2026-12-31", T2, ["Сергели"]).rows.map((r) => r.p), H("2026-12-01", "2026-12-31", T2, ["Сергели"]).net.perStaff], [["Сергели"], 4000000], "выбрана одна точка");
  // переход между точками: v1 до 10 декабря на Яшнабаде, потом на Премиуме; строка зарплаты — на Премиуме. Строк зарплаты у Яшнабада нет
  const K = [
    set("sales", { points: PTS, closed: { "Яшнабад": "2026-12-10" } }), sal("b1", "Премиум"), sal("b2", "Премиум"), sal("b3", "Премиум"), sal("s2", "Сергели"),
    set("kpi", { points: { "Премиум": "shared", "Яшнабад": "shared" }, sellers: [{ sid: "v1", pay: "b1", point: "Премиум", from: "2026-12-11", to: null, extra: [{ point: "Яшнабад", from: "2026-12-01", to: "2026-12-10" }] }, { sid: "v2", pay: "b2", point: "Премиум", from: "2026-12-01", to: null }] }),
    sale("2026-12-05", "Премиум", 6200000), sale("2026-12-05", "Яшнабад", 3000000), sale("2026-12-06", "Сергели", 8000000),
  ];
  const kc = (l: Row[]) => perHead(makeCtx(toData(l)), "2026-12-01", "2026-12-31", PTS, T2), k = kc(K), r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  // Премиум: продавцов (31 + 21) / 31 = 1,6774, с третьим сотрудником 2,6774; Яшнабад: 1 продавец — он же 1 человек; сеть: 3 + 1 (Сергели) = 4, никто не посчитан дважды
  eq([r4(at(k, "Премиум").sellers), r4(at(k, "Премиум").staff), at(k, "Яшнабад").sellers, at(k, "Яшнабад").staff, at(k, "Яшнабад").perStaff, r4(k.net.staff), r4(k.net.sellers), k.moved, k.net.skipped], [1.6774, 2.6774, 1, 1, 3000000, 4, 3, true, []], "переход между точками: по дням, без двойного счёта; у закрытой точки люди = продавцы");
  // пометка о переходах — только когда выбрана точка, которую переход затронул, и только если он внутри периода
  const mv = (pts: string[], a = "2026-12-01") => perHead(makeCtx(toData(K)), a, "2026-12-31", pts, T2).moved;
  eq([mv(["Премиум"]), mv(["Яшнабад"]), mv(["Сергели"]), mv(["Сергели", "C1"]), mv(PTS, "2026-12-11")], [true, true, false, false, false], "переход: пометка только у затронутых точек");
  // смена продавца внутри месяца, период — часть месяца. Премиум: w1 до 20.12, w2 с 24.12 (у обоих строка зарплаты), мастер и оптометрист; на Сергели KPI нет вовсе
  const W = [
    set("sales", { points: PTS }), sal("w1", "Премиум"), sal("w2", "Премиум"), sal("wm", "Премиум"), sal("wo", "Премиум"), sal("ws", "Сергели"),
    set("kpi", { points: { "Премиум": "shared" }, sellers: [{ sid: "u1", pay: "w1", point: "Премиум", from: "2026-12-01", to: "2026-12-20" }, { sid: "u2", pay: "w2", point: "Премиум", from: "2026-12-24", to: null }] }),
    sale("2026-12-05", "Премиум", 6000000), sale("2026-12-22", "Премиум", 3000000), sale("2026-12-28", "Премиум", 9000000), sale("2026-12-22", "Сергели", 1000000),
  ], wc = (a: string, b: string, pt = "Премиум") => { const r = at(perHead(makeCtx(toData(W)), a, b, PTS, T2), pt); return [r4(r.staff), r4(r.sellers), r.perStaff, r.perSeller]; };
  // 1–20: w1 + мастер + оптометрист = 3 (не 4: w2 ещё не работал); 24–31: w2 + двое = 3 (не 4: w1 уже ушёл)
  eq([wc("2026-12-01", "2026-12-20"), wc("2026-12-24", "2026-12-31")], [[3, 1, 2000000, 6000000], [3, 1, 3000000, 9000000]], "часть месяца: ушедший до периода и пришедший после — не лишние сотрудники");
  // 21–23: продавца нет — остаются двое сотрудников, продавцами они не становятся (KPI у точки в этом месяце есть)
  eq([wc("2026-12-21", "2026-12-23"), wc("2026-12-21", "2026-12-23", "Сергели")], [[2, 0, 1500000, null], [1, 1, 1000000, 1000000]], "дни без продавца KPI: мастер и оптометрист — не продавцы; точка без KPI — продавцы по строкам зарплаты");
  // весь месяц: продавцы (20 + 8) / 31 = 0,9032, сотрудники 2,9032; 18 млн × 31 / 90 = 6 200 000; 18 млн × 31 / 28 = 19 928 571
  eq(wc("2026-12-01", "2026-12-31"), [2.9032, 0.9032, 6200000, 19928571], "весь месяц: смена продавца по дням");
  ok(k.rows.every((r) => r.staff >= r.sellers) && dec.rows.every((r) => r.staff >= r.sellers), "людей не меньше, чем продавцов");
  // head: false — ни сотрудник, ни продавец; на №65 флаг не влияет
  const flag = (id: string) => K.map((r) => (r.id === id ? { ...r, data: { ...(r.data as object), head: false } } : r)) as Row[], n3 = kc(flag("b3")), n2 = kc(flag("b2")), ns = kc(flag("s2"));
  eq([r4(at(n3, "Премиум").staff), r4(at(n3, "Премиум").sellers), r4(at(n2, "Премиум").staff), r4(at(n2, "Премиум").sellers), at(ns, "Сергели").perStaff, ns.net.skipped], [1.6774, 1.6774, 1.6774, 0.6774, null, ["Сергели"]], "head: false — строка не считается ни сотрудником, ни продавцом");
  eq(must(finMonth(makeCtx(toData(flag("b2"))), "2026-12", T2)).pay, must(finMonth(makeCtx(toData(K)), "2026-12", T2)).pay, "head: false на №65 не влияет");
}

// ---------- себестоимость: выручка отчёта округляется в 0 ----------
{
  const tiny = rep(1000000, { rev: 0.4, cogs: 7000000 });
  const cg = (hist: Record<string, Rep>) => R_(PF([SALES, fin(hist), plan({ [M]: 90000000 })]), "cogs");
  eq([cg({ "2026-10": rep(1000000), "2026-11": tiny }).plan, cg({ "2026-10": rep(1000000), "2026-11": tiny }).note], [27000000, "30 % плановой выручки, как в отчётах"], "отчёт без выручки в долю себестоимости не берётся");
  eq(cg({ "2026-11": tiny }).plan, 7000000, "только такой отчёт: среднее в сумах, без деления на ноль");
}

// ---------- номера показателей ----------
eq([FIN_ALL, ALL_IDS.includes(70), ALL_IDS.includes(71), new Set(ALL_IDS).size === ALL_IDS.length], [[...FIN_IDS, 70], true, true, true], "номера 70 и 71 в списке показателей, без повторов");

console.log(bad ? `FAIL ${bad} из ${n}` : `План-факт: совпало ${n} из ${n}`);
process.exit(bad ? 1 : 0);
