// Группа «Финансы» в «Аналитике» (показатели 60–68): P&L месяца, движение денег, экономика чека, выход в ноль, кассовый разрыв,
// зарплаты в выручке, долги покупателей, наши долги, окупаемость вложений. Чистые функции без React; «сегодня» передаётся снаружи.
// Формулы не повторяются: прибыль «по деньгам» — ownerProfit (№59), пороги и статьи — beMonthOf («План»), бонусы — kpiMonthOf,
// касса — compute/recFor/cashState («Касса»), прогноз — forecast («Платежи»), долги — debtsOf («Продажи») и debtOf/debtTotals («Платежи»).
// buildAnalytics эту группу не строит (сверка parity показателей 1–59 не меняется): экран считает finMonth отдельно.
// Все суммы — целые сумы. Шаги лесенок — формат WaterfallC: start/total — уровень, minus — изменение со знаком (расход < 0, приход > 0).
import type { Data, Entry, PayItem } from "../../lib/types";
import { checkKey, payOf, type Ctx, type S } from "./cost";
import { ownerProfit } from "./logic";
import { FIN_MOVE } from "./finWords";
import { BE_ARTS, beDaySkipWord, beMonthOf, beRates, beCfgOf, dayArt, type BeMonth, type BeStatus } from "../plan/beLogic";
import { plCalc, planEnv, plPoints, monthEnd } from "../plan/logic";
import { kpiCfgOf, kpiMonthOf, periodsOf, type KpiMonth } from "../pay/kpiLogic";
import { addM, debtOf, debtTotals, dueOf, inRange, isOn, list, matcher, todayTash, type DebtLine } from "../pay/logic";
import { forecast, startBalances } from "../pay/forecast";
import { cashState, compute, recFor, reserve, val } from "../kassa/logic";
import { repDocs } from "../report/logic";
import { debtsOf, isRepay } from "../sales/debts";
import type { SaleX } from "../sales/logic";

/** первый месяц группы (решение владельца: с сентября 2026) */
export const FIN_FROM = "2026-09";
/** показатели группы «Финансы»: в общую настройку settings/analytics3.off не пишутся */
export const FIN_IDS = [60, 61, 62, 63, 64, 65, 66, 67, 68];

const R = Math.round;
const round1 = (x: number) => Math.round(x * 10) / 10;

/** месяцы переключателя: с FIN_FROM по текущий месяц Ташкента включительно (будущих нет) */
export function finMonths(_c?: Ctx | null, today = todayTash()): string[] {
  const out: string[] = [], cm = today.slice(0, 7);
  for (let m = FIN_FROM; m <= cm && out.length < 240; m = addM(m, 1)) out.push(m);
  return out;
}

// ---------- типы результата ----------
export interface FinStep { label: string; value: number; type: "start" | "minus" | "total" }
/** №60 «по деньгам»: ровно ownerProfit (№59) — owner совпадает с «Прибылью собственнику» */
export interface FinPLMoney {
  rev: number; goods: number; gp: number; op: number; tax: number; credit: number; mgr: number; before: number; owner: number;
  /** справочно: налог с оборота по выписке, вложения, закупки товара из расходов, покрытие себестоимостью (0–1) */
  taxPaid: number; inv: number; bought: number; cover: number;
  top: { n: string; a: number; d: string; f: string }[];
  steps: FinStep[];
}
/** №60 «по месяцу» (одна колонка): выручка без погашений долгов − товар − платежи точек − расходы дня (факт) − общие − прочие расходы
 *  Кассы с точкой «Общее» (не подхваченные платежами) − налог − бонусы = до кредита; − кредит − менеджеру = чистая */
export interface FinPLCol {
  rev: number; goods: number; gp: number; fixed: number; day: number; common: number; other: number; tax: number; bonus: number;
  before: number; credit: number; mgr: number; net: number; steps: FinStep[];
}
export interface FinPLMonth {
  cur: FinPLCol;
  /** идущий месяц: выручка по прогнозу «Плана», товар/налог/бонусы — пропорционально выручке; расходы дня и прочие — до конца месяца
   *  по доле прошедших рабочих дней; платежи, общие и кредит — те же (за весь месяц) */
  fc: FinPLCol | null;
  /** погашения долгов месяца — в выручку «по месяцу» не входят */
  repaid: number;
  /** статьи: платежи точек по статьям (сумма по точкам), расходы дня (факт), общие расходы сети по статьям */
  arts: { key: string; name: string; a: number }[];
  commonArts: { key: string; name: string; a: number }[];
  cover: number;
  /** «Окупаемость» не настроена и платежей нет: постоянные расходы и кредит = 0 */
  noBe: boolean;
}
export interface FinPL { live: boolean; money: FinPLMoney | null; month: FinPLMonth | null }

/** №61 движение денег: касса (как «Касса»), резерв, счёт (по выписке) */
export interface FinCash {
  kassa: {
    /** «Остаток кассы за прошлый месяц» (запись прихода); null — записи нет (сентябрь — данных о начале нет) */
    start: number | null;
    /** справочно: конец прошлого месяца по «Кассе» (пересчёт или «должно быть»); null — нет данных */
    prevEnd: number | null;
    cashIn: number; otherIn: number; expenses: number; move: number; toReserve: number;
    /** «должно быть» на конец = start + cashIn + otherIn − expenses − move − toReserve (= compute().expected) */
    expected: number;
    /** по последнему пересчёту месяца (как в «Кассе»); null — пересчёта нет */
    actual: number | null;
    /** actual − expected: излишек (+) или недостача (−); null — пересчёта нет */
    diff: number | null;
    steps: FinStep[];
  };
  reserve: { bal: number; mIn: number; mOut: number };
  bank: {
    start: number | null; end: number | null; from: string | null; to: string | null; days: number;
    /** списания по выписке (все строки bank), из них переводы (межбанк, сдача) */
    out: number; move: number;
    /** поступило на счёт = end − start + out (выводится из выписки, не проверяется); null — нет остатков */
    inn: number | null;
    /** безнал продаж месяца по способам и всего; gap = безнал продаж − поступило: «в пути / комиссия» */
    sales: { term: number; qr: number; trans: number; total: number };
    gap: number | null;
  };
}

/** №62 экономика чека; ставки — те же, что у «Окупаемости» (k = 1 − (товар + налог + бонус) %) */
export interface FinUnitRow {
  checks: number; rev: number; avg: number;
  /** остаётся с чека = avg × k */
  keep: number;
  /** постоянные расходы месяца с долей общих и кредитом (fixed + common + credit) */
  need: number;
  /** чеков за месяц до нуля = ⌈need / keep⌉; в день = need / keep / рабочих дней (до десятых); null — посчитать нельзя */
  perMonth: number | null; perDay: number | null;
  /** факт: чеков в рабочий день (до десятых) */
  factDay: number;
  /** справочно: фактическая маржа (0–1, по себестоимости) и прибыль с чека по ней; null — нет цен покупки */
  margin: number | null; gpCheck: number | null;
}
export interface FinUnit { k: number; rates: { cogs: number; tax: number; bonus: number }; workDays: number; elapsed: number; all: FinUnitRow; pts: Record<string, FinUnitRow>; order: string[] }

/** №63 выход в ноль по точкам (вариант «с кредитом») */
export interface FinBeRow { p: string; need: number; fact: number; forecast: number; st: BeStatus; left: number; over: number; short: number; pct: number; needDay: number }
export interface FinBe { past: boolean; future: boolean; rows: FinBeRow[]; net: FinBeRow }

/** №64 ближайший кассовый разрыв (только текущий месяц: прогноз «Платежей» — до конца месяца) */
export interface FinGap {
  horizon: string; cash0: number; bank0: number; bankDay: string | null;
  /** первый день, когда касса или счёт уходят в минус; pocket — где; v — остаток в этот день */
  first: { d: string; pocket: "cash" | "bank" | "both"; cash: number; bank: number } | null;
  /** первый день, когда касса + счёт вместе в минусе */
  firstTotal: { d: string; v: number } | null;
  minCash: { d: string; v: number }; minBank: { d: string; v: number };
  days: { d: string; cash: number; bank: number }[];
}

/** №65 зарплаты в выручке; последняя строка p «Общее» (если есть) — общие оклады сети и бонусы без точки, rev 0, pct null; total.fot = Σ строк */
export interface FinPayRow { p: string; rev: number; salary: number; bonus: number; fot: number; pct: number | null; n: number; nSrc: "kpi" | "pay" | "none"; revPer: number | null }
export interface FinPay { rows: FinPayRow[]; common: number; total: { rev: number; fot: number; pct: number | null } }

/** №66 долги покупателей на конец месяца (по пометкам продаж; у Сергели пометок нет) */
export interface FinCust { sum: number; n: number; top: { date: string; point: string; product: string; rest: number }[]; newN: number; newSum: number; closedN: number; asOf: string }

/** №67 наши долги на конец месяца (платежи kind debt) */
export interface FinOurs {
  asOf: string; sum: number; noSum: number; noSumNames: string[];
  lines: DebtLine[];
  rows: { id: string; name: string; group?: string; point?: string; total: number; paid: number; left: number | null }[];
}

/** №68 окупаемость вложений точки: вложения = долг учредителю этой точки */
export interface FinBackRow {
  p: string; inv: number; paid: number; left: number;
  /** полные месяцы, по которым средняя (с FIN_FROM, только где точка торговала) */
  n: number; ms: string[];
  /** средняя прибыль точки в месяц до кредита и после кредита; null — полных месяцев нет */
  avg: number | null; avgNet: number | null; credit: number | null;
  /** срок окупаемости всех вложений и оставшегося долга, месяцев (до десятых); null — убыток, нет месяцев или вложений */
  months: number | null; leftMonths: number | null; monthsNet: number | null;
  loss: boolean; few: boolean;
}
export interface FinBack { rows: FinBackRow[]; main: string | null }

export interface FinMonth {
  M: string; today: string; live: boolean; past: boolean;
  pl: FinPL;            // 60
  cash: FinCash;        // 61
  unit: FinUnit | null; // 62
  be: FinBe | null;     // 63
  gap: FinGap | null;   // 64
  pay: FinPay | null;   // 65
  cust: FinCust;        // 66
  ours: FinOurs;        // 67
  back: FinBack;        // 68
}

// ---------- общая часть месяца: прибыль «по месяцу» сети и точек ----------
export interface FinPointPL { p: string; rev: number; goods: number; gp: number; fixed: number; day: number; common: number; tax: number; bonus: number; before: number; credit: number; net: number }
interface Core {
  M: string; be: BeMonth | null; kpi: KpiMonth; pts: string[]; list: S[]; repaid: number; cover: number;
  rev: number; goods: number; gp: number; fixed: number; day: number; common: number; other: number; tax: number; bonus: number; credit: number;
  /** рабочие дни месяца (по «Плану») и прошедшие до сегодня включительно — для прогноза расходов дня */
  work: number; elapsed: number;
  points: Record<string, FinPointPL>; bonusBy: Record<string, number>; salaryBy: Record<string, number>;
  arts: { key: string; name: string; a: number }[]; commonArts: { key: string; name: string; a: number }[];
}

const sumS = (l: S[]) => l.reduce((a, s) => a + (+s.sum || 0), 0);
/** безнал: всё, кроме наличных (как ownerProfit) */
const cashlessOf = (l: S[]) => l.reduce((x, s) => x + Object.entries(payOf(s)).reduce((y, [k, v]) => y + (k === "Наличные" ? 0 : +v || 0), 0), 0);
/** валовая прибыль как в ownerProfit: маржа по продажам с ценой покупки, на остальную выручку — та же маржа */
const gpOf = (c: Ctx, l: S[]) => { const m = c.marginOf(l), rev = sumS(l); return { rev, gp: m.m != null ? m.gross + (rev - m.rev) * m.m : 0, cover: m.cover, m: m.m }; };

/** кто «подхватывает» расход Кассы — как в beMonth (plan/beLogic.ts): слова поиска, источник не р/с, срок в месяце записи */
function catcherOf(d: Data) {
  const cs = list(d).filter((it) => isOn(it) && it.src !== "bank").map((it) => ({ it, has: matcher(it) })).filter((x) => !!x.has);
  return (e: Entry, em: string) => cs.some(({ it, has }) => !!dueOf(it, em) && has!(e.name));
}

const coreCache = new WeakMap<Data, Map<string, Core>>();
function core(c: Ctx, M: string, today: string): Core {
  let mc = coreCache.get(c.d);
  if (!mc) { mc = new Map(); coreCache.set(c.d, mc); }
  const key = M + "|" + today;
  const hit = mc.get(key); if (hit) return hit;
  const d = c.d, b = beMonthOf(d, M, today), be = b.on ? b : null, kpi = kpiMonthOf(d, M, today);
  const pts = be ? be.pts : plPoints(planEnv(d, today), M);
  const all = c.sales.filter((s) => (s.date || "").startsWith(M));
  const lst = all.filter((s) => !isRepay(s as SaleX)), repaid = R(sumS(all.filter((s) => isRepay(s as SaleX))));
  const tp = +(c.finCfg.taxPct || 0), taxOf = (l: S[]) => R((cashlessOf(l) * tp) / 100);
  // бонусы KPI по точкам: линзы — где проданы, надбавка за план — точке продавца; Σ = Σ sellers.total
  const bonusBy: Record<string, number> = {};
  for (const s of Object.values(kpi.sellers)) {
    for (const [p, x] of Object.entries(s.byPoint)) bonusBy[p] = (bonusBy[p] || 0) + x.lens;
    if (s.planBonus && s.point) bonusBy[s.point] = (bonusBy[s.point] || 0) + s.planBonus;
  }
  const catch_ = catcherOf(d), points: Record<string, FinPointPL> = {}, salaryBy: Record<string, number> = {};
  const artSum: Record<string, number> = {};
  for (const p of pts) {
    const bp = be?.points[p], pl = lst.filter((s) => s.point === p), g = gpOf(c, pl);
    const fixed = bp ? bp.arts.filter((a) => a.key !== "day").reduce((x, a) => x + a.value, 0) : 0;
    if (bp) for (const a of bp.arts) if (a.key !== "day") artSum[a.key] = (artSum[a.key] || 0) + a.value;
    salaryBy[p] = bp ? bp.arts.find((a) => a.key === "salary")?.value || 0 : 0;
    const day = dayArt(d, p, [M], catch_).auto;
    const rev = R(g.rev), gp = R(g.gp), common = bp ? bp.common : 0, credit = bp ? bp.credit : 0, tax = taxOf(pl), bonus = R(bonusBy[p] || 0);
    const before = gp - fixed - day - common - tax - bonus;
    points[p] = { p, rev, goods: rev - gp, gp, fixed, day, common, tax, bonus, before, credit, net: before - credit };
  }
  const g = gpOf(c, lst), rev = R(g.rev), gp = R(g.gp);
  const fixed = pts.reduce((x, p) => x + points[p].fixed, 0), day = pts.reduce((x, p) => x + points[p].day, 0);
  const arts = BE_ARTS.filter((a) => a.key !== "day").map((a) => ({ key: a.key as string, name: a.name, a: artSum[a.key] || 0 }));
  arts.push({ key: "day", name: "Расходы дня (факт месяца)", a: day });
  // прочие расходы Кассы с точкой «Общее» (или без точки): то, что «Прибыль собственнику» считает расходами, а платежи не подхватили
  // (те же слова-исключения, что у расходов дня: товар, переводы, кредит, налог, зарплаты, аренда…; резерв входит — это тоже расход)
  let other = 0;
  for (const e of d.entries) {
    const br = String(e.branch || "").trim();
    if ((br && br !== "Общее") || e.type !== "exp" || e.kind === "bc" || !(e.date || "").startsWith(M)) continue;
    if (beDaySkipWord(e.name) || catch_(e, M)) continue;
    other += typeof e.fact === "number" ? e.fact : +(e.amount || 0);
  }
  other = R(other);
  arts.push({ key: "other_common", name: "Прочие расходы (Общее)", a: other });
  const P = plCalc(planEnv(d, today), M), work = P.work.length, elapsed = P.past ? work : P.future ? 0 : P.work.filter((x) => x <= today).length;
  const r: Core = {
    M, be, kpi, pts, list: lst, repaid, cover: g.cover,
    rev, goods: rev - gp, gp, fixed, day, common: be ? be.common.total : 0, other, tax: taxOf(lst), work, elapsed,
    bonus: R(Object.values(kpi.sellers).reduce((x, s) => x + s.total, 0)), credit: be ? be.credit.total : 0,
    points, bonusBy, salaryBy, arts, commonArts: be ? be.common.arts.map((a) => ({ key: a.key as string, name: a.name, a: a.value })) : [],
  };
  mc.set(key, r);
  return r;
}

// ---------- №60 ----------
function plCol(x: { rev: number; goods: number; fixed: number; day: number; common: number; other: number; tax: number; bonus: number; credit: number; mgr: number }): FinPLCol {
  const gp = x.rev - x.goods, before = gp - x.fixed - x.day - x.common - x.other - x.tax - x.bonus, net = before - x.credit - x.mgr;
  const steps: FinStep[] = [
    { label: "Выручка", value: x.rev, type: "start" },
    { label: "Товар", value: -x.goods, type: "minus" },
    { label: "Валовая прибыль", value: gp, type: "total" },
    { label: "Платежи точек", value: -x.fixed, type: "minus" },
    { label: "Расходы дня", value: -x.day, type: "minus" },
    { label: "Общие расходы", value: -x.common, type: "minus" },
    { label: "Прочие расходы (Общее)", value: -x.other, type: "minus" },
    { label: "Налог с оборота", value: -x.tax, type: "minus" },
    { label: "Бонусы продавцам", value: -x.bonus, type: "minus" },
    { label: "До кредита", value: before, type: "total" },
    { label: "Кредит", value: -x.credit, type: "minus" },
  ];
  if (x.mgr) steps.push({ label: "Менеджеру", value: -x.mgr, type: "minus" });
  steps.push({ label: "Чистая прибыль", value: net, type: "total" });
  return { rev: x.rev, goods: x.goods, gp, fixed: x.fixed, day: x.day, common: x.common, other: x.other, tax: x.tax, bonus: x.bonus, before, credit: x.credit, mgr: x.mgr, net, steps };
}

function plOf(c: Ctx, M: string, K: Core, live: boolean): FinPL {
  const o = ownerProfit(c, M);
  let money: FinPLMoney | null = null;
  if (o) {
    const rev = R(o.rev), gp = R(o.gp), credit = R(o.credit), tax = R(o.tax), mgr = o.mgr ? R(o.mgr.a) : 0, owner = R(o.owner);
    // операционные — остатком, чтобы «собственнику» совпало с №59 до сума при любом округлении
    const op = gp - credit - tax - mgr - owner, before = gp - op - credit - tax;
    const steps: FinStep[] = [
      { label: "Выручка", value: rev, type: "start" },
      { label: "Товар", value: -(rev - gp), type: "minus" },
      { label: "Валовая прибыль", value: gp, type: "total" },
      { label: "Расходы", value: -op, type: "minus" },
      { label: "Налог с оборота", value: -tax, type: "minus" },
      { label: "Кредит", value: -credit, type: "minus" },
    ];
    if (o.mgr) steps.push({ label: "До менеджера", value: before, type: "total" }, { label: "Менеджеру", value: -mgr, type: "minus" });
    steps.push({ label: "Собственнику", value: owner, type: "total" });
    money = {
      rev, goods: rev - gp, gp, op, tax, credit, mgr, before, owner, taxPaid: R(o.taxPaid), inv: R(o.inv), bought: R(o.goods), cover: o.cover,
      top: o.top.slice(0, 5).map((x) => ({ n: x.n, a: R(x.a), d: x.d, f: x.f })), steps,
    };
  }
  const has = K.list.length > 0 || K.repaid > 0;
  let month: FinPLMonth | null = null;
  if (has) {
    const mgr = o?.mgr ? R(o.mgr.a) : 0;
    const base = { rev: K.rev, goods: K.goods, fixed: K.fixed, day: K.day, common: K.common, other: K.other, tax: K.tax, bonus: K.bonus, credit: K.credit, mgr };
    let fc: FinPLCol | null = null;
    if (live && K.be && !K.be.future) {
      // прогноз «Плана» — по всем продажам месяца; без погашений: добавляем к выручке остаток прогноза
      const fcRev = K.rev + Math.max(0, R(K.be.net.forecast) - R(K.be.net.fact));
      const pr = (x: number) => (K.rev > 0 ? R((x * fcRev) / K.rev) : 0);
      // расходы дня и прочие — как выручка: факт за прошедшие рабочие дни растягивается на весь месяц
      const wk = (x: number) => (K.elapsed > 0 && K.work > K.elapsed ? R((x * K.work) / K.elapsed) : x);
      fc = plCol({ ...base, rev: fcRev, goods: pr(K.goods), tax: pr(K.tax), bonus: pr(K.bonus), day: wk(K.day), other: wk(K.other) });
    }
    month = { cur: plCol(base), fc, repaid: K.repaid, arts: K.arts, commonArts: K.commonArts, cover: K.cover, noBe: !K.be };
  }
  return { live, money, month };
}

// ---------- №61 ----------
const CARRY = /остаток.*прошл/i;
function cashOf(c: Ctx, M: string): FinCash {
  const d = c.d, K = compute(d, M);
  const carry = K.inc.filter((e) => CARRY.test(String(e.name || "")));
  const start = carry.length ? R(carry.reduce((a, e) => a + val(e), 0)) : null;
  const movers = [...K.op, ...K.oth].filter((e) => FIN_MOVE.test(String(e.name || "")));
  const move = R(movers.reduce((a, e) => a + val(e), 0));
  const cashIn = R(K.bcT), otherIn = R(K.sInc) - (start ?? 0), expenses = R(K.sOp + K.sOth) - move, toReserve = R(K.sRsvMove);
  const expected = (start ?? 0) + cashIn + otherIn - expenses - move - toReserve;
  const rl = recFor(d, M), actual = rl ? R(cashState(d, rl, M).actual) : null;
  let prevEnd: number | null = null;
  if (M > FIN_FROM) {
    const pm = addM(M, -1), Kp = compute(d, pm), rp = recFor(d, pm);
    const any = Kp.days.length || Kp.op.length || Kp.oth.length || Kp.inc.length;
    prevEnd = rp ? R(cashState(d, rp, pm).actual) : any ? R(Kp.expected) : null;
  }
  const steps: FinStep[] = [
    { label: "Начало месяца", value: start ?? 0, type: "start" },
    { label: "Наличные продаж", value: cashIn, type: "minus" },
    { label: "Другие приходы", value: otherIn, type: "minus" },
    { label: "Расходы кассы", value: -expenses, type: "minus" },
    { label: "Сдача и размен", value: -move, type: "minus" },
    { label: "В резерв", value: -toReserve, type: "minus" },
    { label: "Должно быть", value: expected, type: "total" },
  ];
  const rs = reserve(d, M);

  const rep = repDocs(d), days = Object.keys(rep).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x) && x.startsWith(M)).sort();
  const sd = days.find((x) => rep[x].rsStart != null), ed = [...days].reverse().find((x) => rep[x].rsEnd != null);
  const bStart = sd ? R(+(rep[sd].rsStart as number) || 0) : null, bEnd = ed ? R(+(rep[ed].rsEnd as number) || 0) : null;
  let out = 0, bmove = 0;
  for (const day of Object.keys(d.report)) {
    if (!day.startsWith(M)) continue;
    for (const x of d.report[day].bank || []) { const a = +x.a || 0; out += a; if (FIN_MOVE.test(String(x.n || ""))) bmove += a; }
  }
  out = R(out); bmove = R(bmove);
  const inn = bStart != null && bEnd != null ? bEnd - bStart + out : null;
  const sales = { term: 0, qr: 0, trans: 0, total: 0 };
  for (const s of c.sales) {
    if (!(s.date || "").startsWith(M)) continue;
    for (const [k, v] of Object.entries(payOf(s))) { const a = +v || 0; if (k === "Терминал") sales.term += a; else if (k === "QR/Payme") sales.qr += a; else if (k === "Перечисление") sales.trans += a; }
  }
  sales.term = R(sales.term); sales.qr = R(sales.qr); sales.trans = R(sales.trans); sales.total = sales.term + sales.qr + sales.trans;
  return {
    kassa: { start, prevEnd, cashIn, otherIn, expenses, move, toReserve, expected, actual, diff: actual == null ? null : actual - expected, steps },
    reserve: { bal: R(rs.bal), mIn: R(rs.mIn), mOut: R(rs.mOut) },
    bank: { start: bStart, end: bEnd, from: sd || null, to: ed || null, days: days.length, out, move: bmove, inn, sales, gap: inn == null ? null : sales.total - inn },
  };
}

// ---------- №62 ----------
function unitOf(c: Ctx, M: string, today: string, K: Core): FinUnit | null {
  if (!K.list.length) return null;
  const d = c.d, R0 = K.be ? { rates: K.be.rates, k: K.be.k } : beRates(d, beCfgOf(d));
  const P = plCalc(planEnv(d, today), M), workDays = P.work.length;
  const elapsed = P.past ? workDays : Math.max(1, P.work.filter((x) => x <= today).length);
  const row = (l: S[], need: number): FinUnitRow => {
    const by = new Map<string, number>();
    for (const s of l) { const k = checkKey(s); by.set(k, (by.get(k) || 0) + (+s.sum || 0)); }
    const checks = [...by.values()].filter((v) => v > 0).length, rev = R(sumS(l)), avg = checks ? R(rev / checks) : 0;
    const keep = R(avg * R0.k), m = c.marginOf(l).m;
    // нет постоянных расходов (need ≤ 0) — «чеков до нуля» не считаем: экран покажет «—»
    const exact = keep > 0 && need > 0 && K.be ? need / keep : null;
    return {
      checks, rev, avg, keep, need,
      perMonth: exact == null ? null : Math.ceil(exact), perDay: exact == null || !workDays ? null : round1(exact / workDays),
      factDay: round1(checks / elapsed), margin: m, gpCheck: m == null ? null : R(avg * m),
    };
  };
  const pts: Record<string, FinUnitRow> = {}, order: string[] = [];
  for (const p of K.pts) {
    const l = K.list.filter((s) => s.point === p); if (!l.length) continue;
    const bp = K.be?.points[p];
    pts[p] = row(l, bp ? bp.fixed + bp.common + bp.credit : 0); order.push(p);
  }
  const net = K.be ? K.be.net.fixed + K.be.net.common + K.be.net.credit : 0;
  return { k: R0.k, rates: { ...R0.rates }, workDays, elapsed, all: row(K.list, net), pts, order };
}

// ---------- №63 ----------
function beOf(K: Core): FinBe | null {
  const be = K.be; if (!be) return null;
  const mk = (p: string, v: BeMonth["net"]["v"]["full"], fact: number, fc: number): FinBeRow =>
    ({ p, need: R(v.need), fact: R(fact), forecast: R(fc), st: v.st, left: R(v.left), over: R(v.over), short: R(v.short), pct: v.pct, needDay: R(v.needDay) });
  return {
    past: be.past, future: be.future,
    rows: be.pts.map((p) => { const x = be.points[p]; return mk(p, x.v.full, x.fact, x.forecast); }),
    net: mk("Сеть", be.net.v.full, be.net.fact, be.net.forecast),
  };
}

// ---------- №64 ----------
function gapOf(d: Data, M: string, today: string): FinGap | null {
  if (M !== today.slice(0, 7)) return null;
  const st = startBalances(d), f = forecast(d, today, M, st.cash, st.bank, st.bankDay);
  if (!f || !f.days.length) return null;
  const fx = f.days.find((x) => x.cash < 0 || x.bank < 0), ft = f.days.find((x) => x.cash + x.bank < 0);
  return {
    horizon: f.days[f.days.length - 1].d, cash0: f.cash0, bank0: f.bank0, bankDay: f.bankDay,
    first: fx ? { d: fx.d, pocket: fx.cash < 0 && fx.bank < 0 ? "both" : fx.cash < 0 ? "cash" : "bank", cash: fx.cash, bank: fx.bank } : null,
    firstTotal: ft ? { d: ft.d, v: ft.cash + ft.bank } : null,
    minCash: f.minCash, minBank: f.minBank, days: f.days.map((x) => ({ d: x.d, cash: x.cash, bank: x.bank })),
  };
}

// ---------- №65 ----------
function payOfPts(d: Data, M: string, K: Core): FinPay | null {
  if (!K.be && !K.kpi.on) return null;
  const cfg = kpiCfgOf(d), from = M + "-01", to = monthEnd(M);
  const rows: FinPayRow[] = K.pts.map((p) => {
    const x = K.points[p], salary = K.salaryBy[p] || 0, bonus = R(K.bonusBy[p] || 0), fot = salary + bonus;
    let n = cfg ? cfg.sellers.filter((s) => periodsOf(s).some((q) => q.point === p && (!q.from || q.from <= to) && (!q.to || q.to >= from))).length : 0, nSrc: FinPayRow["nSrc"] = n ? "kpi" : "none";
    if (!n) { n = list(d).filter((it: PayItem) => isOn(it) && inRange(it, M) && it.kind === "fixed" && it.cat === "salary" && String(it.point || "").trim() === p).length; if (n) nSrc = "pay"; }
    return { p, rev: x.rev, salary, bonus, fot, pct: x.rev > 0 ? fot / x.rev : null, n, nSrc, revPer: n && x.rev ? R(x.rev / n) : null };
  });
  // «Общее»: оклады общих расходов сети и бонусы KPI не на точках месяца (линзы чужой точки, надбавка без точки) — Σ бонусов строк = Σ sellers.total
  const common = K.be ? K.be.common.arts.find((a) => a.key === "salary")?.value || 0 : 0;
  const rest = K.bonus - rows.reduce((a, r) => a + r.bonus, 0);
  if (common || rest) rows.push({ p: "Общее", rev: 0, salary: common, bonus: rest, fot: common + rest, pct: null, n: 0, nSrc: "none", revPer: null });
  const rev = K.rev, fot = rows.reduce((a, r) => a + r.fot, 0);
  return { rows, common, total: { rev, fot, pct: rev > 0 ? fot / rev : null } };
}

// ---------- №66 ----------
function custOf(c: Ctx, M: string, today: string): FinCust {
  const end = monthEnd(M), asOf = end < today ? end : today;
  const info = debtsOf((c.sales as SaleX[]).filter((s) => (s.date || "") <= end), M + "-01", end);
  const open = info.rows.filter((x) => !x.closedAt), fresh = info.rows.filter((x) => x.date >= M + "-01" && x.date <= end);
  return {
    sum: R(info.openSum), n: info.openCount, asOf,
    top: open.slice().sort((a, b) => a.date.localeCompare(b.date) || b.rest - a.rest).slice(0, 5).map((x) => ({ date: x.date, point: x.point, product: x.product, rest: R(x.rest) })),
    newN: fresh.length, newSum: R(fresh.reduce((a, x) => a + x.debt, 0)), closedN: info.closedCount,
  };
}

// ---------- №67 ----------
/** долги (kind debt) на конец M: платежи, начатые не позже M; ручные погашения (pays) — по дату T */
function debtData(d: Data, M: string, T: string): Data {
  const items: Record<string, PayItem> = {};
  for (const it of list(d)) {
    if (it.kind !== "debt" || (it.from && it.from > M)) continue;
    items[it.id] = it.pays ? { ...it, pays: it.pays.filter((p) => !p.date || p.date <= T) } : it;
  }
  return { ...d, items };
}
function oursOf(d: Data, M: string, today: string): FinOurs {
  const end = monthEnd(M), T = end < today ? end : today, dd = debtData(d, M, T), tt = debtTotals(dd, T);
  const rows: FinOurs["rows"] = [], noSumNames: string[] = [];
  for (const it of list(dd)) {
    if (!isOn(it)) continue;
    const x = debtOf(dd, it, T);
    if (x.left == null) noSumNames.push(it.name);
    const r: FinOurs["rows"][number] = { id: it.id, name: it.name, total: R(x.total), paid: R(x.paid), left: x.left == null ? null : R(x.left) };
    if (it.group) r.group = it.group;
    if (it.point) r.point = it.point;
    rows.push(r);
  }
  rows.sort((a, b) => (b.left ?? -1) - (a.left ?? -1));
  return { asOf: T, sum: R(tt.sum), noSum: tt.noSum, noSumNames, lines: tt.lines.map((l) => ({ ...l, left: R(l.left) })), rows };
}

// ---------- №68 ----------
const isFounder = (it: PayItem) => it.kind === "debt" && (it.src === "founder" || it.group === "founder");
function backOf(c: Ctx, M: string, today: string): FinBack {
  const d = c.d, cm = today.slice(0, 7), end = monthEnd(M), T = end < today ? end : today, dd = debtData(d, M, T);
  const last = M < cm ? M : addM(cm, -1), rows: FinBackRow[] = [];
  for (const p of d.points) {
    const its = list(dd).filter((it) => isOn(it) && isFounder(it) && String(it.point || "").trim() === p);
    if (!its.length) continue;
    let inv = 0, paid = 0, left = 0;
    for (const it of its) { const x = debtOf(dd, it, T); inv += x.total; paid += x.paid; left += x.left ?? Math.max(0, x.total - x.paid); }
    inv = R(inv); paid = R(paid); left = R(left);
    const ms: string[] = []; let sum = 0, sumNet = 0, cr = 0;
    for (let m = FIN_FROM; m <= last; m = addM(m, 1)) {
      const x = core(c, m, today).points[p];
      if (!x || !(x.rev > 0)) continue;
      ms.push(m); sum += x.before; sumNet += x.net; cr += x.credit;
    }
    const n = ms.length, avg = n ? R(sum / n) : null, avgNet = n ? R(sumNet / n) : null, credit = n ? R(cr / n) : null;
    const ok = avg != null && avg > 0 && inv > 0;
    rows.push({
      p, inv, paid, left, n, ms, avg, avgNet, credit,
      months: ok ? round1(inv / avg!) : null, leftMonths: ok ? round1(left / avg!) : null,
      monthsNet: avgNet != null && avgNet > 0 && inv > 0 ? round1(inv / avgNet) : null,
      loss: avg != null && avg <= 0, few: n === 0,
    });
  }
  return { rows, main: rows.some((r) => r.p === "C1") ? "C1" : rows[0]?.p || null };
}

// ---------- месяц целиком ----------
const cache = new WeakMap<Data, Map<string, FinMonth | null>>();
/** все 9 блоков группы «Финансы» за месяц M (null — месяц в будущем или раньше FIN_FROM); кэш на (c.d, M, сегодня) */
export function finMonth(c: Ctx, M: string, today = todayTash()): FinMonth | null {
  let mc = cache.get(c.d);
  if (!mc) { mc = new Map(); cache.set(c.d, mc); }
  const key = M + "|" + today;
  if (mc.has(key)) return mc.get(key)!;
  const cm = today.slice(0, 7);
  let r: FinMonth | null = null;
  if (/^\d{4}-\d\d$/.test(M) && M >= FIN_FROM && M <= cm) {
    const K = core(c, M, today), live = M === cm;
    r = {
      M, today, live, past: M < cm,
      pl: plOf(c, M, K, live), cash: cashOf(c, M), unit: unitOf(c, M, today, K), be: beOf(K), gap: gapOf(c.d, M, today),
      pay: payOfPts(c.d, M, K), cust: custOf(c, M, today), ours: oursOf(c.d, M, today), back: backOf(c, M, today),
    };
  }
  mc.set(key, r);
  return r;
}
