// Формат данных тот же, что у рабочего сайта: таблица public.docs (col, id, data jsonb).

export type PayKind = "fixed" | "plan" | "debt";
export type PaySrc = "bank" | "cash" | "founder";
export type PayCat = "credit" | "rent" | "tax" | "salary" | "service" | "utility" | "debt" | "other";

/** payments/<id> — постоянный, разовый платёж или долг */
export interface PayItem {
  id: string;
  name: string;
  kind: PayKind;
  cat: PayCat;
  amount?: number;
  usd?: number;
  rate?: number;
  auto?: "tax";
  pct?: number;
  day?: number;
  freq?: "month" | "year";
  mon?: number;
  date?: string;
  from?: string;
  to?: string;
  src: PaySrc;
  point?: string;
  match?: string;
  total?: number;
  totalUsd?: number;
  paid0?: number;
  pays?: { date: string; amount: number; note?: string }[];
  note?: string;
  on?: boolean;
  /** платится из наличных самой точки: сопоставление как у обычного платежа, в прогноз общей кассы не входит */
  local?: boolean;
  /** false — строка зарплаты не считается человеком в «Выручке на сотрудника» (№71): разовое доначисление уволенному, подрядчик вроде доставщика;
   *  на платежи, P&L и №65 не влияет */
  head?: boolean;
  /** долг, который копится: начисление в месяц (сум); итог долга = total + accrue × месяцев от from до текущего (или to) включительно */
  accrue?: number;
  /** объединение долгов одного кредитора (например "founder" — учредителю, по строке на точку) */
  group?: string;
  createdAt?: number;
  updatedAt?: number;
}

/** paymarks/<id>_<YYYY-MM> — оплачено вручную (amount) и своя сумма на месяц (plan) */
export interface PayMark {
  amount?: number;
  plan?: number;
  /** надбавки (плюс) и штрафы (минус) за месяц: к базовой сумме, если нет своей суммы месяца */
  adj?: { n: string; a: number }[];
  date?: string;
  at?: number;
  /** зафиксированный KPI месяца (кнопка владельца): строка зарплаты берёт его вместо живого расчёта */
  kpi?: { lens: number; planBonus: number; pending: number; at?: number };
  /** зафиксированная работа мастера за месяц (та же кнопка, что у KPI): sum — начислено, by — по точкам продажи (для P&L),
   *  items — какие чеки вошли и по какой ставке за пару (у возврата — с минусом): по ним чек не оплачивается дважды, а возврат снимает ровно начисленное */
  master?: { sum: number; pending: number; by?: Record<string, number>; items?: Record<string, number>; at?: number };
}

export interface Sale {
  id: string;
  date: string;
  point: string;
  sum: number;
  pay: string;
  pays?: Record<string, number> | null;
  createdAt?: number;
}

/** entries/<id> — расход или приход Кассы */
export interface Entry {
  id: string;
  date: string;
  name: string;
  type: "exp" | "inc";
  cat?: string;        // op — операционный, oth — прочий
  kind?: string;       // bc — остаток Б/Ч дня, rsv — пополнение резерва
  from?: string;       // для rsv: kassa — из кассы, out — со стороны
  fund?: string;       // reserve — оплачено из резерва
  tag?: string;
  amount?: number;
  fact?: number;
  branch?: string;
  source?: string;
  by?: string;         // billz — запись пришла из Billz
  note?: string;
  bz?: { cat?: string; sub?: string | null; top?: string };
  createdAt?: number;
}
export interface Template { id: string; type?: "exp" | "inc"; name: string; amount?: number; cat?: string; branch?: string; fund?: string; tag?: string; order?: number }
export interface CashRec { amount: number; at: number; month?: string; expected?: number }
export interface BcDoc { id: string; date: string; p?: number; y?: number }

export interface BankDay {
  id: string;
  bank?: { a: number; n: string }[];
}

export interface Data {
  /** все документы по коллекциям: rows[col][id] = data — для разделов, которым нужны свои коллекции */
  rows: Record<string, Record<string, Record<string, unknown>>>;
  cash: { amount: number; updatedAt: number; month?: string } | null;
  cashlog: CashRec[];
  templates: Template[];
  bc: BcDoc[];
  items: Record<string, PayItem>;
  marks: Record<string, PayMark>;
  sales: Sale[];
  entries: Entry[];
  report: Record<string, BankDay>;
  points: string[];
  /** закрытые точки (settings/sales.closed): точка → последняя рабочая дата; пусто — все точки работают */
  closed: Record<string, string>;
}

// ---------- KPI продавцов: docs settings/kpi (расчёт — features/pay/kpiLogic.ts) ----------
/** режим точки: off — KPI не считается, shared — бонус дня делится поровну, shift — продавец дня по графику смен */
export type KpiMode = "off" | "shared" | "shift";
/** строка шкалы: цена одной линзы меньше to (null — без верхней границы) → a сум за линзу */
export interface KpiBand { to: number | null; a: number }
/** график «N через N»: продавец дня = order[floor((дата − anchor) / days) mod order.length]; override — продавец конкретного дня */
export interface KpiShift { anchor: string; order: string[]; days: number; override?: Record<string, string> }
/** где и когда числится продавец; from/to — даты YYYY-MM-DD включительно, null — без границы */
export interface KpiPeriod { point: string | null; from?: string | null; to?: string | null }
/** продавец KPI: sid — свой id (ключ всех расчётов); email — почта входа (только в документе владельца);
 *  pay — id строки зарплаты (payments, cat salary); emp — id сотрудника Face ID (подсказка, на расчёт не влияет) */
export interface KpiSeller extends KpiPeriod { sid: string; email?: string; pay?: string; emp?: string; extra?: KpiPeriod[] }
export interface KpiCfg {
  scale: KpiBand[];
  planBonus: number;
  points: Record<string, KpiMode>;
  shifts: Record<string, KpiShift>;
  sellers: KpiSeller[];
  /** у ограниченной роли: sid вошедшего продавца (из урезанного документа), null — связки нет */
  me?: string | null;
  updatedAt?: number;
}

// ---------- Работа мастера: docs settings/master (расчёт — features/pay/masterLogic.ts); читают только owner и admin ----------
/** получатель работы мастера: pay — id строки зарплаты (payments, cat salary), point — точка продажи; from/to — даты продаж включительно, null — без границы */
export interface MasterWorker { pay: string; point: string; from?: string | null; to?: string | null }
/** чек, включённый владельцем вручную: k — ключ чека, at — день включения (от него зависит месяц начисления); null — прежняя запись без даты */
export interface MasterForce { k: string; at: string | null }
export interface MasterCfg {
  /** шкала за пару: цена пары без платы мастеру меньше to (null — без верхней границы) → a сум мастеру */
  scale: KpiBand[];
  /** где считается; нет ни одной точки — функция выключена */
  points: Record<string, boolean>;
  /** первая дата продаж, за которую начисляется */
  from: string;
  workers: MasterWorker[];
  /** ручные поправки по ключу чека: skip — не считать; force — начислить чек, который сам не начисляется (долг, «проверить возврат», «с нашей оправой»).
   *  Один ключ в обоих списках не бывает: при чтении остаётся skip */
  skip: string[];
  force: MasterForce[];
  updatedAt?: number;
}

// ---------- Окупаемость точек: docs settings/breakeven (расчёт — features/plan/beLogic.ts) ----------
/** статьи расходов точки: оклады, аренда, свет и коммунальные, сервисы и налоги с ФОТ, прочее, расходы дня; credit — платёж по кредиту */
export type BeArt = "salary" | "rent" | "utility" | "service" | "other" | "day" | "credit";
/** переменные расходы, % от выручки: товар (себестоимость), налог с оборота, бонус продавцам */
export interface BeRates { cogs: number; tax: number; bonus: number }
/** ручные суммы статей за месяц (сум): заменяют автоматическое значение; нет ключа — автоматически */
export type BeManual = Partial<Record<BeArt, number>>;
/** settings/breakeven: rates — только заданные владельцем проценты (остальные — по умолчанию);
 *  alloc — как делить общие расходы и общий кредит: по выручке прошлого месяца или поровну;
 *  points[P].manual — ручные статьи точки (credit — свой кредит точки); common.manual — ручные статьи общих;
 *  credit.manual — общий кредит сети в месяц (null — из «Платежей») */
export interface BeCfg {
  rates: Partial<BeRates>;
  alloc: "revenue" | "equal";
  points: Record<string, { manual: BeManual }>;
  common: { manual: BeManual };
  credit: { manual: number | null };
  updatedAt?: number;
}
