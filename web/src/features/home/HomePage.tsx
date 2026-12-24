// Раздел «Главная»: плитки дня, что требует внимания, 14 дней, точки, платежи, задания и расходы сегодня, разделы по важности.
import { useMemo } from "react";
import { CalendarCheck, Calculator, CircleCheck, FileText, Landmark, ListChecks, Plus, ShoppingBag, Target, Wallet, type LucideIcon } from "lucide-react";
import type { Data } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/Card";
import { PageHead } from "@/components/PageHead";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileTop, TileValue } from "@/components/Tile";
import { Row, RowCell, RowName, Rows } from "@/components/Rows";
import { NAV } from "@/lib/nav";
import { canPerm, canTab, useAccess } from "@/lib/access";
import { Pack, useMode, type Group, type Mode } from "@/lib/pack";
import { useTasks, type Task } from "../tasks/logic";
import { cn } from "@/lib/utils";
import { fillLayout, useFillGrid } from "@/lib/fillgrid";
import { useIsPhone, useNarrowMain } from "@/lib/useMedia";
import { todayTash } from "../kassa/logic";
import { MiniRing } from "../plan/parts";
import { pointColor } from "../plan/Points";
import { addD, fmt, fmtM, pctF, planEnv, plural } from "../plan/logic";
import { payOf } from "../sales/logic";
import { addM, dLong as dLongP, dueLeft, monthRows } from "../pay/logic";
import { homeData, dateTitle, type AlertIcon, type AlertItem } from "./logic";
import { WeekChart } from "./WeekChart";
import { hashOf } from "@/lib/go";
import { AL_TONE, F_CASH, F_EXP, F_SALE, GO, HeroLine, tint } from "./shared";
import { HomeLimited } from "./HomeLimited";
import { ExpCard, TaskChips, TaskLine, TasksCalm, TasksCard, taskList, mineNote } from "./blocks";

const AL_ICON: Record<AlertIcon, LucideIcon> = { pay: CalendarCheck, report: FileText, sales: ShoppingBag, cash: Wallet, tasks: ListChecks };
const ROWS = "gap-2.5 auto-rows-[minmax(118px,auto)] @min-[640px]/main:gap-4 @min-[640px]/main:auto-rows-[124px] @min-[1024px]/main:auto-rows-[132px] @min-[1600px]/main:auto-rows-[142px]";
const col = (w: number, ...ids: string[]) => ({ w, ids });
const sgn = (n: number) => (n >= 0 ? "+" : "−") + fmt(Math.abs(n));
const chk = (n: number) => `${n} ${plural(n, "чек", "чека", "чеков")}`;

/** full — заданий 3 и больше: свой блок «Задания сегодня»; mid — 0–2 задания: строки в «Требует внимания»;
 *  calm — тревог 0–1 и заданий нет: «Требует внимания» в один ряд, под ним короткий блок заданий */
type Fill = "full" | "mid" | "calm";

/** раскладка по ширине (lib/pack.tsx: отсутствующий блок отдаёт место соседям) */
function layout(mode: Mode, f: Fill): Group[] {
  const attn = (w: number) => (f === "calm" ? col(w, "attn", "tcalm") : col(w, "attn"));
  if (mode === "12w") return [
    { h: 2, cols: [col(4, "hero"), col(2, "cash", "rs"), col(2, "month", "need"), attn(4)] },
    { h: 2, cols: [col(6, "week"), col(3, "pts"), col(3, "pay")] },
    { h: 3, cols: f === "full" ? [col(4, "tasks"), col(4, "exp"), col(4, "sec")] : [col(6, "exp"), col(6, "sec")] },
  ];
  if (mode === "12") return [
    { h: 2, cols: [col(6, "hero"), attn(6)] },
    { h: 1, cols: [col(3, "cash"), col(3, "month"), col(3, "rs"), col(3, "need")] },
    { h: 2, cols: [col(6, "week"), col(3, "pts"), col(3, "pay")] },
    ...(f === "full" ? [{ h: 2, cols: [col(6, "tasks"), col(6, "exp")] }, { h: 2, cols: [col(12, "sec")] }] : [{ h: 3, cols: [col(6, "exp"), col(6, "sec")] }]),
  ];
  // до 1024: столбиком, малые плитки парами; «Разделы» — под мозаикой
  const n = mode === "6" ? 6 : 2, half = n / 2;
  return [{ h: 2, cols: [col(n, "hero")] }, { h: 1, cols: [col(half, "cash"), col(half, "month")] }, { h: 1, cols: [col(half, "rs"), col(half, "need")] },
    ...(f === "calm" ? [{ h: 1, cols: [col(n, "attn")] }, { h: 1, cols: [col(n, "tcalm")] }] : [{ h: 2, cols: [col(n, "attn")] }]),
    { h: 2, cols: [col(n, "pts")] }, { h: 2, cols: [col(n, "week")] }, { h: 2, cols: [col(n, "pay")] },
    { h: 2, cols: [col(n, "tasks")] }, { h: 2, cols: [col(n, "exp")] }];
}

/** Главная: владелец и админ — полная, остальные роли — по своим правам (HomeLimited) */
export function HomePage({ d }: { d: Data }) {
  return useAccess().isAdmin ? <HomeFull d={d} /> : <HomeLimited d={d} />;
}

/** пункт «Требует внимания»: иконка тона, заголовок и пояснение, сумма справа; big — единственный пункт в высоком блоке,
 *  line — в одну строку (под тревогами строки заданий), tight — без добавочных отступов (блок в один ряд) */
function AlertRow({ x, sum, big, tight, line }: { x: AlertItem; sum: string; big?: boolean; tight?: boolean; line?: boolean }) {
  const I = AL_ICON[x.icon], tx = x.tone === "minus" ? "text-minus" : x.tone === "warn" ? "text-warn" : "text-primary";
  const go = GO(hashOf(x.go.tab, x.go.params), x.go.field);
  if (big) return (
    <button type="button" onClick={go} className="glass-inner flex min-w-0 flex-1 flex-col justify-between gap-2 rounded-[18px] px-4 py-3.5 text-left transition-colors hover:bg-accent">
      <span className="flex min-w-0 items-center gap-3"><span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", AL_TONE[x.tone])}><I className="size-[18px]" strokeWidth={1.9} /></span><b className="min-w-0 truncate text-[15px] font-bold">{x.title}</b></span>
      <span className="line-clamp-3 text-sm text-muted-foreground">{x.sub}</span>
      {sum && <span className={cn("num text-[32px] leading-none font-extrabold", tx)}>{sum}</span>}
    </button>
  );
  if (line) return (
    <button type="button" onClick={go} className="glass-inner flex min-h-10 min-w-0 shrink-0 items-center gap-2.5 rounded-[16px] px-3 py-1 text-left transition-colors hover:bg-accent">
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", AL_TONE[x.tone])}><I className="size-4" strokeWidth={1.9} /></span>
      <span className="min-w-0 flex-1 truncate text-[15px]"><b className="font-bold">{x.title}</b><span className="text-sm text-muted-foreground"> · {x.sub}</span></span>
      {sum && <span className={cn("num hidden shrink-0 text-base font-extrabold @min-[640px]/main:block", tx)}>{sum}</span>}
    </button>
  );
  return (
    <button type="button" onClick={go} className={cn("glass-inner flex min-h-11 min-w-0 shrink-0 items-center gap-3 rounded-[18px] px-3.5 py-1.5 text-left transition-colors hover:bg-accent", !tight && "@min-[1600px]/main:py-2.5")}>
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", AL_TONE[x.tone])}><I className="size-[18px]" strokeWidth={1.9} /></span>
      <span className="min-w-0 flex-1"><b className="block truncate text-[15px] font-bold">{x.title}</b><span className="block truncate text-sm text-muted-foreground">{x.sub}</span></span>
      {sum && <span className={cn("num hidden shrink-0 text-lg font-extrabold @min-[640px]/main:block", tx)}>{sum}</span>}
    </button>
  );
}

function HomeFull({ d }: { d: Data }) {
  const today = todayTash();
  const a = useAccess(), adm = a.isAdmin, seeSales = canPerm(a, "sales_view"); // без права на продажи выручку не показываем
  const mode = useMode(), narrow = useNarrowMain(1024), phone = useIsPhone();
  const tq = useTasks(a); // нет данных заданий (нет права или ошибка) — Главная просто без них
  const tasks = useMemo<Task[] | undefined>(() => tq.data?.tasks, [tq.data]);
  const h = useMemo(() => homeData(d, today, { tasks, comments: tq.data?.comments, access: a }), [d, today, tasks, tq.data, a]);
  // задания, которые ждут внимания сегодня; тревоги по ним показываются строками заданий, в «Требует внимания» — только деньги
  const tl = useMemo(() => taskList(tasks || [], today), [tasks, today]);
  const money = useMemo(() => h.alerts.filter((x) => x.icon !== "tasks"), [h.alerts]);
  const fill: Fill = tl.length >= 3 ? "full" : money.length <= 1 && tl.length === 0 ? "calm" : "mid";
  // «Платежи на неделю» (просрочено и до 7 дней); мало — добираем ближайшие после недели до 4 строк, итог «Нужно» — только по неделе
  const week = useMemo(() => {
    const m = today.slice(0, 7), end = addD(today, 7);
    const all = [addM(m, -2), addM(m, -1), m, addM(m, 1)].flatMap((M) => monthRows(d, M, today))
      .map((r) => (r.notDue ? { ...r, left: dueLeft(r) } : r)) // работа мастера идущего месяца ещё не к оплате
      .filter((r) => r.st !== "ok" && r.left > 0).sort((x, y) => x.due.localeCompare(y.due));
    const rows = all.filter((r) => r.due <= end);
    const extra = rows.length <= 2 ? all.filter((r) => r.due > end).slice(0, 4 - rows.length) : [];
    return { rows: rows.slice(0, 4), extra, more: Math.max(0, rows.length - 4), sum: rows.reduce((s, r) => s + (r.left || r.am.a), 0) };
  }, [d, today]);
  const t = h.tiles, nav = Object.fromEntries(NAV.map((n) => [n.id, n]));
  const planCol = t.plan.fpct == null ? "var(--primary)" : t.plan.fpct >= 1 ? "var(--plus)" : t.plan.fpct >= 0.85 ? "var(--warn)" : "var(--minus)";
  // сквозной номер посадки по порядку чтения
  let k = 0; const nx = () => Math.min(k++, 8);
  // способы оплаты последнего дня для строки под выручкой
  const dayPay = useMemo(() => { const o: Record<string, number> = {}; planEnv(d, today).sales.filter((x) => x.date === h.lastDay).forEach((x) => Object.entries(payOf(x as Parameters<typeof payOf>[0])).forEach(([n, v]) => (o[n] = (o[n] || 0) + v))); return o; }, [d, today, h.lastDay]);
  // суммы справа в пунктах «Требует внимания»: просрочка по платежам и разница кассы
  const lateSum = useMemo(() => [addM(today.slice(0, 7), -2), addM(today.slice(0, 7), -1), today.slice(0, 7)].flatMap((M) => monthRows(d, M, today))
    .filter((r) => (r.st === "late" || r.st === "part") && r.due < today && dueLeft(r) > 0).reduce((s, r) => s + dueLeft(r), 0), [d, today]);
  const alertSum = (x: { icon: AlertIcon }) => x.icon === "pay" && lateSum ? fmtM(lateSum) : x.icon === "cash" && t.cash.diff != null && Math.abs(t.cash.diff) >= 1000 ? sgn(t.cash.diff) : "";
  const secsAll = h.sections.filter((s) => canTab(a, s.id)), secs = phone ? secsAll.slice(0, 8) : secsAll;
  // плитки разделов: рядом с заданиями и расходами (от 1600) — 2 колонки; рядом с расходами — 3; на всю ширину — по месту; уже 1024 — вне мозаики
  const wide = mode === "12w", secCols = narrow ? 0 : wide && fill === "full" ? 2 : fill !== "full" ? 3 : 0;
  const SG = useFillGrid<HTMLDivElement>(secs.length, wide ? 110 : 150, 10, 5, narrow), SL = secCols ? fillLayout(secs.length, secCols) : SG;
  const secCard = () => (
    <Card title="Разделы" note="по важности" i={nx()} className="gap-2.5">
      <div ref={SG.ref} className={cn("grid gap-2 @min-[640px]/main:gap-2.5", !narrow && "min-h-0 flex-1 auto-rows-fr")} style={SL.style}>
        {secs.map((s, j) => { const n = nav[s.id], I = n.icon; return (
          <button key={s.id} type="button" onClick={GO(s.id)} style={SL.span(j)}
            className="glass-inner relative flex min-w-0 items-center gap-2.5 rounded-[18px] px-3 py-2 text-left transition-[transform,box-shadow] duration-(--dur-fast) hover:-translate-y-0.5 hover:shadow-md active:scale-[.98] @min-[640px]/main:px-3.5 @min-[1600px]/main:gap-2 @min-[1600px]/main:px-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-[10px]" style={tint(n.color)}><I className="size-[18px]" strokeWidth={1.9} /></span>
            <span className="min-w-0 flex-1"><b className="block truncate text-[15px] font-bold">{n.label}</b><span className="line-clamp-2 text-[13px] leading-tight text-muted-foreground @min-[640px]/main:text-sm">{s.line}</span></span>
            {s.badge > 0 && <span className="num absolute top-1.5 right-1.5 grid min-w-5 place-items-center rounded-full bg-minus px-1.5 text-xs leading-5 font-bold text-white">{s.badge}</span>}
          </button>); })}
      </div>
    </Card>
  );
  const payTitle = week.extra.length ? "Платежи" : "Платежи на неделю";

  const nodes: Record<string, React.ReactNode> = {
    hero: seeSales ? <Tile i={nx()} hero to={canTab(a, "sales") ? { tab: "sales", params: { day: h.lastDay } } : undefined} label={`продажи за ${h.lbl}`}>
      <TileTop><TileLabel>Выручка {h.lbl}</TileLabel>
        {t.today.deltaPct != null && <Chip tone="plus">{(t.today.deltaPct >= 0 ? "+" : "−") + Math.abs(t.today.deltaPct)}%<span className="ml-1 max-[639px]:hidden">к среднему</span></Chip>}</TileTop>
      <HeroLine data={t.today.spark} />
      <TileBody><TileValue count={t.today.value} />
        <div className="mt-2.5 flex flex-wrap gap-x-3.5 text-[13px] text-white/85 @min-[640px]/main:text-[15px]">
          <span>{chk(t.today.checks)}{t.today.points ? ` · ${t.today.points} ${plural(t.today.points, "точка", "точки", "точек")}` : ""}</span>
          {dayPay["Наличные"] > 0 && <span>нал {fmtM(dayPay["Наличные"])}</span>}
          {dayPay["Терминал"] > 0 && <span className="max-[639px]:hidden">терминал {fmtM(dayPay["Терминал"])}</span>}
          {dayPay["QR/Payme"] > 0 && <span className="max-[639px]:hidden">QR {fmtM(dayPay["QR/Payme"])}</span>}
          {h.lastDay !== today && <span className="max-[639px]:hidden">продаж сегодня нет</span>}
        </div></TileBody>
    </Tile> : null,
    cash: seeSales && adm ? <Tile i={nx()} warn={t.cash.diff != null && t.cash.diff <= -1000} to={{ tab: "kassa" }} label="кассу" icon={Wallet} tone="brand" glow={t.cash.diff != null && t.cash.diff <= -1000 ? "minus" : t.cash.diff != null && t.cash.diff >= 1000 ? "warn" : null}>
      <TileLabel>{t.cash.fact ? "Наличные в кассе" : "Должно быть на руках"}</TileLabel>
      <TileBody><TileValue count={t.cash.value} compact />
        <TileSub>{t.cash.fact ? <><Chip tone={t.cash.ok ? "plus" : t.cash.diff! < 0 ? "minus" : "warn"}>{t.cash.diffLabel}</Chip>{!t.cash.ok && <span className="ml-1.5 text-[12.5px] font-semibold text-primary">Разобраться →</span>}</> : <span>касса не пересчитана</span>}</TileSub></TileBody>
    </Tile> : null,
    month: seeSales ? <Tile i={nx()}>
      <TileTop><TileLabel className="pr-11">Выручка за месяц</TileLabel>{t.plan.pct != null && <span className="absolute top-3.5 right-4 @min-[640px]/main:top-[18px] @min-[640px]/main:right-5 [&>svg]:size-11"><MiniRing p={t.plan.pct} color={planCol} /></span>}</TileTop>
      <TileBody><TileValue count={t.plan.value} format="mln" />
        <TileSub>{t.plan.pct != null ? <span>{pctF(t.plan.pct)} плана{h.plan.S && !h.plan.K.past ? ` · ${fmtM(h.plan.S.pace)} в день` : ""}</span> : <span>план месяца не задан</span>}</TileSub></TileBody>
    </Tile> : null,
    rs: seeSales && adm ? <Tile i={nx()} to={{ tab: "report" }} label="отчёт по расчётному счёту" icon={Landmark} tone="info">
      <TileLabel>Расчётный счёт</TileLabel>
      <TileBody>{t.rs.value != null ? <TileValue count={t.rs.value} compact /> : <TileValue className="text-base font-semibold tracking-normal @min-[640px]/main:text-base">нет данных в выписке</TileValue>}
        <TileSub>{t.rs.nextPay ? <Chip tone="warn" className="min-w-0 shrink"><span className="truncate">{t.rs.nextPay.name} · {t.rs.nextPay.days <= 0 ? "сегодня" : `${t.rs.nextPay.days} дн.`}</span></Chip>
          : t.rs.value == null ? <span>выписки пока нет</span> : <span>платежей впереди нет</span>}</TileSub></TileBody>
    </Tile> : null,
    need: seeSales ? <Tile i={nx()} to={canTab(a, "plan") ? { tab: "plan" } : undefined} label="план" icon={Target} tone="warn">
      <TileLabel>Нужно в день</TileLabel>
      <TileBody>{t.plan.needPerDay != null ? <TileValue count={t.plan.needPerDay} compact /> : <TileValue>—</TileValue>}
        <TileSub><span>{t.plan.needPerDay != null ? `до плана ${t.plan.daysLeft} раб. дн.` : t.plan.planTotal ? "месяц закрыт" : "план месяца не задан"}</span></TileSub></TileBody>
    </Tile> : null,

    // «Требует внимания»: деньги; при 0–2 заданиях — и строки заданий под ними
    attn: <Card title="Требует внимания" note={money.length ? `${money.length} ${plural(money.length, "пункт", "пункта", "пунктов")}` : "всё в порядке"} i={nx()} className={cn("gap-2 overflow-hidden", fill === "calm" ? "@min-[640px]/main:py-4" : "@min-[1600px]/main:gap-3")}>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        {money.length === 0 && <div className={cn("glass-inner flex min-h-11 items-center gap-3 rounded-[18px] px-3.5 py-1.5", fill === "full" && "flex-1")}>
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-plus-soft text-plus"><CircleCheck className="size-[18px]" strokeWidth={1.9} /></span>
          <span className="min-w-0 flex-1"><b className="block truncate text-[15px] font-bold">Ничего срочного нет</b><span className="block truncate text-sm text-muted-foreground">платежи в срок, касса сходится</span></span>
        </div>}
        {money.map((x, j) => <AlertRow key={j} x={x} sum={alertSum(x)} big={fill === "full" && money.length === 1} tight={fill === "calm"} line={fill === "mid"} />)}
      </div>
      {fill === "mid" && tasks && <div className="flex shrink-0 flex-col gap-0.5">
        <header className="flex items-baseline justify-between gap-3"><h3 className="min-w-0 truncate text-base font-bold">Задания на сегодня{mineNote(tl) && <span className="ml-2 text-[13px] font-semibold text-muted-foreground">{mineNote(tl)}</span>}</h3>
          <span className="flex min-w-0 flex-1 justify-end"><TaskChips l={tl} /></span>
          <button type="button" onClick={GO("tasks")} className="shrink-0 text-[13px] font-semibold text-primary hover:underline">Все задания</button></header>
        <Rows cols="1fr 110px" phone="1fr auto" className="[&>*]:min-h-9">
          {tl.length === 0 ? <Row className="min-h-9"><RowName title="Задания на сегодня: 0" sub="всё спокойно" /><Chip tone="plus" className="justify-self-end">чисто</Chip></Row>
            : tl.map((x) => <TaskLine key={x.id} x={x} today={today} />)}
        </Rows>
      </div>}
    </Card>,
    tcalm: fill === "calm" && tasks ? <TasksCalm i={nx()} /> : null,

    pts: seeSales ? <Card title={`Точки ${h.lbl}`} note={h.pts.length ? "выручка" : undefined} i={nx()} className="gap-1.5">
      {h.pts.length ? (
        <Rows cols="1fr auto" phone="1fr auto" fill>
          {h.pts.map((o) => (
            <Row key={o.p}>
              <RowName dot={pointColor(d.points, o.p)} title={o.p} sub={o.checks + (o.seller ? " · " + o.seller : "") + (o.planPct ? ` · ${o.planPct} плана` : "")} />
              <RowCell right>{fmt(o.r)}</RowCell>
            </Row>))}
          <Row bold className="mt-auto flex-none border-foreground/20"><span>{h.ptTotalLabel}</span><RowCell right>{fmt(adm ? h.dayRev : h.ptDayRev)}</RowCell></Row>
        </Rows>
      ) : <p className="py-6 text-center text-muted-foreground">Продаж пока нет</p>}
    </Card> : null,
    week: seeSales ? <Card title="Выручка за 14 дней" i={nx()}
      note={<span className="inline-flex items-center gap-2">{"7 дн. " + fmtM(h.week.sum)}{h.week.delta != null && <Chip tone={h.week.delta >= 0 ? "plus" : "minus"}>{(h.week.delta >= 0 ? "+" : "−") + Math.abs(h.week.delta)}%</Chip>}</span>}>
      <WeekChart bars={h.week.bars} />
    </Card> : null,

    pay: adm ? <Card title={payTitle} i={nx()} className="gap-1.5"
      action={week.extra.length ? <span className="flex items-baseline gap-2 text-sm text-muted-foreground">ближайшие<button type="button" onClick={GO("pay")} className="text-[13px] font-semibold text-primary hover:underline">Все</button></span> : { label: "Все", onClick: GO("pay") }}>
      {week.rows.length + week.extra.length ? (
        <Rows cols="1fr auto" phone="1fr auto" fill>
          {[...week.rows, ...week.extra].map((r) => { const late = r.due < today;
            return (<Row key={r.it.id + r.due}>
              <RowName title={r.it.name} sub={dLongP(r.due) + (late ? " · просрочено" : "")} />
              <RowCell right className={late ? "text-minus" : undefined}>{fmt(r.left || r.am.a)}</RowCell>
            </Row>); })}
          <Row bold className="mt-auto flex-none border-foreground/20"><span>{week.extra.length ? "За неделю" : `Нужно${week.more ? ` · ещё ${week.more}` : ""}`}</span><RowCell right>{fmt(week.sum)}</RowCell></Row>
        </Rows>
      ) : <p className="py-6 text-center text-muted-foreground">Платежей на неделю нет</p>}
    </Card> : null,

    tasks: fill === "full" ? <TasksCard l={tl} today={today} top={mode === "12w" ? 6 : 4} i={nx()} /> : null,
    exp: adm ? <ExpCard d={d} today={today} i={nx()} /> : null,
    sec: narrow ? null : secCard(),
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHead eyebrow="Касса оптики" title="Главная" sub={dateTitle(today)} actions={<>
        {canTab(a, "sales") && <Button size="lg" onClick={GO("sales", F_SALE)}><Plus />Продажа</Button>}
        {canTab(a, "kassa") && <Button size="lg" variant="secondary" onClick={GO("kassa", F_EXP)}><Plus />Расход</Button>}
        {canTab(a, "kassa") && <Button size="lg" variant="secondary" onClick={GO("kassa", F_CASH)}><Calculator />Пересчитать кассу</Button>}
      </>} />
      <Pack mode={mode} groups={layout(mode, fill)} nodes={nodes} className={ROWS} />
      {narrow && secCard()}
    </div>
  );
}
