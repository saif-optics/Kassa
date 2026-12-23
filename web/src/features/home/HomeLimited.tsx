// «Главная» для кассира, продавца и маркетолога: состав блоков по правам, раскладка без дыр (lib/pack.tsx) на 12, 6 и 2 колонках.
// Макет: hero | столбик месяц + «нужно в день» | требует внимания | столбик «план точки» + «моя точка»; ниже «Мои задания» во всю ширину,
// неделя и последние продажи; внизу разделы.
// С точками просмотра — переключатель точек: цифры по выбранной точке; «Все точки» — только выручка и продажи сводно;
// запись (кнопки «Продажа»/«Расход»), долги и расход дня — только на основной точке.
import { useMemo, type ReactNode } from "react";
import { HandCoins, ListChecks, Plus, Receipt, type LucideIcon } from "lucide-react";
import type { Data } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/Card";
import { PageHead } from "@/components/PageHead";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileTop, TileValue } from "@/components/Tile";
import { Row, RowCell, RowName, Rows } from "@/components/Rows";
import { NAV } from "@/lib/nav";
import { canPerm, canTab, useAccess, useCanGo } from "@/lib/access";
import { ALL, sliceData, usePointSel } from "@/lib/points";
import { PointSwitch } from "@/components/PointSwitch";
import { Pack, useMode, type Group, type Mode } from "@/lib/pack";
import { cn } from "@/lib/utils";
import { myStats, useTasks } from "../tasks/logic";
import { todayTash } from "../kassa/logic";
import { dLongC, isClosed } from "@/lib/closed";
import { MiniRing } from "../plan/parts";
import { pointColor } from "../plan/Points";
import { fmt, fmtM, pctF, plural } from "../plan/logic";
import { payOf } from "../sales/logic";
import { debtsOf } from "../sales/debts";
import { homeData, dateTitle } from "./logic";
import { WeekChart } from "./WeekChart";
import { hashOf } from "@/lib/go";
import { GO, F_SALE, AL_TONE, HeroLine, tint } from "./shared";

type Ic = "tasks" | "exp" | "debt";
const IC: Record<Ic, LucideIcon> = { tasks: ListChecks, exp: Receipt, debt: HandCoins };
interface Al { tone: keyof typeof AL_TONE; icon: Ic; title: string; sub: string; go: string }

const col = (w: number, ...ids: string[]) => ({ w, ids });
/** группы блоков по режимам; отсутствующие блоки отдают место соседям (lib/pack.tsx) */
const LAYOUT: Record<Mode, Group[]> = (() => {
  const wide: Group[] = [
    { h: 2, cols: [col(4, "hero"), col(2, "month", "need"), col(4, "attn"), col(2, "planPt", "mine")] },
    { h: 1, cols: [col(12, "myt")] },
    { h: 2, cols: [col(6, "week"), col(6, "last")] },
    { h: 1, cols: [col(12, "sec")] },
  ];
  return {
    "12w": wide, "12": wide,
    "6": [{ h: 2, cols: [col(6, "hero")] }, { h: 2, cols: [col(3, "month", "need"), col(3, "planPt", "mine")] }, { h: 2, cols: [col(6, "attn")] }, { h: 1, cols: [col(6, "myt")] },
      { h: 2, cols: [col(6, "week")] }, { h: 3, cols: [col(6, "last")] }, { h: 1, cols: [col(6, "sec")] }],
    "2": [{ h: 2, cols: [col(2, "hero")] }, { h: 1, cols: [col(1, "month"), col(1, "need")] }, { h: 2, cols: [col(2, "attn")] }, { h: 1, cols: [col(2, "myt")] }, { h: 1, cols: [col(1, "planPt"), col(1, "mine")] },
      { h: 2, cols: [col(2, "week")] }, { h: 3, cols: [col(2, "last")] }, { h: 1, cols: [col(2, "sec")] }],
  };
})();
const ROWS = "gap-2.5 auto-rows-[minmax(118px,auto)] @min-[640px]/main:gap-4 @min-[640px]/main:auto-rows-[124px] @min-[1024px]/main:auto-rows-[132px] @min-[1600px]/main:auto-rows-[142px]";

export function HomeLimited({ d }: { d: Data }) {
  const today = todayTash(), a = useAccess(), can = useCanGo(), mode = useMode(), tq = useTasks(a);
  // выбор точки (только у роли с точками просмотра); без них — своя точка, как раньше
  const ps = usePointSel(a, d.points), all = ps.multi && ps.value === ALL;
  // основная точка закрыта (settings/sales.closed) и на сегодня, и на вчера: новые записи не вносятся — только просмотр
  const yest = new Date(Date.parse(today + "T12:00:00Z") - 864e5).toISOString().slice(0, 10), shut = !!a.point && isClosed(d.closed, a.point, yest);
  const onMain = ps.onMain && !shut;
  const pt = ps.multi ? (all ? null : ps.value) : a.point;
  const dv = useMemo(() => (ps.multi ? sliceData(d, ps.sel) : d), [d, ps.multi, ps.sel.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const ah = useMemo(() => (ps.multi ? { ...a, point: pt } : a), [a, ps.multi, pt]);
  const seeSales = canPerm(a, "sales_view"), plan = canPerm(a, "plan_view") && !all;
  const h = useMemo(() => homeData(dv, today, { tasks: tq.data?.tasks, comments: tq.data?.comments, access: ah }), [dv, today, tq.data, ah]);
  const t = h.tiles, nav = Object.fromEntries(NAV.map((n) => [n.id, n]));
  const planCol = t.plan.fpct == null ? "var(--primary)" : t.plan.fpct >= 1 ? "var(--plus)" : t.plan.fpct >= 0.85 ? "var(--warn)" : "var(--minus)";
  const chk = (n: number) => `${n} ${plural(n, "чек", "чека", "чеков")}`;
  const dayPay = useMemo(() => { const o: Record<string, number> = {}; dv.sales.filter((x) => x.date === h.lastDay).forEach((x) => Object.entries(payOf(x as Parameters<typeof payOf>[0])).forEach(([n, v]) => (o[n] = (o[n] || 0) + v))); return o; }, [dv, h.lastDay]);
  const secs = h.sections.filter((s) => canTab(a, s.id) && nav[s.id]);
  // «Требует внимания»: просроченные задания, расход дня не внесён, долги (расход и долги — только основной точки)
  const alerts: Al[] = useMemo(() => {
    const out: Al[] = h.alerts.filter((x) => x.icon === "tasks").map((x) => ({ tone: x.tone, icon: "tasks" as const, title: x.title, sub: x.sub, go: hashOf(x.go.tab, x.go.params) }));
    if (onMain && canPerm(a, "exp_add") && pt && !d.entries.some((e) => e.date === today && e.type === "exp" && (!e.branch || e.branch === pt)))
      out.push({ tone: "warn", icon: "exp", title: "Расход дня не внесён", sub: "за сегодня расходов точки нет", go: "sales?sec=exp" });
    if (ps.onMain && canPerm(a, "debts_view")) { // долги закрытой точки остаются видны
      const r = debtsOf(dv.sales as Parameters<typeof debtsOf>[0], today.slice(0, 7) + "-01", today, pt || "all");
      if (r.openCount) out.push({ tone: "minus", icon: "debt", title: `Открытые долги: ${r.openCount}`, sub: fmtM(r.openSum), go: "sales?debts=1" });
    }
    return out;
  }, [h.alerts, a, pt, d, dv, today, onMain, ps.onMain]);
  const showAttn = !all && (canPerm(a, "tasks") || (ps.onMain && canPerm(a, "debts_view")) || (onMain && canPerm(a, "exp_add") && !!pt));

  const nodes: Record<string, ReactNode> = {};
  let k = 0; const nx = () => Math.min(k++, 8);
  if (seeSales) {
    nodes.hero = <Tile i={nx()} hero to={canTab(a, "sales") ? { tab: "sales", params: { day: h.lastDay } } : undefined} label={`продажи за ${h.lbl}`}>
      <TileTop><TileLabel>Выручка {h.lbl}</TileLabel>
        {t.today.deltaPct != null && <Chip tone="plus">{(t.today.deltaPct >= 0 ? "+" : "−") + Math.abs(t.today.deltaPct)}%<span className="ml-1 max-[639px]:hidden">к среднему</span></Chip>}</TileTop>
      <HeroLine data={t.today.spark} />
      <TileBody><TileValue count={t.today.value} />
        <div className="mt-2.5 flex flex-wrap gap-x-3.5 text-[13px] text-white/85 @min-[640px]/main:text-[15px]">
          <span>{chk(t.today.checks)}</span>
          {dayPay["Наличные"] > 0 && <span>нал {fmtM(dayPay["Наличные"])}</span>}
          {dayPay["Терминал"] > 0 && <span className="max-[639px]:hidden">терминал {fmtM(dayPay["Терминал"])}</span>}
          {dayPay["QR/Payme"] > 0 && <span className="max-[639px]:hidden">QR {fmtM(dayPay["QR/Payme"])}</span>}
          {h.lastDay !== today && <span className="max-[639px]:hidden">продаж сегодня нет</span>}
        </div></TileBody>
    </Tile>;
    nodes.month = <Tile i={nx()}>
      <TileTop><TileLabel className="pr-11">Выручка за месяц</TileLabel>{plan && t.plan.pct != null && <span className="absolute top-3.5 right-4 @min-[640px]/main:top-[18px] @min-[640px]/main:right-5 [&>svg]:size-11"><MiniRing p={t.plan.pct} color={planCol} /></span>}</TileTop>
      <TileBody><TileValue count={t.plan.value} format="mln" /><TileSub><span>{h.mChecks ? chk(h.mChecks) : "продаж в месяце нет"}</span></TileSub></TileBody>
    </Tile>;
  }
  if (plan) {
    nodes.need = <Tile i={nx()} tone="warn">
      <TileLabel>Нужно в день</TileLabel>
      <TileBody>{t.plan.needPerDay != null ? <TileValue count={t.plan.needPerDay} compact /> : <TileValue>—</TileValue>}
        <TileSub><span>{t.plan.needPerDay != null ? `до плана ${t.plan.daysLeft} раб. дн.` : t.plan.planTotal ? "месяц закрыт" : "план месяца не задан"}</span></TileSub></TileBody>
    </Tile>;
    if (pt) nodes.planPt = <Tile i={nx()}>
      <TileLabel>План точки · месяц</TileLabel>
      <TileBody>{t.plan.pct != null ? <TileValue>{pctF(t.plan.pct)}</TileValue> : <TileValue>—</TileValue>}
        <TileSub><span>{t.plan.planTotal ? `${fmtM(t.plan.value)} из ${fmtM(t.plan.planTotal)}` : "план месяца не задан"}</span></TileSub></TileBody>
    </Tile>;
  }
  if (pt && seeSales) {
    const avg = t.today.checks ? t.today.value / t.today.checks : 0;
    nodes.mine = <Tile i={nx()}>
      <TileLabel>{ps.multi ? pt : "Моя точка"} · {h.lbl}</TileLabel>
      <TileBody><TileValue>{chk(t.today.checks)}</TileValue>
        <TileSub><span>{t.today.checks ? `средний ${fmt(avg)}` : "чеков пока нет"}</span></TileSub></TileBody>
    </Tile>;
  }
  // «Мои задания»: где я ответственный — сегодня, просрочено, в работе, на проверке; нажатие — раздел «Задания»
  if (canPerm(a, "tasks") && canTab(a, "tasks")) {
    const ms = myStats(tq.data?.tasks || [], today);
    const cell = (n: number, l: string, tone?: string) => (
      <div className="min-w-0"><b className={cn("num block text-[26px] leading-none font-extrabold @min-[640px]/main:text-[30px]", n > 0 && tone)}>{n}</b><span className="mt-1 block truncate text-[13px] text-muted-foreground">{l}</span></div>);
    nodes.myt = <Tile i={nx()} to={{ tab: "tasks" }} label="мои задания" icon={ListChecks} tone={ms.over ? "minus" : "brand"} warn={ms.over > 0}>
      <TileLabel>Мои задания{ms.open || ms.check ? "" : " · пока нет"}</TileLabel>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 pr-12 @min-[640px]/main:grid-cols-4">
        {cell(ms.today, "срок сегодня", "text-warn")}{cell(ms.over, "просрочено", "text-minus")}{cell(ms.work, "в работе")}{cell(ms.check, "на проверке")}
      </div>
    </Tile>;
  }
  if (showAttn) nodes.attn = (
    <Card title="Требует внимания" note={alerts.length ? `${alerts.length} ${plural(alerts.length, "пункт", "пункта", "пунктов")}` : "всё в порядке"} i={nx()} className="gap-2 overflow-hidden @min-[1600px]/main:gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        {alerts.length === 0 && <div className="glass-inner rounded-[18px] px-3.5 py-3 text-[15px] text-muted-foreground">Ничего срочного нет</div>}
        {/* раздел пункта закрыт по правам — это просто сообщение, не кнопка */}
        {alerts.map((x, j) => { const I = IC[x.icon], link = can(x.go), Box = link ? "button" : "div"; return (
          <Box key={j} {...(link ? { type: "button" as const, onClick: GO(x.go) } : {})} className={cn("glass-inner flex min-w-0 shrink-0 items-center gap-3 rounded-[18px] px-3.5 py-1.5 text-left @min-[1600px]/main:py-2.5", link && "transition-colors hover:bg-accent")}>
            <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", AL_TONE[x.tone])}><I className="size-[18px]" strokeWidth={1.9} /></span>
            <span className="min-w-0 flex-1"><b className="block truncate text-[15px] font-bold">{x.title}</b><span className="block truncate text-sm text-muted-foreground">{x.sub}</span></span>
          </Box>); })}
      </div>
    </Card>);
  if (seeSales) {
    nodes.week = <Card title="Выручка за 14 дней" i={nx()}
      note={<span className="inline-flex items-center gap-2">{"7 дн. " + fmtM(h.week.sum)}{h.week.delta != null && <Chip tone={h.week.delta >= 0 ? "plus" : "minus"}>{(h.week.delta >= 0 ? "+" : "−") + Math.abs(h.week.delta)}%</Chip>}</span>}>
      <WeekChart bars={h.week.bars} />
    </Card>;
    nodes.last = <Card title="Последние продажи" action={canTab(a, "sales") ? { label: "Все продажи", onClick: GO("sales") } : undefined} i={nx()} className="gap-1.5">
      {h.last.length ? (
        <Rows cols="1fr 96px auto" phone="1fr auto" fill>
          {h.last.map((s, j) => (
            <Row key={s.id} className={cn(j === 0 && "border-t-0", j > 4 && "@max-[1699px]/main:hidden")}>
              <RowName dot={pointColor(d.points, s.point)} title={s.product} sub={<>{s.when} · {s.point}{s.pay && <span className="sm:hidden"> · {s.pay.toLowerCase()}</span>}</>} />
              {s.pay ? <Chip tone={s.pay === "QR/Payme" ? "info" : "muted"} className="justify-self-start max-sm:hidden">{s.pay}</Chip> : <span className="max-sm:hidden" />}
              <RowCell right>{fmt(s.sum)}</RowCell>
            </Row>))}
        </Rows>
      ) : <p className="py-6 text-center text-muted-foreground">Продаж пока нет</p>}
    </Card>;
  }
  if (secs.length) nodes.sec = (
    <Card title="Разделы" i={nx()} className="gap-2 @min-[640px]/main:py-3.5">
      <div className="grid min-h-0 flex-1 auto-rows-fr gap-2 @min-[640px]/main:gap-2.5" style={{ gridTemplateColumns: mode === "2" ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fit, minmax(190px, 1fr))" }}>
        {secs.map((s) => { const n = nav[s.id], I = n.icon; return (
          <button key={s.id} type="button" onClick={GO(s.id)}
            className="glass-inner relative flex min-w-0 items-center gap-2.5 rounded-[18px] px-3 py-2 text-left transition-[transform,box-shadow] duration-(--dur-fast) hover:-translate-y-0.5 hover:shadow-md active:scale-[.98] @min-[640px]/main:px-3.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-[10px]" style={tint(n.color)}><I className="size-[18px]" strokeWidth={1.9} /></span>
            <span className="min-w-0 flex-1"><b className="block truncate text-[15px] font-bold">{n.label}</b><span className="line-clamp-1 text-[13px] leading-tight text-muted-foreground @min-[640px]/main:text-sm">{s.line}</span></span>
          </button>); })}
      </div>
    </Card>);

  return (
    <div className="flex flex-col gap-4">
      <PageHead eyebrow="Касса оптики" title="Главная" sub={<>{dateTitle(today)}{shut ? <> · точка закрыта {dLongC(d.closed[a.point!])}, только просмотр</> : !onMain && !all && <> · только просмотр</>}</>}
        mid={<PointSwitch s={ps} all={d.points} />} actions={onMain ? <>
        {canPerm(a, "sales_write") && canTab(a, "sales") && <Button size="lg" onClick={GO("sales", F_SALE)}><Plus />Продажа</Button>}
        {canPerm(a, "exp_add") && canTab(a, "sales") && <Button size="lg" variant="secondary" onClick={GO("sales?sec=exp")}><Plus />Расход</Button>}
      </> : undefined} />
      <Pack mode={mode} groups={LAYOUT[mode]} nodes={nodes} className={ROWS} />
    </div>
  );
}
