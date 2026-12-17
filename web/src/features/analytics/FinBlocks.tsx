// Девять блоков группы «Финансы» (показатели 60–68): тело плиток. Расчёты — в fin.ts, здесь только показ простыми словами.
import { useState, type ReactNode } from "react";
import { Segments } from "@/components/Segments";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { go } from "@/lib/go";
import { cn } from "@/lib/utils";
import { WaterfallC } from "./charts";
import { Dim, Sw } from "./parts";
import { pointColor } from "./base";
import type { FinBackRow, FinBeRow, FinMonth, FinStep } from "./fin";
import { dLong, dShort, fmt, fmtM, MONTHS, pl } from "./util";

/** сумма со знаком и «сум» не добавляем: подпись колонки или текста говорит сама */
const sg = (n: number) => (n < 0 ? "−" : "") + fmt(Math.abs(n));
const tone = (n: number) => (n < 0 ? "text-minus" : n > 0 ? "text-plus" : "");
const monthName = (M: string) => MONTHS[+M.slice(5, 7) - 1] + " " + M.slice(0, 4);

/** короткие подписи столбиков лесенки (полные длинные подписи не помещаются под столбиком) */
const SHORT: Record<string, string> = {
  "Валовая прибыль": "Валовая", "Платежи точек": "Точки", "Расходы дня": "Расх. дня", "Общие расходы": "Общие", "Прочие расходы (Общее)": "Прочие", "Налог с оборота": "Налог", "Бонусы продавцам": "Бонусы",
  "Чистая прибыль": "Чистая", "Наличные продаж": "Нал. продаж", "Другие приходы": "Прочее", "Расходы кассы": "Расходы", "Сдача и размен": "Размен", "До менеджера": "До менедж.", "Менеджеру": "Менедж.", "До кредита": "До кред.",
};
const short = (s: FinStep[]) => s.map((x) => ({ ...x, label: SHORT[x.label] || x.label }));

/** пустая карточка: что не посчиталось и почему */
export const Soft = ({ children }: { children: ReactNode }) => <p className="py-2 text-[13px] leading-snug text-muted-foreground">{children}</p>;

/** подпись + крупное число */
function Big({ label, v, cls, sub }: { label: string; v: ReactNode; cls?: string; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="pz-s">{label}</span>
      <span className={cn("num text-[24px] leading-tight font-bold tracking-tight whitespace-nowrap", cls)}>{v}</span>
      {sub && <span className="pz-s">{sub}</span>}
    </div>
  );
}

/** лесенка: на узком экране прокручивается вбок внутри блока, страница не шире экрана */
function Ladder({ steps, fill }: { steps: FinStep[]; fill?: boolean }) {
  return (
    <div data-scroll-ok className="-mx-1 overflow-x-auto px-1">
      <div style={{ minWidth: steps.length * 56 }}><WaterfallC steps={short(steps)} h={fill ? "fill" : undefined} /></div>
    </div>
  );
}

/** строка «название — значение» для небольших таблиц-списков */
function Kv({ k, v, cls, hint, b }: { k: ReactNode; v: ReactNode; cls?: string; hint?: ReactNode; b?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 text-[13px] last:border-0">
      <span className="min-w-0 text-muted-foreground">{k}{hint && <small className="block text-[11.5px] leading-snug">{hint}</small>}</span>
      <span className={cn("num shrink-0 whitespace-nowrap", b && "font-semibold", cls)}>{v}</span>
    </div>
  );
}

/** на телефоне в карточке перед значением показываем подпись («нужно 12 млн»), в таблице подпись — в заголовке колонки */
const Lb = ({ children }: { children: string }) => <span className="mr-1 text-muted-foreground sm:hidden">{children}</span>;

// ============ 60. P&L ============
/** одна лесенка: слева — что это и итог, справа — график (на узком экране друг под другом) */
function Sec({ title, sub, big, children, chart }: { title: string; sub: string; big: ReactNode; children?: ReactNode; chart: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-x-6 gap-y-2 @min-[1060px]/main:grid-cols-[250px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-2"><div><b className="text-[14.5px]">{title}</b><p className="pz-s">{sub}</p></div>{big}{children}</div>
      <div className="min-w-0">{chart}</div>
    </div>
  );
}
export function BlockPL({ fm }: { fm: FinMonth }) {
  const { money, month } = fm.pl, [fc, setFc] = useState(false);
  if (!money && !month) return <Soft>За {monthName(fm.M)} нет продаж и расходов: считать нечего.</Soft>;
  const col = month ? (fm.live && month.fc && fc ? month.fc : month.cur) : null;
  const per = (net: number, rev: number) => (rev > 0 ? Math.round((net / rev) * 100) : null);
  const p1 = money ? per(money.owner, money.rev) : null, p2 = col ? per(col.net, col.rev) : null;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Sec title="По деньгам" sub="как в «Прибыли собственнику»: что реально заплачено и получено"
        big={money ? <Big label="Остаётся собственнику" v={sg(money.owner)} cls={tone(money.owner)} /> : null}
        chart={money ? <Ladder steps={money.steps} /> : <Soft>Нет цен покупки или выручки: прибыль по деньгам не посчитать.</Soft>}>
        {p1 != null && <p className="pz-s">С каждых 100 сум выручки собственнику остаётся <b className={tone(money!.owner)}>{p1}</b> сум.</p>}
      </Sec>
      <Sec title="По месяцу" sub="все расходы месяца целиком: платежи, налог и бонусы начислены"
        big={col ? <Big label={fm.live && month?.fc && fc ? "Чистая прибыль по прогнозу" : fm.live ? "Чистая прибыль на сегодня" : "Чистая прибыль"} v={sg(col.net)} cls={tone(col.net)} /> : null}
        chart={month && col ? <Ladder steps={col.steps} /> : <Soft>За месяц нет продаж: прибыль по месяцу не посчитать.</Soft>}>
        {month && col && <>
          {fm.live && month.fc && <Segments size="sm" dense aria-label="Месяц идёт" items={[{ key: "now", label: "На сегодня" }, { key: "fc", label: "По прогнозу" }]} value={fc ? "fc" : "now"} onChange={(k) => setFc(k === "fc")} />}
          {p2 != null && <p className="pz-s">С каждых 100 сум выручки остаётся <b className={tone(col.net)}>{p2}</b> сум.{month.repaid > 0 && <> Погашения долгов ({fmt(month.repaid)}) в выручку не входят.</>}</p>}
          {month.noBe && <p className="pz-s text-warn">Постоянные расходы и кредит не заведены: прибыль завышена.</p>}
        </>}
      </Sec>
    </div>
  );
}

// ============ 61. Движение денег ============
export function BlockCash({ fm }: { fm: FinMonth }) {
  const { kassa: k, bank: b, reserve: r } = fm.cash;
  const noData = !k.cashIn && !k.expenses && !k.otherIn && b.start == null;
  if (noData) return <Soft>За {monthName(fm.M)} нет движения по кассе и по счёту.</Soft>;
  return (
    <div className="grid min-w-0 gap-5 @min-[1060px]/main:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] @min-[1060px]/main:gap-8">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div><b className="text-[14.5px]">Касса (наличные)</b><p className="pz-s">{k.start != null ? "начало — остаток прошлого месяца" : k.prevEnd != null ? `начала месяца в записях нет; конец прошлого месяца по расчёту: ${fmt(k.prevEnd)}` : "начала месяца в записях нет, считаем с нуля"}</p></div>
          <Big label="Должно быть на конец" v={sg(k.expected)} />
        </div>
        <Ladder steps={k.steps} />
        {k.actual != null && k.diff != null
          ? <p className="pz-s">По последнему пересчёту: <b className="num">{fmt(k.actual)}</b> · {k.diff === 0 ? "сходится" : k.diff > 0 ? <span className="text-plus">излишек {fmt(k.diff)}</span> : <span className="text-minus">недостача {fmt(-k.diff)}</span>}</p>
          : <p className="pz-s">Пересчёта кассы в этом месяце не было.</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <b className="text-[14.5px]">Расчётный счёт</b>
        {b.start == null || b.end == null ? <Soft>Выписки за месяц нет — по счёту ничего не посчитать.</Soft> : (
          <div className="flex flex-col">
            <Kv k="Было на начало" hint={b.from ? "на " + dShort(b.from) : undefined} v={fmt(b.start)} />
            <Kv k="Поступило на счёт" v={"+" + fmt(b.inn ?? 0)} cls="text-plus" hint="выведено из выписки" />
            <Kv k="Списано со счёта" v={"−" + fmt(b.out)} cls="text-minus" />
            <Kv k="Стало на конец" hint={b.to ? "на " + dShort(b.to) : undefined} v={fmt(b.end)} b />
            <Kv k="Безнал с продаж" v={fmt(b.sales.total)} hint="терминал, QR/Payme, перечисления" />
            {b.gap != null && <Kv k="Разница с поступлением" v={sg(b.gap)} cls={b.gap > 0 ? "text-warn" : ""} hint={b.gap > 0 ? "часть безнала ещё в пути или удержана банком" : "поступило больше, чем безнал с продаж"} />}
          </div>
        )}
        <Kv k="Резерв" v={fmt(r.bal)} hint={r.mIn || r.mOut ? `за месяц: +${fmtM(r.mIn)} −${fmtM(r.mOut)}` : undefined} b />
      </div>
    </div>
  );
}

// ============ 62. Экономика чека ============
export function BlockUnit({ fm }: { fm: FinMonth }) {
  const u = fm.unit, [sel, setSel] = useState("all");
  if (!u) return <Soft>За {monthName(fm.M)} нет продаж: чек не посчитать.</Soft>;
  const key = sel === "all" || !u.pts[sel] ? "all" : sel, r = key === "all" ? u.all : u.pts[key];
  const goods = Math.round((r.avg * u.rates.cogs) / 100), tax = Math.round((r.avg * u.rates.tax) / 100), bonus = r.avg - goods - tax - r.keep;
  const steps: FinStep[] = [{ label: "Средний чек", value: r.avg, type: "start" }, { label: "Товар", value: -goods, type: "minus" }, { label: "Налог", value: -tax, type: "minus" }, { label: "Бонус", value: -bonus, type: "minus" }, { label: "Остаётся", value: r.keep, type: "total" }];
  const over = r.perDay != null && r.factDay >= r.perDay;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {u.order.length > 1 && <Segments size="sm" dense aria-label="Точка" items={[{ key: "all", label: "Все точки" }, ...u.order.map((p) => ({ key: p, label: p }))]} value={key} onChange={setSel} />}
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
        <Big label="С одного чека остаётся" v={fmt(r.keep) + " сум"} cls={tone(r.keep)} sub={`из среднего чека ${fmt(r.avg)} · ${r.checks} ${pl(r.checks, "чек", "чека", "чеков")} за месяц`} />
        {r.perDay != null
          ? <Big label="Чтобы выйти в ноль, нужно чеков в день" v={<>{String(r.perDay).replace(".", ",")} <small className="text-[14px] font-semibold text-muted-foreground">сейчас {String(r.factDay).replace(".", ",")}</small></>} cls={over ? "text-plus" : "text-warn"} sub={over ? "уже больше нужного: точка в плюсе" : r.perMonth != null ? `за месяц — ${r.perMonth} ${pl(r.perMonth, "чек", "чека", "чеков")}` : undefined} />
          : <Big label="Чеков в день до нуля" v="—" sub="нет постоянных расходов" />}
      </div>
      <Ladder steps={steps} />
      <p className="pz-s">Ставки как в «Плане»: товар {String(u.rates.cogs).replace(".", ",")}%, налог {String(u.rates.tax).replace(".", ",")}%, бонус {String(u.rates.bonus).replace(".", ",")}%. Расходы точки за месяц {fmt(r.need)}, рабочих дней {u.workDays}.{r.margin != null && r.gpCheck != null && <> По факту маржа чека {Math.round(r.margin * 100)}% — {fmt(r.gpCheck)} сум до налога и бонуса.</>}</p>
    </div>
  );
}

// ============ 63. Выход в ноль ============
const ST = { ok: ["Вышла в ноль", "bg-plus-soft text-plus"], will: ["Выйдет по прогнозу", "bg-warn-soft text-warn"], no: ["Не выходит", "bg-minus-soft text-minus"] } as const;
const Chip = ({ st }: { st: FinBeRow["st"] }) => st ? <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap", ST[st][1])}>{ST[st][0]}</span> : <Dim />;
export function BlockBe({ fm, points }: { fm: FinMonth; points: string[] }) {
  const be = fm.be;
  if (!be) return <Soft>«Окупаемость» не настроена: в «Плане» нет расходов точек, выход в ноль не посчитать.</Soft>;
  if (be.future) return <Soft>Месяц ещё не начался.</Soft>;
  const cols: RowColumn<FinBeRow>[] = [
    { key: "p", title: "Точка", main: true, cell: (r) => r.p === "Сеть" ? <b>Сеть в целом</b> : <><Sw color={pointColor(points, r.p)} />{r.p}</> },
    { key: "st", title: "Статус", align: "right", cell: (r) => <Chip st={r.st} /> },
    { key: "need", title: "Нужно продать", align: "right", sub: true, cell: (r) => <><Lb>нужно</Lb>{fmt(r.need)}</> },
    { key: "fact", title: "Продано", align: "right", sub: true, cell: (r) => <><Lb>продано</Lb>{fmt(r.fact)}</> },
    ...(be.past ? [] : [{ key: "fc", title: "Прогноз", align: "right" as const, sub: true, cell: (r: FinBeRow) => <><Lb>прогноз</Lb>{fmt(r.forecast)}</> }]),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <RowCards<FinBeRow> columns={cols} rows={[...be.rows, be.net]} rowKey={(r) => r.p} cardsBelow="sm" dense rowClass={(r) => (r.p === "Сеть" ? "font-semibold" : undefined)} />
      <p className="pz-s">«Нужно продать» — выручка, при которой выручка покрывает товар, налог, бонусы, постоянные расходы и кредит. <button type="button" onClick={() => go("plan")} className="font-semibold text-primary underline-offset-2 outline-none max-sm:inline-flex max-sm:min-h-11 max-sm:items-center hover:underline focus-visible:ring-2 focus-visible:ring-primary/40">Подробнее — в Плане</button></p>
    </div>
  );
}

// ============ 64. Кассовый разрыв ============
function Mini({ days }: { days: { d: string; cash: number; bank: number }[] }) {
  const v = days.map((x) => x.cash + x.bank), lo = Math.min(0, ...v), hi = Math.max(0, ...v), W = 300, H = 56, span = hi - lo || 1;
  const X = (i: number) => (v.length > 1 ? (i / (v.length - 1)) * W : 0), Y = (n: number) => 4 + (1 - (n - lo) / span) * (H - 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" preserveAspectRatio="none" role="img" aria-label="Остаток денег по дням до конца месяца">
      <line x1="0" x2={W} y1={Y(0)} y2={Y(0)} stroke="var(--border)" strokeDasharray="4 3" />
      <polyline points={v.map((n, i) => `${X(i).toFixed(1)},${Y(n).toFixed(1)}`).join(" ")} fill="none" stroke="var(--primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {v.map((n, i) => n < 0 && <circle key={i} cx={X(i)} cy={Y(n)} r="2" fill="var(--minus)" />)}
    </svg>
  );
}
export function BlockGap({ fm }: { fm: FinMonth }) {
  const g = fm.gap;
  if (!g) return <Soft>Прогноз денег строится только на идущий месяц. Выберите текущий месяц, чтобы увидеть ближайший разрыв.</Soft>;
  const f = g.first, pocket = f ? (f.pocket === "cash" ? "в кассе" : f.pocket === "bank" ? "на счёте" : "в кассе и на счёте") : "";
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {f ? <Big label="Деньги закончатся" v={dLong(f.d)} cls="text-minus" sub={`${pocket}: касса ${sg(f.cash)}, счёт ${sg(f.bank)}`} />
        : <Big label="До конца месяца" v="разрыва не видно" cls="text-plus" sub={`денег хватает до ${dShort(g.horizon)}`} />}
      <Mini days={g.days} />
      <p className="pz-s">Сейчас: касса {fmt(g.cash0)}, счёт {fmt(g.bank0)}{g.bankDay ? ` (на ${dShort(g.bankDay)})` : ""}. Минимум — {dShort(g.minCash.d)}: касса {sg(g.minCash.v)}; {dShort(g.minBank.d)}: счёт {sg(g.minBank.v)}. Прогноз по платежам и среднему приходу за 4 недели, до конца месяца.</p>
    </div>
  );
}

// ============ 65. Зарплаты в выручке ============
type PayR = NonNullable<FinMonth["pay"]>["rows"][number];
export function BlockPay({ fm, points }: { fm: FinMonth; points: string[] }) {
  const p = fm.pay;
  if (!p || !p.rows.length) return <Soft>Нет платежей-зарплат и бонусов за {monthName(fm.M)}.</Soft>;
  const pct = (x: number | null) => (x == null ? "—" : Math.round(x * 100) + "%");
  const cols: RowColumn<PayR>[] = [
    { key: "p", title: "Точка", main: true, cell: (r) => <><Sw color={pointColor(points, r.p)} />{r.p}</> },
    { key: "pct", title: "Доля выручки", align: "right", cell: (r) => <b>{pct(r.pct)}</b> },
    { key: "fot", title: "Зарплаты и бонусы", align: "right", sub: true, cell: (r) => <><Lb>на зарплаты</Lb>{fmt(r.fot)}</> },
    { key: "rev", title: "Выручка", align: "right", sub: true, cell: (r) => <><Lb>выручка</Lb>{fmt(r.rev)}</> },
    { key: "per", title: "Выручка на продавца", align: "right", sub: true, cell: (r) => r.revPer == null ? <Dim /> : <><Lb>на продавца</Lb>{fmt(r.revPer)}{r.n > 0 && <small className="text-[12px] text-muted-foreground"> · {r.n} чел.</small>}</> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <RowCards<PayR> columns={cols} rows={p.rows} rowKey={(r) => r.p} cardsBelow="sm" dense />
      <p className="pz-s">Всего по сети: зарплаты и бонусы {fmt(p.total.fot)}{p.common > 0 && <> (с общими {fmt(p.common)})</>} — <b>{pct(p.total.pct)}</b> выручки {fmt(p.total.rev)}.</p>
    </div>
  );
}

// ============ 66. Долги покупателей ============
type CustR = FinMonth["cust"]["top"][number];
export function BlockCust({ fm, points }: { fm: FinMonth; points: string[] }) {
  const c = fm.cust;
  if (!c.n) return <Soft>На {dLong(c.asOf)} открытых долгов покупателей нет.</Soft>;
  const cols: RowColumn<CustR>[] = [
    { key: "d", title: "Дата", main: true, cell: (r) => <>{dShort(r.date)} · <Sw color={pointColor(points, r.point)} />{r.point}</> },
    { key: "rest", title: "Остаток", align: "right", cell: (r) => fmt(r.rest) },
    { key: "pr", title: "Товар", sub: true, cell: (r) => <span className="line-clamp-2">{r.product || "—"}</span> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <Big label={`Должны покупатели на ${dShort(c.asOf)}`} v={fmt(c.sum) + " сум"} sub={`${c.n} ${pl(c.n, "долг", "долга", "долгов")} · новых в месяце ${c.newN} на ${fmt(c.newSum)}, закрыто ${c.closedN}`} />
      <b className="text-[12.5px] text-muted-foreground">Самые старые</b>
      <RowCards<CustR> columns={cols} rows={c.top} rowKey={(r) => r.date + r.point + r.product + r.rest} cardsBelow="sm" dense />
    </div>
  );
}

// ============ 67. Наши долги ============
type OurR = FinMonth["ours"]["rows"][number];
export function BlockOurs({ fm }: { fm: FinMonth }) {
  const o = fm.ours;
  if (!o.rows.length) return <Soft>Долгов в «Платежах» нет.</Soft>;
  const cols: RowColumn<OurR>[] = [
    { key: "n", title: "Кому", main: true, cell: (r) => <>{r.name}{r.total > 0 && <small className="block text-[12px] font-normal text-muted-foreground">оплачено {fmtM(r.paid)} из {fmtM(r.total)}</small>}</> },
    { key: "left", title: "Осталось", align: "right", cell: (r) => r.left == null ? <span className="font-normal text-warn">сумма не задана</span> : fmt(r.left) },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <Big label={`Мы должны на ${dShort(o.asOf)}`} v={fmt(o.sum) + " сум"} sub={o.noSum > 0 ? `и ещё ${o.noSum} ${pl(o.noSum, "долг", "долга", "долгов")} без суммы` : undefined} />
      <RowCards<OurR> columns={cols} rows={o.rows} rowKey={(r) => r.id} cardsBelow="sm" dense />
    </div>
  );
}

// ============ 68. Окупаемость ============
function Back({ r, points }: { r: FinBackRow; points: string[] }) {
  const term = r.months != null ? <>{String(r.months).replace(".", ",")} <small className="text-[14px] font-semibold text-muted-foreground">мес.</small></> : r.loss ? "пока убыток" : r.few ? "мало данных" : "—";
  return (
    <div className="glass-inner flex min-w-0 flex-col gap-1.5 rounded-2xl px-4 py-3">
      <b className="text-[14px]"><Sw color={pointColor(points, r.p)} />{r.p}</b>
      <span className={cn("num text-[24px] leading-tight font-bold whitespace-nowrap", r.loss && "text-minus")}>{term}</span>
      <span className="pz-s">{r.months != null ? "столько месяцев вернётся всё вложенное" : r.loss ? "окупаемость не наступает: точка в минусе" : r.few ? "нет полного месяца торговли" : "нужны вложения и прибыль"}</span>
      <div className="mt-1 flex flex-col text-[12.5px]">
        <Kv k="Вложено" v={fmt(r.inv)} />
        {r.left < r.inv && <Kv k="Ещё не возвращено" v={fmt(r.left)} hint={r.leftMonths != null ? `≈ ${String(r.leftMonths).replace(".", ",")} мес.` : undefined} />}
        {r.avg != null && <Kv k="Прибыль в месяц" v={sg(r.avg)} cls={tone(r.avg)} hint={`в среднем по ${r.n} ${pl(r.n, "мес.", "мес.", "мес.")}, до кредита`} />}
      </div>
    </div>
  );
}
export function BlockBack({ fm, points }: { fm: FinMonth; points: string[] }) {
  const b = fm.back;
  if (!b.rows.length) return <Soft>Вложения не заведены: добавьте в «Платежах» долг учредителю точки, и здесь появится срок окупаемости.</Soft>;
  const rows = [...b.rows].sort((x, y) => (x.p === b.main ? -1 : y.p === b.main ? 1 : 0));
  return <div className="grid min-w-0 gap-3 @min-[640px]/main:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">{rows.map((r) => <Back key={r.p} r={r} points={points} />)}</div>;
}
