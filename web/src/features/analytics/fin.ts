// Группа «Финансы» в «Аналитике» (показатели 60–69): P&L месяца, движение денег, экономика чека, выход в ноль, кассовый разрыв,
// зарплаты в выручке, долги покупателей, наши долги, окупаемость вложений, рекомендации по данным группы. Чистые функции без React; «сегодня» передаётся снаружи.
// Формулы не повторяются: прибыль «по деньгам» — ownerProfit (№59), пороги и статьи — beMonthOf («План»), бонусы — kpiMonthOf,
// касса — compute/recFor/cashState («Касса»), прогноз — forecast («Платежи»), долги — debtsOf («Продажи») и debtOf/debtTotals («Платежи»).
// buildAnalytics эту группу не строит (сверка parity показателей 1–59 не меняется): экран считает finMonth отдельно.
// Все суммы — целые сумы. Шаги лесенок — формат WaterfallC: start/total — уровень, minus — изменение со знаком (расход < 0, приход > 0).
import type { Data, Entry, PayItem } from "../../lib/types";
import { checkKey, isFrame, isLens, payOf, type Ctx, type FinHist, type S, type TaxBase, taxPctOf } from "./cost";
import { creditSplit, finLines, histOf, ownerProfit, parseRate, rateOk, TAX_BASE_TXT, taxOf } from "./logic";
import { bankKey, entKey, invMatchOf, isMoveCur, mgrWordsOf, type InvMiss } from "./finWords";
import { BE_ARTS, beDaySkipWord, beMonthly, beMonthOf, beRates, beCfgOf, dayArt, dayEntries, type BeMonth, type BeStatus } from "../plan/beLogic";
import { plCalc, planEnv, plPoints, monthEnd } from "../plan/logic";
import { kpiCfgOf, kpiMonthOf, modeOf, periodsOf, shiftSeller, type KpiMonth } from "../pay/kpiLogic";
import { masterByPoint } from "../pay/masterLogic";
import { addM, adjSum, debtOf, debtTotals, dueOf, hitsOf, inRange, isOn, list, markOf, matcher, todayTash, type DebtLine } from "../pay/logic";
import { forecast, startBalances } from "../pay/forecast";
import { cashState, compute, recFor, reserve, val } from "../kassa/logic";
import { repDocs } from "../report/logic";
import { debtsOf, isRepay } from "../sales/debts";
import type { SaleX } from "../sales/logic";
import { addD, fmtM, MONTHS_FULL, pl, wdIdx, WD } from "./util";

/** первый месяц группы (решение владельца: с сентября 2026) */
export const FIN_FROM = "2026-09";
/** показатели группы «Финансы»: в общую настройку settings/analytics3.off не пишутся */
export const FIN_IDS = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69];
/** вся вкладка «Финансы»: группа 60–69 и «План-факт» (№70, analytics/planFact.ts) — видимость и право canFin одни на всех */
export const FIN_ALL = [...FIN_IDS, 70];

// ---------- пороги №62 и №69 (решение владельца 19.12.2026; в настройки не выносим — меняются здесь, с проверкой fin-check) ----------
/** №62: средний чек по дню недели показываем от 5 чеков в такой день за месяц — меньше это случайность, а не закономерность */
export const UNIT_WD_MIN = 5;
/** №62 и №69: сравнение с прошлым месяцем — только если там у точки (у сети — всего) не меньше 10 чеков */
export const UNIT_PREV_MIN = 10;
/** №62 и №69: разница маржи с нормативом — только если ценой покупки покрыто не меньше 60 % выручки: иначе «факт» — догадка */
export const UNIT_COVER_MIN = 0.6;
/** №62: диапазоны чеков, верхняя граница включительно (ровно 300 000 — «до 300 тыс.», ровно 3 000 000 — «1–3 млн») */
export const UNIT_BANDS: { key: string; label: string; max: number }[] = [
  { key: "b1", label: "до 300 тыс.", max: 300000 }, { key: "b2", label: "300 тыс. – 1 млн", max: 1000000 },
  { key: "b3", label: "1–3 млн", max: 3000000 }, { key: "b4", label: "выше 3 млн", max: Infinity },
];
/** №62: чек с задатком, предоплатой, авансом или долгом в названии в состав чека не входит — это часть покупки, а не покупка */
const PART_CHECK = /задат|предоплат|аванс|долг/i;
/** №62: то же по пометке строки — «долг N не записан» (формат блока «Долги», как RE_DEBT в sales/debts.ts), задаток, предоплата */
const PART_NOTE = /долг\s+\d[\d\s\u00a0\u202f]*\s*не\s+записан|задат|предоплат/i;
/** №69: пороги правил */
export const REC = {
  /** 1. доля чеков с линзами у точки ниже сети на 10 п.п. и больше (ровно 10 — срабатывает) */
  lensPP: 10,
  /** 2. средний чек точки ниже сети на 20 % и больше */
  avgPct: 20,
  /** 1–2. у точки за месяц не меньше 10 чеков: на меньшем числе доли и средние скачут */
  minChecks: 10,
  /** 3. не меньше 10 рабочих дней точки в месяце (от её первой продажи): раньше темп ещё не ясен */
  minDays: 10,
  /** 3. серьёзность 3, если сейчас меньше 70 % нужного числа чеков */
  hardShare: 0.7,
  /** 5. маржа по факту ниже норматива на 5 п.п. и больше */
  marginPP: 5,
  /** 6. прочие расходы «Общее» выросли на 30 % и больше, и не меньше чем на 2 000 000 */
  otherPct: 30, otherMin: 2000000,
  /** 7. рабочих дней подряд без чеков; последний проверяемый день — позавчера (вчерашние листы могут быть ещё не внесены) */
  gapDays: 2, lag: 2,
  /** на экран — не больше 12 рекомендаций, текст до 140 знаков */
  max: 12, textMax: 140,
} as const;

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
  /** с 19.12.2026: погашения в выручке; база налога (настройка и применённая) и пометка отката; кредит — только проценты, тело — вне P&L;
   *  поправка себестоимости месяца (cogsAdj) */
  repaid: number; tp: number; taxBase: TaxBase; taxUsed: TaxBase; taxNote: string; creditOn: boolean; creditBody: number; creditNote: string; cogsAdj: number;
  /** справочно: налог с оборота по выписке, вложения, закупки товара из расходов, покрытие себестоимостью (0–1) */
  taxPaid: number; inv: number; bought: number; cover: number;
  /** вложения по списку (с 20.12.2026; суммы по списку, их сумма с Σ invMissing = inv): найдено и убрано из расходов, найдено, но строка — закупка, кредит
   *  или перевод (в расходах её и не было), оплачено учредителем, в списке без строки (с подсказкой near) */
  invKilled: number; invOther: number; invFounder: number; invMissing: InvMiss[];
  top: { n: string; a: number; d: string; f: string }[];
  steps: FinStep[];
}
/** №60 «по месяцу» (одна колонка): выручка без погашений долгов − товар − платежи точек − расходы дня (факт) − общие − прочие расходы
 *  Кассы с точкой «Общее» (не подхваченные платежами) − налог − бонусы − мастеру за работу = до кредита; − кредит − менеджеру = чистая */
export interface FinPLCol {
  rev: number; goods: number; gp: number; fixed: number; day: number; common: number; other: number; tax: number; bonus: number;
  /** мастеру за работу (settings/master, masterByPoint): по точкам продажи, отдельно от окладов и бонусов продавцам */
  master: number;
  before: number; credit: number; mgr: number; net: number; steps: FinStep[];
}
/** «Вне P&L» под лесенкой (только цифры): тело кредита, налог, уплаченный в этом месяце за прошлый (справочно; при базе fact не показывается),
 *  вложения месяца по списку settings/invest, переводы (сдача, размен, межбанк, обналичка) */
export interface FinOutside { body: number; taxPaid: number | null; inv: number; move: number; invKilled: number; invOther: number; invFounder: number; invMissing: InvMiss[] }
/** №60 за закрытый месяц по утверждённому отчёту (settings/finance.hist): лесенка и статьи отчёта, расчёт сайта не показывается */
/** сверка «Отчёт и деньги» (с 20.12.2026): строки P&L по отчёту и по деньгам, разница везде «деньги − отчёт» (у расходов плюс — в деньгах больше) */
export interface FinReconRow { key: "rev" | "goods" | "op" | "tax" | "credit" | "mgr" | "owner"; label: string; rep: number; money: number; diff: number }
export interface FinRecon {
  rows: FinReconRow[];
  /** статьи «из чего разница в расходах» (settings/finance.hist[M].bridge); пусто — списка нет */
  bridge: { n: string; a: number }[];
  /** «прочее» = разница расходов − Σ bridge; null — статей нет или |прочее| ≤ HIST_TOL */
  other: number | null;
  /** разница итога − (разница выручки − разницы расходных строк); 0 — сходится (допуск HIST_TOL) */
  mismatch: number;
}
export interface FinPLHist {
  h: FinHist; steps: FinStep[]; arts: { n: string; a: number }[]; outside: { body: number; inv: number };
  /** сверка с «По деньгам»; null — расчёта «по деньгам» нет (нет продаж) */
  recon: FinRecon | null;
  /** сверка отчёта: artsDiff — Σ статей − расходы (0, если статей нет или сходится); opDiff — операционная прибыль отчёта − (выручка − товар − расходы) */
  artsDiff: number; opDiff: number;
  /** ставка налога с оборота (settings/finance.taxPct) — для подписи «Налог 4 % …» */
  tp: number;
}
export interface FinPLMonth {
  cur: FinPLCol;
  /** идущий месяц: выручка по прогнозу «Плана», товар/налог/бонусы/мастеру за работу — пропорционально выручке; расходы дня и прочие — до конца месяца
   *  по доле прошедших рабочих дней; платежи, общие и кредит — те же (за весь месяц) */
  fc: FinPLCol | null;
  /** погашения долгов месяца — с 19.12.2026 входят в выручку и валовую «по месяцу» без маржи (как в отчётах), в средний чек — нет */
  repaid: number;
  /** налог: база и пометка отката «fact → all»; кредит: проценты = весь платёж месяца − тело (bodyUsd × курс), full — весь платёж (его берут №63 и №68);
   *  cogsAdj — поправка себестоимости; fines/raises — штрафы (≤ 0) и надбавки (≥ 0) окладов месяца, уже в «Платежах точек» и «Общих» */
  taxBase: TaxBase; taxUsed: TaxBase; taxNote: string; tp: number;
  /** bodyUsd — тело в долларах по настройке: «по месяцу» тело плановое (bodyUsd × курс), не по строке выписки */
  credit: { on: boolean; full: number; body: number; bodyUsd: number; rate: number | null; src: string | null; note: string };
  cogsAdj: number; fines: number; raises: number;
  /** статьи: платежи точек по статьям (сумма по точкам), расходы дня (факт), общие расходы сети по статьям */
  arts: { key: string; name: string; a: number }[];
  commonArts: { key: string; name: string; a: number }[];
  cover: number;
  /** «Окупаемость» не настроена и платежей нет: постоянные расходы и кредит = 0 */
  noBe: boolean;
}
export interface FinPL {
  live: boolean; money: FinPLMoney | null; month: FinPLMonth | null;
  /** закрытый месяц по отчёту: month — null, money — расчёт сайта «По деньгам» для сравнения с отчётом (null, если продаж нет) */
  hist: FinPLHist | null;
  outside: FinOutside | null;
  /** база налога прошлого месяца другая — «сравнивать осторожно»; null — та же или прошлого месяца нет */
  taxBaseDiff: string | null;
}

/** №61 движение денег: касса (как «Касса»), резерв, счёт (по выписке) */
export interface FinCash {
  kassa: {
    /** «Остаток кассы за прошлый месяц» (запись прихода); null — записи нет (сентябрь — данных о начале нет) */
    start: number | null;
    /** справочно: конец прошлого месяца по «Кассе» (пересчёт или «должно быть»); null — нет данных */
    prevEnd: number | null;
    cashIn: number; otherIn: number; expenses: number; move: number; toReserve: number;
    /** в том числе вложения: записи расходов кассы, убранные из расходов по списку settings/invest (в №61 остаются — это реальные деньги; с 20.12.2026) */
    inv: number;
    /** «должно быть» на конец = start + cashIn + otherIn − expenses − move − toReserve (= compute().expected) */
    expected: number;
    /** по последнему пересчёту месяца (как в «Кассе»); null — пересчёта нет */
    actual: number | null;
    /** actual − expected: излишек (+) или недостача (−); null — пересчёта нет */
    diff: number | null;
    steps: FinStep[];
  };
  /** inv — в том числе вложения среди трат из резерва за месяц (убранные из расходов по списку) */
  reserve: { bal: number; mIn: number; mOut: number; inv: number };
  bank: {
    start: number | null; end: number | null; from: string | null; to: string | null; days: number;
    /** списания по выписке (все строки bank), из них переводы (межбанк, сдача) */
    out: number; move: number;
    /** в том числе вложения: строки списаний, убранные из расходов по списку settings/invest */
    inv: number;
    /** поступило на счёт = end − start + out (выводится из выписки, не проверяется); null — нет остатков */
    inn: number | null;
    /** безнал продаж месяца по способам и всего; gap = безнал продаж − поступило: «в пути / комиссия» */
    sales: { term: number; qr: number; trans: number; total: number };
    gap: number | null;
  };
}

/** №62 экономика чека; ставки — те же, что у «Окупаемости» (k = 1 − (товар + налог + бонус) %) */
/** группа чеков: число и средний чек (null — чеков нет) */
export interface FinMix { n: number; avg: number | null }
/** состав чека: только чеки без погашений, задатков/предоплат/авансов/долгов в названии и нулевой суммы.
 *  С линзами — в чеке есть очковая линза с суммой > 0; «оправа + линзы» — есть и оправа, и такая линза */
export interface FinUnitComp { n: number; lensShare: number | null; frameLens: FinMix; lensOnly: FinMix; noLens: FinMix; items: number | null }
export interface FinBand { key: string; label: string; n: number; share: number | null }
/** день недели: n чеков за месяц и средний чек; few — меньше UNIT_WD_MIN чеков (средний не показываем) */
export interface FinWd { label: string; n: number; avg: number | null; few: boolean }
/** продавец дня по графику смен (settings/kpi): sid "" — продавец дня не определён */
export interface FinSeller { sid: string; name: string; n: number; avg: number | null }
/** те же показатели прошлого месяца (для ▲/▼) */
export interface FinUnitPrev { M: string; checks: number; avg: number; median: number | null; lensShare: number | null; items: number | null; keep: number; factDay: number }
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
  /** справочно: фактическая маржа (0–1, по себестоимости, с поправкой cogsAdj) и прибыль с чека по ней; null — нет цен покупки */
  margin: number | null; gpCheck: number | null;
  /** поправка себестоимости месяца в марже (0 — нет) */
  adj: number;
  /** доля выручки с ценой покупки (0–1); норматив маржи = 1 − товар %; diff — gpCheck − средний чек × норматив, сум на чек;
   *  null — нет цен покупки или покрыто меньше UNIT_COVER_MIN */
  cover: number; normM: number; diff: number | null;
  comp: FinUnitComp;
  /** медиана чека (null — чеков нет); распределение по UNIT_BANDS */
  median: number | null; bands: FinBand[];
  /** Пн…Вс */
  wd: FinWd[];
  /** по продавцам — только точка с режимом «по сменам» в settings/kpi; null — точка без графика смен (и строка «Все точки») */
  sellers: FinSeller[] | null;
  /** прошлый месяц: только при ≥ UNIT_PREV_MIN чеков там и не раньше FIN_FROM; у точки, закрытой в месяце, — null */
  prev: FinUnitPrev | null;
  /** закрыта внутри месяца (последний рабочий день) */
  closedIn?: string;
}
export interface FinUnit { k: number; rates: { cogs: number; tax: number; bonus: number }; workDays: number; elapsed: number; all: FinUnitRow; pts: Record<string, FinUnitRow>; order: string[] }

/** №69 рекомендация: point — точка или «Сеть»; severity 3 — срочно, 2 — важно, 1 — к сведению; text ≤ 140 знаков; why — цифры.
 *  k — правило: lens (1), avg (2), checks (3), fixed (4), margin (5), other (6), gap (7) */
export type FinRecKey = "lens" | "avg" | "checks" | "fixed" | "margin" | "other" | "gap";
export interface FinRec { k: FinRecKey; point: string; severity: 1 | 2 | 3; text: string; why: string }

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

/** №65 зарплаты в выручке (выручка — продажи без погашений долгов); последняя строка p «Общее» (если есть) — общие оклады сети и бонусы без точки, rev 0, pct null; total.fot = Σ строк.
 *  master — мастеру за работу (по точке продажи), входит в fot */
export interface FinPayRow { p: string; rev: number; salary: number; bonus: number; master: number; fot: number; pct: number | null; n: number; nSrc: "kpi" | "pay" | "none"; revPer: number | null }
export interface FinPay { rows: FinPayRow[]; common: number; total: { rev: number; fot: number; pct: number | null; master: number } }

/** №66 долги покупателей на конец месяца (по пометкам продаж; у Сергели пометок нет) */
export interface FinCust { sum: number; n: number; top: { date: string; point: string; product: string; rest: number }[]; newN: number; newSum: number; closedN: number; asOf: string }

/** №67 наши долги на конец месяца (платежи kind debt) */
export interface FinOurs {
  asOf: string; sum: number; noSum: number; noSumNames: string[];
  lines: DebtLine[];
  rows: { id: string; name: string; group?: string; point?: string; total: number; paid: number; left: number | null; usd?: { total: number; left: number; n: number; rate: number } }[];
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
  rec: FinRec[];        // 69
}

// ---------- общая часть месяца: прибыль «по месяцу» сети и точек ----------
/** rev — с погашениями (с 19.12.2026), sales — только продажи (без погашений): по нему №68 решает, торговала ли точка в месяце */
export interface FinPointPL { p: string; rev: number; sales: number; goods: number; gp: number; fixed: number; day: number; common: number; tax: number; bonus: number; master: number; before: number; credit: number; net: number }
interface Core {
  M: string; be: BeMonth | null; kpi: KpiMonth; pts: string[]; list: S[]; repaid: number; cover: number;
  rev: number; goods: number; gp: number; fixed: number; day: number; common: number; other: number; tax: number; bonus: number; master: number; credit: number;
  /** с 19.12.2026: tax по базе settings/finance.taxBase; credit — проценты (creditFull − тело), creditFull — be.credit.total;
   *  cogsAdj — поправка себестоимости в goods; adjFixed/adjCommon — штрафы и надбавки окладов (только для №60, в fixed/common не входят) */
  taxBase: TaxBase; taxUsed: TaxBase; taxNote: string; creditFull: number; creditBody: number; creditRate: number | null; creditSrc: string | null; creditNote: string; creditOn: boolean;
  cogsAdj: number; adjFixed: number; adjCommon: number; fines: number; raises: number;
  /** рабочие дни месяца (по «Плану») и прошедшие до сегодня включительно — для прогноза расходов дня */
  work: number; elapsed: number;
  points: Record<string, FinPointPL>; bonusBy: Record<string, number>; masterBy: Record<string, number>; salaryBy: Record<string, number>;
  arts: { key: string; name: string; a: number }[]; commonArts: { key: string; name: string; a: number }[];
  /** строки «Прочих расходов (Общее)» по убыванию суммы (для №69) */
  otherRows: { d: string; n: string; a: number }[];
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

/** штрафы и надбавки окладов месяца (paymarks adj) для №60 «по месяцу»: только платежи cat salary kind fixed со сроком в месяце, без своей суммы месяца
 *  (mk.plan); к точке месяца или к общим (без точки / «Общее»); точки, закрытые до или внутри месяца, не трогаем; оклад не уходит ниже 0.
 *  Порог «Окупаемости» (beMonthly) от них не зависит — там adj не влияют по правилу */
function salaryAdjOf(d: Data, M: string, be: BeMonth | null, pts: string[]) {
  const r = { fixed: 0, common: 0, fines: 0, raises: 0 };
  // «Окупаемость» не настроена — платежей точек и общих в №60 нет (0), штрафам и надбавкам не к чему относиться
  if (!be) return r;
  for (const it of list(d)) {
    if (!isOn(it) || !inRange(it, M) || it.kind !== "fixed" || it.cat !== "salary" || it.auto === "tax") continue;
    const mk = markOf(d, it, M); if (!mk || mk.plan != null || !mk.adj || !mk.adj.length) continue;
    const p = String(it.point || "").trim(), common = !p || p === "Общее";
    if (!common && (!pts.includes(p) || !be.points[p] || be.points[p].closedIn)) continue;
    const b = beMonthly(d, it, M).a, adj = adjSum(mk), eff = Math.max(-b, adj);
    if (!eff) continue;
    if (common) r.common += eff; else r.fixed += eff;
    // подписи: штрафы и надбавки по строкам; оклад ушёл бы ниже 0 — штрафы урезаны так, чтобы штрафы + надбавки = действующая поправка
    const pos = mk.adj.reduce((a, x) => a + Math.max(0, Math.round(+x.a || 0)), 0);
    r.raises += pos; r.fines += eff - pos;
  }
  return r;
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
  const lst = all.filter((s) => !isRepay(s as SaleX)), rps = all.filter((s) => isRepay(s as SaleX)), repaid = R(sumS(rps));
  // погашения — в выручку и валовую без маржи (решение владельца 19.12.2026, как в отчётах); поправки себестоимости — снаружи маржи; месяц по отчёту — без поправок
  const adjL = histOf(c, M, today) ? [] : c.cogsAdj[M] || [], cogsAdj = adjL.reduce((a, x) => a + x.a, 0);
  const rpOf = (p: string) => R(sumS(rps.filter((s) => s.point === p))), adjOf = (p: string) => adjL.filter((x) => x.p === p).reduce((a, x) => a + x.a, 0);
  const g = gpOf(c, lst), rev = R(g.rev) + repaid, gp = R(g.gp) + repaid - cogsAdj;
  // налог по базе: all — tp % от выручки с погашениями, cashless — с безнала продаж (без погашений, как раньше), fact — уплаченное в M+1 (точкам — по доле выручки)
  const tx = taxOf(c, M, { all: rev, cashless: cashlessOf(lst) });
  const taxPt = (pl: S[], pRev: number) => taxOf(c, M, { all: pRev, cashless: cashlessOf(pl) }, rev > 0 ? pRev / rev : 0).tax;
  // бонусы KPI по точкам: линзы — где проданы, надбавка за план — точке продавца; Σ = Σ sellers.total
  const bonusBy: Record<string, number> = {};
  for (const s of Object.values(kpi.sellers)) {
    for (const [p, x] of Object.entries(s.byPoint)) bonusBy[p] = (bonusBy[p] || 0) + x.lens;
    if (s.planBonus && s.point) bonusBy[s.point] = (bonusBy[s.point] || 0) + s.planBonus;
  }
  // работа мастера — по точке продажи, теми же суммами, что в строках зарплаты; в окладе (beMonthly) её нет — двойного счёта не будет
  const masterBy = masterByPoint(d, M, today);
  const catch_ = catcherOf(d), points: Record<string, FinPointPL> = {}, salaryBy: Record<string, number> = {};
  const artSum: Record<string, number> = {};
  for (const p of pts) {
    const bp = be?.points[p], pl = lst.filter((s) => s.point === p), gq = gpOf(c, pl), rp = rpOf(p);
    const fixed = bp ? bp.arts.filter((a) => a.key !== "day").reduce((x, a) => x + a.value, 0) : 0;
    if (bp) for (const a of bp.arts) if (a.key !== "day") artSum[a.key] = (artSum[a.key] || 0) + a.value;
    salaryBy[p] = bp ? bp.arts.find((a) => a.key === "salary")?.value || 0 : 0;
    const day = dayArt(d, p, [M], catch_).auto;
    // кредит точки — весь платёж (его делят №63 и №68), проценты без тела считаются только для сети в №60
    const pRev = R(gq.rev) + rp, pgp = R(gq.gp) + rp - adjOf(p), common = bp ? bp.common : 0, credit = bp ? bp.credit : 0, tax = taxPt(pl, pRev), bonus = R(bonusBy[p] || 0), master = R(masterBy[p] || 0);
    const before = pgp - fixed - day - common - tax - bonus - master;
    points[p] = { p, rev: pRev, sales: R(gq.rev), goods: pRev - pgp, gp: pgp, fixed, day, common, tax, bonus, master, before, credit, net: before - credit };
  }
  const fixed = pts.reduce((x, p) => x + points[p].fixed, 0), day = pts.reduce((x, p) => x + points[p].day, 0);
  const arts = BE_ARTS.filter((a) => a.key !== "day").map((a) => ({ key: a.key as string, name: a.name, a: artSum[a.key] || 0 }));
  arts.push({ key: "day", name: "Расходы дня (факт месяца)", a: day });
  // прочие расходы Кассы с точкой «Общее» (или без точки): то, что «Прибыль собственнику» считает расходами, а платежи не подхватили
  // (те же слова-исключения, что у расходов дня: товар, переводы, кредит, налог, зарплаты, аренда…; резерв входит — это тоже расход)
  // строки, найденные по списку вложений settings/invest (та же дата и сумма), — не расход (с 20.12.2026, как «по деньгам» и расходы дня)
  let other = 0;
  const otherRows: Core["otherRows"] = [], kill = invMatchOf(d).kill, mw = mgrWordsOf(c.finCfg);
  for (const e of d.entries) {
    const br = String(e.branch || "").trim();
    if ((br && br !== "Общее") || e.type !== "exp" || e.kind === "bc" || !(e.date || "").startsWith(M)) continue;
    if (beDaySkipWord(e.name, e.tag || "", mw) || catch_(e, M) || kill.has(entKey(e))) continue;
    const a = typeof e.fact === "number" ? e.fact : +(e.amount || 0);
    other += a; otherRows.push({ d: e.date, n: String(e.name || "").trim() || "Без названия", a: R(a) });
  }
  other = R(other); otherRows.sort((x, y) => y.a - x.a);
  arts.push({ key: "other_common", name: "Прочие расходы (Общее)", a: other });
  // кредит «по месяцу»: весь платёж месяца из «Платежей» минус тело bodyUsd × курс (курс строки выписки месяца, иначе курс платежа), не меньше 0
  const cs = creditSplit(c, M), creditFull = be ? be.credit.total : 0;
  const creditBody = cs.on && cs.rate && creditFull > 0 ? Math.min(creditFull, R(cs.bodyUsd * cs.rate)) : 0;
  const sa = salaryAdjOf(d, M, be, pts);
  const P = plCalc(planEnv(d, today), M), work = P.work.length, elapsed = P.past ? work : P.future ? 0 : P.work.filter((x) => x <= today).length;
  const r: Core = {
    M, be, kpi, pts, list: lst, repaid, cover: g.cover,
    rev, goods: rev - gp, gp, fixed, day, common: be ? be.common.total : 0, other, tax: tx.tax, work, elapsed,
    bonus: R(Object.values(kpi.sellers).reduce((x, s) => x + s.total, 0)), master: R(Object.values(masterBy).reduce((x, a) => x + a, 0)), credit: creditFull - creditBody,
    taxBase: tx.base, taxUsed: tx.used, taxNote: tx.note, creditFull, creditBody, creditRate: cs.rate, creditSrc: cs.src, creditOn: cs.on,
    creditNote: cs.on && creditFull > 0 && !cs.rate ? "курс не найден — весь платёж в процентах" : cs.on && cs.src && cs.src !== "текст" ? cs.src : "",
    cogsAdj, adjFixed: sa.fixed, adjCommon: sa.common, fines: sa.fines, raises: sa.raises,
    points, bonusBy, masterBy, salaryBy, arts, commonArts: be ? be.common.arts.map((a) => ({ key: a.key as string, name: a.name, a: a.value })) : [], otherRows,
  };
  mc.set(key, r);
  return r;
}

/** из чего сложились расходы месяца «по месяцу» (для №70, planFact.ts): окупаемость месяца (платежи точек и общие), записи «Расходов дня» точек,
 *  «Прочие расходы (Общее)», кредит как в P&L, рабочие дни. Те же отборы, что в core, — суммы №60 сходятся с этими записями */
export interface MonthParts { be: BeMonth | null; pts: string[]; day: { p: string; d: string; n: string; a: number }[]; other: { d: string; n: string; a: number }[]; credit: number; work: number; elapsed: number }
export function monthParts(c: Ctx, M: string, today = todayTash()): MonthParts {
  const K = core(c, M, today), catch_ = catcherOf(c.d);
  const day = K.pts.flatMap((p) => dayEntries(c.d, p, [M], catch_).map((e) => ({ p, d: e.date, n: String(e.name || "").trim() || "Без названия", a: val(e) })));
  return { be: K.be, pts: K.pts, day, other: K.otherRows, credit: K.credit, work: K.work, elapsed: K.elapsed };
}

// ---------- №60 ----------
function plCol(x: { rev: number; goods: number; fixed: number; day: number; common: number; other: number; tax: number; bonus: number; master: number; credit: number; mgr: number }, creditLabel = "Кредит"): FinPLCol {
  const gp = x.rev - x.goods, before = gp - x.fixed - x.day - x.common - x.other - x.tax - x.bonus - x.master, net = before - x.credit - x.mgr;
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
    ...(x.master ? [{ label: "Мастеру за работу", value: -x.master, type: "minus" as const }] : []),
    { label: "До кредита", value: before, type: "total" },
    { label: creditLabel, value: -x.credit, type: "minus" },
  ];
  if (x.mgr) steps.push({ label: "Менеджеру", value: -x.mgr, type: "minus" });
  steps.push({ label: "Чистая прибыль", value: net, type: "total" });
  return { rev: x.rev, goods: x.goods, gp, fixed: x.fixed, day: x.day, common: x.common, other: x.other, tax: x.tax, bonus: x.bonus, master: x.master, before, credit: x.credit, mgr: x.mgr, net, steps };
}

/** лесенка месяца по отчёту: выручка − товар = валовая − расходы (opex; без процентов, если они внутри opex) − налог − проценты (отдельной строкой)
 *  − менеджеру = собственнику; если цифры отчёта не сходятся до сума — шаг «Разница отчёта», чтобы итог был ровно owner отчёта */
/** расхождение цифр отчёта до этой суммы — округление в Excel, не ошибка (статьи считаются в копейках) */
export const HIST_TOL = 10;
export function histSteps(h: FinHist): FinStep[] {
  const cr = h.credit, interest = cr ? cr.interest : 0, inOp = !!cr && cr.inOpex, op = h.opex - (inOp ? interest : 0), gp = h.rev - h.cogs;
  const steps: FinStep[] = [
    { label: "Выручка", value: h.rev, type: "start" },
    { label: "Товар", value: -h.cogs, type: "minus" },
    { label: "Валовая прибыль", value: gp, type: "total" },
    { label: "Расходы", value: -op, type: "minus" },
    { label: "Налог с оборота", value: -h.tax, type: "minus" },
  ];
  let run = gp - op - h.tax;
  if (interest) { steps.push({ label: cr && cr.body > 0 ? "Проценты по кредиту" : "Кредит", value: -interest, type: "minus" }); run -= interest; }
  if (h.mgr) { steps.push({ label: "Менеджеру", value: -h.mgr, type: "minus" }); run -= h.mgr; }
  // копейки округления отчёта (до HIST_TOL сумов) шагом не показываем: итог лесенки — расчётный, заголовок блока — цифра отчёта
  if (Math.abs(h.owner - run) > HIST_TOL) steps.push({ label: "Разница отчёта", value: h.owner - run, type: "minus" });
  steps.push({ label: "Собственнику", value: Math.abs(h.owner - run) > HIST_TOL ? h.owner : run, type: "total" });
  return steps;
}

/** сверка «Отчёт и деньги»: отчёт (расходы без процентов, если они внутри opex; кредит — проценты) против «по деньгам»; разница = деньги − отчёт.
 *  Итог: разница собственнику = разница выручки − разницы товара, расходов, налога, кредита и менеджеру; не сходится (больше HIST_TOL) — mismatch.
 *  Строки кредита и менеджеру — только если где-то не ноль */
export function reconOf(h: FinHist, m: FinPLMoney): FinRecon {
  const interest = h.credit ? h.credit.interest : 0, op = h.opex - (h.credit && h.credit.inOpex ? interest : 0);
  const mk = (key: FinReconRow["key"], label: string, rep: number, money: number): FinReconRow => ({ key, label, rep, money, diff: money - rep });
  const all = [mk("rev", "Выручка", h.rev, m.rev), mk("goods", "Товар", h.cogs, m.goods), mk("op", "Расходы", op, m.op), mk("tax", "Налог", h.tax, m.tax),
    mk("credit", "Кредит", interest, m.credit), mk("mgr", "Менеджеру", h.mgr, m.mgr), mk("owner", "Остаётся собственнику", h.owner, m.owner)];
  const rows = all.filter((r) => (r.key !== "credit" && r.key !== "mgr") || r.rep || r.money);
  const D = (k: FinReconRow["key"]) => all.find((r) => r.key === k)!.diff;
  const mis = D("owner") - (D("rev") - D("goods") - D("op") - D("tax") - D("credit") - D("mgr"));
  const bridge = h.bridge.slice(), rest = D("op") - bridge.reduce((a, x) => a + x.a, 0);
  return { rows, bridge, other: bridge.length && Math.abs(rest) > HIST_TOL ? rest : null, mismatch: Math.abs(mis) > HIST_TOL ? mis : 0 };
}

/** база налога месяца: по отчёту — как в отчёте, иначе применённая (fact без уплаты → all) */
const taxUsedOf = (c: Ctx, M: string, today: string): TaxBase => { const h = histOf(c, M, today); return h ? h.taxBase : taxOf(c, M, { all: 0, cashless: 0 }).used; };

function plOf(c: Ctx, M: string, K: Core, live: boolean, today: string): FinPL {
  const pm = addM(M, -1), tb = taxUsedOf(c, M, today), tbp = pm >= FIN_FROM ? taxUsedOf(c, pm, today) : null;
  const taxBaseDiff = tbp && tbp !== tb ? `база налога за ${MONTHS_FULL[+pm.slice(5, 7) - 1].toLowerCase()} другая (${TAX_BASE_TXT[tbp]}, сейчас ${TAX_BASE_TXT[tb]}) — сравнивать осторожно` : null;
  const h = histOf(c, M, today);
  const o = ownerProfit(c, M, "current", today);
  let money: FinPLMoney | null = null;
  if (o) {
    const rev = R(o.rev), gp = R(o.gp), credit = R(o.credit), tax = R(o.tax), mgr = o.mgr ? R(o.mgr.a) : 0, owner = R(o.owner);
    // операционные — остатком, чтобы «собственнику» совпало с №59 до сума при любом округлении
    const op = gp - credit - tax - mgr - owner, before = gp - op - credit - tax;
    const on = !!o.creditSplit?.on;
    const steps: FinStep[] = [
      { label: "Выручка", value: rev, type: "start" },
      { label: "Товар", value: -(rev - gp), type: "minus" },
      { label: "Валовая прибыль", value: gp, type: "total" },
      { label: "Расходы", value: -op, type: "minus" },
      { label: "Налог с оборота", value: -tax, type: "minus" },
      { label: on ? "Проценты по кредиту" : "Кредит", value: -credit, type: "minus" },
    ];
    if (o.mgr) steps.push({ label: "До менеджера", value: before, type: "total" }, { label: "Менеджеру", value: -mgr, type: "minus" });
    steps.push({ label: "Собственнику", value: owner, type: "total" });
    money = {
      rev, goods: rev - gp, gp, op, tax, credit, mgr, before, owner, taxPaid: R(o.taxPaid), inv: R(o.inv), bought: R(o.goods), cover: o.cover,
      invKilled: R(o.invKilled), invOther: R(o.invOther), invFounder: R(o.invFounder), invMissing: o.invMissing,
      repaid: R(o.repaid), tp: o.tp, taxBase: o.taxBase, taxUsed: o.taxUsed, taxNote: o.taxNote, creditOn: on, creditBody: R(o.creditBody), creditNote: o.creditSplit?.note || "", cogsAdj: R(o.cogsAdj),
      top: o.top.slice(0, 5).map((x) => ({ n: x.n, a: R(x.a), d: x.d, f: x.f })), steps,
    };
  }
  if (h) {
    // закрытый месяц: «По отчёту» — ровно утверждённый отчёт; «По деньгам» — расчёт сайта (ownerProfit без hist) для сравнения; «По месяцу» не нужен
    const arts = h.opexArts.slice().sort((x, y) => y.a - x.a);
    const tol = (x: number) => (Math.abs(x) > HIST_TOL ? x : 0);
    const artsDiff = tol(arts.length ? arts.reduce((a, x) => a + x.a, 0) - h.opex : 0), opDiff = tol(h.opProfit - (h.rev - h.cogs - h.opex));
    return { live, money, month: null, hist: { h, steps: histSteps(h), arts, outside: { body: h.credit ? h.credit.body : 0, inv: h.inv }, recon: money ? reconOf(h, money) : null, artsDiff, opDiff, tp: taxPctOf(c.finCfg) }, outside: null, taxBaseDiff };
  }
  const has = K.list.length > 0 || K.repaid > 0;
  let month: FinPLMonth | null = null;
  if (has) {
    const mgr = o?.mgr ? R(o.mgr.a) : 0, cl = K.creditOn ? "Проценты по кредиту" : "Кредит";
    // штрафы и надбавки окладов — только здесь (в «Платежах точек» и «Общих»), пороги «Окупаемости» их не видят
    const base = { rev: K.rev, goods: K.goods, fixed: K.fixed + K.adjFixed, day: K.day, common: K.common + K.adjCommon, other: K.other, tax: K.tax, bonus: K.bonus, master: K.master, credit: K.credit, mgr };
    let fc: FinPLCol | null = null;
    if (live && K.be && !K.be.future) {
      // прогноз «Плана» — по всем продажам месяца (с погашениями): к выручке — остаток прогноза. Сначала масштабируем базу (товар без поправки,
      // налог, бонусы), потом добавляем фиксированные поправки: cogsAdj, проценты, штрафы — как есть
      const fcRev = K.rev + Math.max(0, R(K.be.net.forecast) - R(K.be.net.fact));
      const pr = (x: number) => (K.rev > 0 ? R((x * fcRev) / K.rev) : 0);
      // расходы дня и прочие — как выручка: факт за прошедшие рабочие дни растягивается на весь месяц
      const wk = (x: number) => (K.elapsed > 0 && K.work > K.elapsed ? R((x * K.work) / K.elapsed) : x);
      fc = plCol({ ...base, rev: fcRev, goods: pr(K.goods - K.cogsAdj) + K.cogsAdj, tax: K.taxUsed === "fact" ? K.tax : pr(K.tax), bonus: pr(K.bonus), master: pr(K.master), day: wk(K.day), other: wk(K.other) }, cl);
    }
    month = {
      cur: plCol(base, cl), fc, repaid: K.repaid, arts: K.arts, commonArts: K.commonArts, cover: K.cover, noBe: !K.be,
      taxBase: K.taxBase, taxUsed: K.taxUsed, taxNote: K.taxNote, tp: taxPctOf(c.finCfg),
      credit: { on: K.creditOn, full: K.creditFull, body: K.creditBody, bodyUsd: c.creditBodyUsd, rate: K.creditRate, src: K.creditSrc, note: K.creditNote },
      cogsAdj: K.cogsAdj, fines: K.fines, raises: K.raises,
    };
  }
  // «Вне P&L» — справочно, без новых расчётов
  const L = finLines(c, M, "current", today), smL = (k: string) => R(L.filter((x) => x.k === k).reduce((a, x) => a + x.a, 0)), im = invMatchOf(c.d).month(M);
  const outside: FinOutside = {
    body: o ? R(o.creditBody) : R(creditSplit(c, M).body), taxPaid: c.taxBase === "fact" ? null : smL("tax"),
    inv: im.list, move: smL("move"), invKilled: im.killed, invOther: im.other, invFounder: im.founder, invMissing: im.missing,
  };
  return { live, money, month, hist: null, outside, taxBaseDiff };
}

// ---------- №61 ----------
const CARRY = /остаток.*прошл/i;
function cashOf(c: Ctx, M: string): FinCash {
  const d = c.d, K = compute(d, M);
  const carry = K.inc.filter((e) => CARRY.test(String(e.name || "")));
  const start = carry.length ? R(carry.reduce((a, e) => a + val(e), 0)) : null;
  const movers = [...K.op, ...K.oth].filter((e) => isMoveCur(String(e.name || "")));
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
    { label: "Наличные продажи", value: cashIn, type: "minus" },
    { label: "Другие приходы", value: otherIn, type: "minus" },
    { label: "Расходы кассы", value: -expenses, type: "minus" },
    { label: "Сдача и размен", value: -move, type: "minus" },
    { label: "В резерв", value: -toReserve, type: "minus" },
    { label: "Должно быть", value: expected, type: "total" },
  ];
  // «в т.ч. вложения»: только строки, убранные из расходов по списку (kill: операционные и карго — в №61 они в расходах кассы и списаниях счёта, в прибыль не входят)
  const rs = reserve(d, M), kill = invMatchOf(d).kill, invOf = (l: Entry[]) => R(l.filter((e) => kill.has(entKey(e))).reduce((a, e) => a + val(e), 0));

  const rep = repDocs(d), days = Object.keys(rep).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x) && x.startsWith(M)).sort();
  const sd = days.find((x) => rep[x].rsStart != null), ed = [...days].reverse().find((x) => rep[x].rsEnd != null);
  const bStart = sd ? R(+(rep[sd].rsStart as number) || 0) : null, bEnd = ed ? R(+(rep[ed].rsEnd as number) || 0) : null;
  let out = 0, bmove = 0, binv = 0;
  for (const day of Object.keys(d.report)) {
    if (!day.startsWith(M)) continue;
    (d.report[day].bank || []).forEach((x, i) => { const a = +x.a || 0; out += a; if (isMoveCur(String(x.n || ""))) bmove += a; if (kill.has(bankKey(day, i))) binv += a; });
  }
  out = R(out); bmove = R(bmove); binv = R(binv);
  const inn = bStart != null && bEnd != null ? bEnd - bStart + out : null;
  const sales = { term: 0, qr: 0, trans: 0, total: 0 };
  for (const s of c.sales) {
    if (!(s.date || "").startsWith(M)) continue;
    for (const [k, v] of Object.entries(payOf(s))) { const a = +v || 0; if (k === "Терминал") sales.term += a; else if (k === "QR/Payme") sales.qr += a; else if (k === "Перечисление") sales.trans += a; }
  }
  sales.term = R(sales.term); sales.qr = R(sales.qr); sales.trans = R(sales.trans); sales.total = sales.term + sales.qr + sales.trans;
  return {
    kassa: { start, prevEnd, cashIn, otherIn, expenses, move, toReserve, inv: invOf([...K.op, ...K.oth]), expected, actual, diff: actual == null ? null : actual - expected, steps },
    reserve: { bal: R(rs.bal), mIn: R(rs.mIn), mOut: R(rs.mOut), inv: invOf(K.rsvExp) },
    bank: { start: bStart, end: bEnd, from: sd || null, to: ed || null, days: days.length, out, move: bmove, inv: binv, inn, sales, gap: inn == null ? null : sales.total - inn },
  };
}

// ---------- №62 ----------
const median = (xs: number[]) => { if (!xs.length) return null; const a = xs.slice().sort((x, y) => x - y), h = a.length >> 1; return R(a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2); };
interface Chk { key: string; date: string; sum: number; rows: S[] }
/** чеки списка (без погашений — их нет в K.list): ключ checkKey, сумма строк, строки */
function checksOf(l: S[]): Chk[] {
  const by = new Map<string, Chk>();
  for (const s of l) { const k = checkKey(s); let x = by.get(k); if (!x) by.set(k, (x = { key: k, date: s.date, sum: 0, rows: [] })); x.sum += +s.sum || 0; x.rows.push(s); }
  return [...by.values()];
}
const mix = (l: Chk[]): FinMix => ({ n: l.length, avg: l.length ? R(l.reduce((a, x) => a + x.sum, 0) / l.length) : null });
function compOf(all: Chk[]): FinUnitComp {
  const l = all.filter((x) => x.sum > 0 && !x.rows.some((s) => PART_CHECK.test(String(s.product || "")) || PART_NOTE.test(String((s as SaleX).note || ""))));
  const lens = (x: Chk) => x.rows.some((s) => isLens(s) && (+s.sum || 0) > 0), frame = (x: Chk) => x.rows.some((s) => isFrame(s));
  const fl = l.filter((x) => lens(x) && frame(x)), lo = l.filter((x) => lens(x) && !frame(x)), no = l.filter((x) => !lens(x));
  return {
    n: l.length, lensShare: l.length ? (fl.length + lo.length) / l.length : null, frameLens: mix(fl), lensOnly: mix(lo), noLens: mix(no),
    items: l.length ? round1(l.reduce((a, x) => a + x.rows.length, 0) / l.length) : null,
  };
}
type UnitBase = Omit<FinUnit, "all" | "pts"> & { all: FinUnitRow; pts: Record<string, FinUnitRow> };
const unitCache = new WeakMap<Data, Map<string, UnitBase | null>>();
/** №62 без сравнения с прошлым месяцем; кэш на (d, M, сегодня) — его же берёт сравнение следующего месяца */
function unitBase(c: Ctx, M: string, today: string): UnitBase | null {
  let mc = unitCache.get(c.d);
  if (!mc) { mc = new Map(); unitCache.set(c.d, mc); }
  const key = M + "|" + today;
  if (mc.has(key)) return mc.get(key)!;
  const K = core(c, M, today);
  let out: UnitBase | null = null;
  if (K.list.length) {
    const d = c.d, R0 = K.be ? { rates: K.be.rates, k: K.be.k } : beRates(d, beCfgOf(d));
    const P = plCalc(planEnv(d, today), M), workDays = P.work.length;
    const elapsed = P.past ? workDays : Math.max(1, P.work.filter((x) => x <= today).length);
    const normM = 1 - R0.rates.cogs / 100, kc = kpiCfgOf(d);
    const nameOf = (sid: string) => { const sl = kc?.sellers.find((x) => x.sid === sid); return (sl?.pay && d.items[sl.pay]?.name) || sid; };
    // поправки себестоимости месяца (cogsAdj, в месяце по отчёту их нет): сети — все строки, точке — строки с её p; маржа = маржа по ценам − поправка ÷ выручку
    const adjL = histOf(c, M, today) ? [] : c.cogsAdj[M] || [];
    const row = (l: S[], need: number, pt: string | null): FinUnitRow => {
      const ch = checksOf(l), pos = ch.filter((x) => x.sum > 0);
      const checks = pos.length, rev = R(sumS(l)), avg = checks ? R(rev / checks) : 0;
      // «остаётся с чека» — норматив процентами (налог rates.tax — tp % от чека, как база налога all), от settings/finance.taxBase не зависит
      const adj = adjL.filter((x) => pt == null || x.p === pt).reduce((a, x) => a + x.a, 0), lr = sumS(l);
      const keep = R(avg * R0.k), mg = c.marginOf(l), m = mg.m == null ? null : adj && lr > 0 ? mg.m - adj / lr : mg.m;
      // нет постоянных расходов (need ≤ 0) — «чеков до нуля» не считаем: экран покажет «—»
      const exact = keep > 0 && need > 0 && K.be ? need / keep : null;
      const gpCheck = m == null ? null : R(avg * m);
      const bands = UNIT_BANDS.map((b, i) => {
        const n = pos.filter((x) => x.sum <= b.max && (i === 0 || x.sum > UNIT_BANDS[i - 1].max)).length;
        return { key: b.key, label: b.label, n, share: checks ? n / checks : null };
      });
      const wd = WD.map((label, i) => { const l2 = pos.filter((x) => wdIdx(x.date) === i), n = l2.length; return { label, n, avg: n >= UNIT_WD_MIN ? R(l2.reduce((a, x) => a + x.sum, 0) / n) : null, few: n < UNIT_WD_MIN }; });
      let sellers: FinSeller[] | null = null;
      if (pt && kc && modeOf(kc, pt) === "shift") {
        const by = new Map<string, Chk[]>();
        for (const x of pos) {
          const sid = shiftSeller(kc, pt, x.date), k = sid && kc.sellers.some((y) => y.sid === sid) ? sid : "";
          const l2 = by.get(k); if (l2) l2.push(x); else by.set(k, [x]);
        }
        sellers = [...by.entries()].map(([sid, l2]) => ({ sid, name: sid ? nameOf(sid) : "Не определён по графику", ...mix(l2) }) as FinSeller)
          .sort((a, b) => (a.sid ? 0 : 1) - (b.sid ? 0 : 1) || b.n - a.n || a.name.localeCompare(b.name));
      }
      return {
        checks, rev, avg, keep, need,
        perMonth: exact == null ? null : Math.ceil(exact), perDay: exact == null || !workDays ? null : round1(exact / workDays),
        factDay: round1(checks / elapsed), margin: m, gpCheck, adj: R(adj),
        cover: mg.cover, normM, diff: gpCheck != null && mg.cover >= UNIT_COVER_MIN ? gpCheck - R(avg * normM) : null,
        comp: compOf(ch), median: median(pos.map((x) => x.sum)), bands, wd, sellers, prev: null,
      };
    };
    const pts: Record<string, FinUnitRow> = {}, order: string[] = [];
    for (const p of K.pts) {
      const l = K.list.filter((s) => s.point === p); if (!l.length) continue;
      const bp = K.be?.points[p];
      pts[p] = row(l, bp ? bp.fixed + bp.common + bp.credit : 0, p); order.push(p);
      if (bp?.closedIn) pts[p].closedIn = bp.closedIn;
    }
    const net = K.be ? K.be.net.fixed + K.be.net.common + K.be.net.credit : 0;
    out = { k: R0.k, rates: { ...R0.rates }, workDays, elapsed, all: row(K.list, net, null), pts, order };
  }
  mc.set(key, out);
  return out;
}
const prevOf = (M: string, r: FinUnitRow | undefined): FinUnitPrev | null =>
  r && r.checks >= UNIT_PREV_MIN ? { M, checks: r.checks, avg: r.avg, median: r.median, lensShare: r.comp.lensShare, items: r.comp.items, keep: r.keep, factDay: r.factDay } : null;
function unitOf(c: Ctx, M: string, today: string): FinUnit | null {
  const u = unitBase(c, M, today); if (!u) return null;
  const pm = addM(M, -1), pu = pm >= FIN_FROM ? unitBase(c, pm, today) : null;
  const pts: Record<string, FinUnitRow> = {};
  for (const p of u.order) { const r = u.pts[p]; pts[p] = { ...r, prev: r.closedIn ? null : prevOf(pm, pu?.pts[p]) }; }
  return { ...u, all: { ...u.all, prev: prevOf(pm, pu?.all) }, pts };
}

// ---------- №69 рекомендации ----------
const pp = (x: number) => Math.round(x * 1000) / 10; // доля 0–1 → проценты с десятыми (без хвостов 9,999…)
const pct0 = (x: number) => Math.round(x * 100) + " %";
const n1 = (x: number) => String(round1(x)).replace(".", ",");
const cut = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…");
function recOf(c: Ctx, M: string, today: string, K: Core, u: FinUnit | null): FinRec[] {
  const out: FinRec[] = [], be = K.be, live = M === today.slice(0, 7);
  const add = (k: FinRecKey, point: string, severity: 1 | 2 | 3, text: string, why: string) => out.push({ k, point, severity, text: cut(text, REC.textMax), why });
  // точка, закрытая внутри месяца (settings/sales.closed в пределах M): правила по ней молчат
  const m1 = M + "-01", mEnd = monthEnd(M), shut = (p: string) => { const x = c.d.closed?.[p]; return !!x && x >= m1 && x <= mEnd; };
  // правила 1–3: экономика чека точек против сети
  if (u) {
    const net = u.all;
    for (const p of u.order) {
      const r = u.pts[p]; if (shut(p)) continue;
      if (r.checks >= REC.minChecks && u.order.length > 1) {
        if (r.comp.lensShare != null && net.comp.lensShare != null && pp(net.comp.lensShare - r.comp.lensShare) >= REC.lensPP)
          add("lens", p, 2, `${p}: поднять продажу линз к оправе — линзы в ${pct0(r.comp.lensShare)} чеков против ${pct0(net.comp.lensShare)} по сети`,
            `чеков ${r.comp.n}, с линзами ${r.comp.frameLens.n + r.comp.lensOnly.n}; по сети ${pct0(net.comp.lensShare)} из ${net.comp.n}`);
        if (net.avg > 0 && r.avg > 0 && pp(1 - r.avg / net.avg) >= REC.avgPct)
          add("avg", p, 2, `${p}: средний чек на ${Math.round((1 - r.avg / net.avg) * 100)} % ниже сети — проверить ассортимент и скидки`,
            `средний чек ${fmtM(r.avg)} против ${fmtM(net.avg)} по сети, чеков ${r.checks}`);
      }
      // 3. чеков в день меньше нужного до нуля: только при ≥ REC.minDays рабочих днях точки в месяце (от её первой продажи)
      if (r.perDay != null && r.factDay < r.perDay) {
        // первая продажа точки — без погашений долгов и нулевых строк (подарок, служебная строка)
        let first = ""; for (const s of c.sales) if (s.point === p && s.date && (+s.sum || 0) > 0 && !isRepay(s as SaleX) && (!first || s.date < first)) first = s.date;
        const P = plCalc(planEnv(c.d, today), M), days = P.work.filter((x) => x >= first && (P.past || x <= today)).length;
        if (days >= REC.minDays) {
          const cutBy = Math.max(0, R(r.need - r.keep * r.factDay * u.workDays));
          add("checks", p, r.factDay < r.perDay * REC.hardShare ? 3 : 2, `${p}: нужно +${n1(r.perDay - r.factDay)} чека в день или сократить постоянные на ${fmtM(cutBy)}`,
            `до нуля нужно ${n1(r.perDay)} чека в день, сейчас ${n1(r.factDay)}; с чека остаётся ${fmtM(r.keep)}, расходы месяца ${fmtM(r.need)}`);
        }
      }
      // 5. маржа по факту ниже норматива (только при покрытии ценами покупки ≥ UNIT_COVER_MIN)
      if (r.margin != null && r.cover >= UNIT_COVER_MIN && pp(r.normM - r.margin) >= REC.marginPP)
        add("margin", p, 2, `${p}: себестоимость выше нормы — проверить закуп и скидки`,
          `маржа ${pct0(r.margin)} при норме ${pct0(r.normM)}; цены покупки у ${pct0(r.cover)} выручки`);
    }
  }
  // 4. платежи точки (без расходов дня) выше валовой прибыли по прогнозу: прогноз выручки × маржа по факту (прошедший месяц — факт:
  //    продажи × маржа + погашения долгов без маржи, как валовая №60 «по месяцу»)
  if (be) for (const p of K.pts) {
    const x = K.points[p], bp = be.points[p]; if (!x || !bp || shut(p) || be.future) continue;
    // маржа — только при покрытии ценами покупки ≥ UNIT_COVER_MIN (как правило 5): иначе «факт» — догадка
    const mg = c.marginOf(K.list.filter((s) => s.point === p)), m = mg.m; if (m == null || mg.cover < UNIT_COVER_MIN) continue;
    const past = K.M < today.slice(0, 7), rev = past ? x.rev : R(bp.forecast), gpf = past ? R(x.sales * m) + (x.rev - x.sales) : R(rev * m);
    if (x.fixed > gpf) {
      const top = bp.arts.filter((a) => a.key !== "day" && a.value > 0).sort((a, b) => b.value - a.value).slice(0, 2);
      add("fixed", p, 3, `${p} не окупает постоянные: крупнейшие — ${top.map((a) => a.name).join(", ")}`,
        `платежи точки ${fmtM(x.fixed)}, валовая прибыль ${live ? "по прогнозу " : ""}${fmtM(gpf)} (выручка ${fmtM(rev)} × маржа ${pct0(m)}); ${top.map((a) => a.name + " " + fmtM(a.value)).join(", ")}`);
    }
  }
  // 6. прочие расходы «Общее» выросли к прошлому месяцу; идущий месяц — против доли прошлого по прошедшим рабочим дням
  {
    // прошлый месяц по отчёту (hist) — сравнения нет: там цифры отчёта, здесь — расчёт сайта
    const pm = addM(M, -1);
    if (pm >= FIN_FROM && !histOf(c, pm, today)) {
      const Kp = core(c, pm, today), base = live && K.work > 0 ? R((Kp.other * K.elapsed) / K.work) : Kp.other;
      if (base > 0 && K.other - base >= REC.otherMin && pp(K.other / base - 1) >= REC.otherPct) {
        const top = K.otherRows.slice(0, 5);
        add("other", "Сеть", 1, `Прочие расходы «Общее» выросли на ${Math.round((K.other / base - 1) * 100)} % — разовые траты, проверить`,
          `${fmtM(K.other)} против ${fmtM(base)}${live ? " (прошлый месяц на эти же рабочие дни)" : " в прошлом месяце"}; крупные: ${top.map((t) => cut(t.n, 30) + " " + fmtM(t.a)).join(", ")}`);
      }
    }
  }
  // 7. рабочих дней подряд без чеков у точки: только прошедшие дни до позавчера, после первой продажи точки в месяце
  {
    const P = plCalc(planEnv(c.d, today), M), lastDay = addD(today, -REC.lag);
    for (const p of K.pts) {
      if (shut(p)) continue;
      const dates = new Set(K.list.filter((s) => s.point === p && (+s.sum || 0) > 0).map((s) => s.date));
      if (!dates.size) continue;
      const first = [...dates].sort()[0], days = P.work.filter((x) => x > first && x <= lastDay);
      let run: string[] = [], best: string[] = [];
      // самый длинный отрезок рабочих дней без чеков (при равной длине — более ранний)
      for (const x of days) { if (dates.has(x)) run = []; else { run.push(x); if (run.length > best.length) best = run.slice(); } }
      if (best.length >= REC.gapDays) {
        const f = best[0], l = best[best.length - 1];
        add("gap", p, live ? 3 : 1, `${p}: ${best.length} ${pl(best.length, "рабочий день", "рабочих дня", "рабочих дней")} подряд без чеков (самый долгий перерыв) — проверить выгрузку и работу точки`,
          `нет чеков ${f.slice(8, 10)}.${f.slice(5, 7)}–${l.slice(8, 10)}.${l.slice(5, 7)}; первая продажа месяца ${first.slice(8, 10)}.${first.slice(5, 7)}`);
      }
    }
  }
  return out.map((x, i) => ({ x, i })).sort((a, b) => b.x.severity - a.x.severity || a.i - b.i).slice(0, REC.max).map((o) => o.x);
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
/** сколько продавцов у точки p в отрезке from…to месяца M: по settings/kpi (числился хотя бы день), нет таких — строки зарплаты «Платежей»
 *  этой точки, действующие в месяце. №71 (perHead.ts) считает продавцов по дням — своим правилом */
function sellersAt(d: Data, p: string, M: string, from = M + "-01", to = monthEnd(M)): { n: number; nSrc: FinPayRow["nSrc"] } {
  const cfg = kpiCfgOf(d);
  const n = cfg ? cfg.sellers.filter((s) => periodsOf(s).some((q) => q.point === p && (!q.from || q.from <= to) && (!q.to || q.to >= from))).length : 0;
  if (n) return { n, nSrc: "kpi" };
  const m = salaryCount(d, p, M);
  return { n: m, nSrc: m ? "pay" : "none" };
}
/** строки зарплаты «Платежей» точки, действующие в месяце: столько у точки сотрудников */
const salaryCount = (d: Data, p: string, M: string) =>
  list(d).filter((it: PayItem) => isOn(it) && inRange(it, M) && it.kind === "fixed" && it.cat === "salary" && String(it.point || "").trim() === p).length;
function payOfPts(d: Data, M: string, K: Core): FinPay | null {
  if (!K.be && !K.kpi.on && !K.master) return null;
  const rows: FinPayRow[] = K.pts.map((p) => {
    const x = K.points[p], salary = K.salaryBy[p] || 0, bonus = R(K.bonusBy[p] || 0), master = R(K.masterBy[p] || 0), fot = salary + bonus + master;
    const { n, nSrc } = sellersAt(d, p, M);
    // выручка — только продажи, без погашений долгов (решение 19.12.2026: доля зарплат считается к продажам месяца)
    const rv = x.sales;
    return { p, rev: rv, salary, bonus, master, fot, pct: rv > 0 ? fot / rv : null, n, nSrc, revPer: n && rv ? R(rv / n) : null };
  });
  // «Общее»: оклады общих расходов сети и бонусы KPI не на точках месяца (линзы чужой точки, надбавка без точки) — Σ бонусов строк = Σ sellers.total
  const common = K.be ? K.be.common.arts.find((a) => a.key === "salary")?.value || 0 : 0;
  const rest = K.bonus - rows.reduce((a, r) => a + r.bonus, 0), restM = K.master - rows.reduce((a, r) => a + r.master, 0);
  if (common || rest || restM) rows.push({ p: "Общее", rev: 0, salary: common, bonus: rest, master: restM, fot: common + rest + restM, pct: null, n: 0, nSrc: "none", revPer: null });
  const rev = K.rev - K.repaid, fot = rows.reduce((a, r) => a + r.fot, 0);
  return { rows, common, total: { rev, fot, pct: rev > 0 ? fot / rev : null, master: K.master } };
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
/** остаток кредита (cat credit, долг в долларах totalUsd) по телу: каждый месяц с from — тело bodyUsd снимает первая строка оплаты месяца, где сумма ÷ курс ≥ bodyUsd;
 *  курс строки — как в creditSplit: из текста строки, иначе settings/finance.rates[месяц] (8 000–20 000), иначе курс платежа; проценты долг не уменьшают.
 *  Ручные оплаты (отметка месяца mk.amount, pays по дате, paid0 — в месяц from) — тоже тело, но вместе со строками выписки не больше bodyUsd за месяц
 *  (по курсу месяца: текст строки → rates → платёж). В сумах — по курсу последней строки с курсом в тексте (иначе курс месяца, иначе платежа).
 *  Курса нет совсем — null (считает debtOf) */
export function creditDebtOf(d: Data, it: PayItem, T: string, bodyUsd: number, rates: Record<string, number> = {}) {
  const totalUsd = +(it.totalUsd || 0), pr = +(it.rate || 0);
  if (!(totalUsd > 0) || !(bodyUsd > 0)) return null;
  const first = it.from || "2026-01", last = T.slice(0, 7), mrOf = (m: string) => { const x = +(rates[m] || 0); return rateOk(x) ? x : 0; };
  // ручные оплаты по месяцам: pays — по дате (без даты или раньше from — в from), paid0 — в from
  const manualBy: Record<string, number> = {};
  const addM_ = (m: string, a: number) => { const k = m < first ? first : m > last ? last : m; manualBy[k] = (manualBy[k] || 0) + a; };
  if (+(it.paid0 || 0)) addM_(first, +(it.paid0 || 0));
  (it.pays || []).forEach((p) => { if (+p.amount) addM_(p.date ? p.date.slice(0, 7) : first, +p.amount || 0); });
  let n = 0, lastRate = 0, lastMr = 0, bodyTot = 0;
  for (let m = first; m <= last; m = addM(m, 1)) {
    const mr = mrOf(m); if (mr) lastMr = mr;
    let taken = false, mRate = 0;
    for (const h of hitsOf(d, it, m)) {
      const tr = parseRate(h.n), r = tr || mr || pr; if (tr) { lastRate = tr; if (!mRate) mRate = tr; }
      if (!taken && r && h.a / r >= bodyUsd) taken = true;
    }
    const mk = markOf(d, it, m), manual = (manualBy[m] || 0) + (mk && mk.amount != null ? +mk.amount || 0 : 0), rate = mRate || mr || pr || lastRate;
    const usd = Math.min(bodyUsd, (taken ? bodyUsd : 0) + (manual > 0 && rate ? manual / rate : 0));
    if (usd > 0) { n++; bodyTot += usd; }
  }
  const rate = lastRate || lastMr || pr; if (!rate) return null;
  const leftUsd = Math.max(0, totalUsd - bodyTot), total = R(totalUsd * rate), left = R(leftUsd * rate);
  return { total, paid: total - left, left, pct: total ? Math.min(1, (total - left) / total) : null, usd: { total: totalUsd, left: Math.round(leftUsd * 100) / 100, n, rate } };
}
function oursOf(c: Ctx, M: string, today: string): FinOurs {
  const d = c.d, end = monthEnd(M), T = end < today ? end : today, dd = debtData(d, M, T);
  // кредит в долларах — остаток по телу (settings/finance.credit.bodyUsd), остальные долги — как «Платежи» (debtOf)
  const of = (it: PayItem) => (it.cat === "credit" && creditDebtOf(dd, it, T, c.creditBodyUsd, c.finCfg.rates || {})) || debtOf(dd, it, T);
  const tt = debtTotals(dd, T, of);
  const rows: FinOurs["rows"] = [], noSumNames: string[] = [];
  for (const it of list(dd)) {
    if (!isOn(it)) continue;
    const x = of(it);
    if (x.left == null) noSumNames.push(it.name);
    const r: FinOurs["rows"][number] = { id: it.id, name: it.name, total: R(x.total), paid: R(x.paid), left: x.left == null ? null : R(x.left) };
    const u = (x as { usd?: NonNullable<FinOurs["rows"][number]["usd"]> }).usd; if (u) r.usd = u;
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
      if (!x || !(x.sales > 0)) continue;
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
/** все 10 блоков группы «Финансы» за месяц M (null — месяц в будущем или раньше FIN_FROM); кэш на (c.d, M, сегодня) */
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
      pl: plOf(c, M, K, live, today), cash: cashOf(c, M), unit: null, be: beOf(K), gap: gapOf(c.d, M, today),
      pay: payOfPts(c.d, M, K), cust: custOf(c, M, today), ours: oursOf(c, M, today), back: backOf(c, M, today), rec: [],
    };
    r.unit = unitOf(c, M, today);
    r.rec = recOf(c, M, today, K, r.unit);
  }
  mc.set(key, r);
  return r;
}
