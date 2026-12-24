// Блоки Главной владельца: «Задания сегодня» (список и короткая строка) и «Расходы сегодня» по точкам.
import { useMemo } from "react";
import { Circle, CircleAlert, CircleCheck, Clock, MessageSquareWarning } from "lucide-react";
import type { Data } from "@/lib/types";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Tile";
import { Row, RowCell, RowName, Rows } from "@/components/Rows";
import { cn } from "@/lib/utils";
import { fmtD, isNewProblem, isOpen, isOverdue, ST, type Task } from "../tasks/logic";
import { mineFirst } from "../tasks/calendar";
import { pointColor } from "../plan/Points";
import { addD, dShort, fmt, plural } from "../plan/logic";
import { dayExpOf, expTitle, expVal, type DayExp } from "../sales/logic";
import { dDiff } from "../pay/logic";
import { hashOf } from "@/lib/go";
import { GO } from "./shared";

/** задание с весом: 0 — просрочено, 1 — срочная проблема, 2 — срок сегодня, 3 — ждёт проверки, 4 — новая проблема */
export type TaskRow = Task & { r: number };

/** задания, которые требуют внимания сегодня: свои первыми, дальше по важности (остальные открытые — в разделе «Задания») */
export function taskList(l: Task[], today: string): TaskRow[] {
  const rank = (x: Task) => isOverdue(x, today) ? 0 : x.source === "seller" && x.urgent && isOpen(x) ? 1 : isOpen(x) && !!x.due && x.due.slice(0, 10) <= today ? 2 : x.status === "done" ? 3 : isNewProblem(x) ? 4 : 9;
  return l.map((x) => ({ ...x, r: rank(x) })).filter((x) => x.r < 9).sort((p, q) => mineFirst(p, q) || p.r - q.r || (p.due || "9").localeCompare(q.due || "9"));
}
const TAG: Record<number, { tag: string; tone: "minus" | "warn" | "info" }> = { 0: { tag: "просрочено", tone: "minus" }, 1: { tag: "срочно", tone: "minus" }, 2: { tag: "сегодня", tone: "info" }, 3: { tag: "проверка", tone: "warn" }, 4: { tag: "новая", tone: "warn" } };
const TONE_TX = { minus: "text-minus", warn: "text-warn", info: "text-primary" } as const;

/** кому задание, словами: личное — ответственный (или «лично»), иначе точка (или «все точки») и ответственный */
const whoLine = (x: Task) => {
  const who = x.mine ? "Вы" : x.assignee;
  return x.scope === "person" ? who || "лично" : `${x.scope === "all" ? "все точки" : x.point || "точка"} · ${who || "без ответственного"}`;
};
/** подпись «моих: N» в заголовке блока заданий Главной (пусто — своих нет) */
export const mineNote = (l: TaskRow[]) => { const n = l.filter((x) => x.mine).length; return n ? `моих: ${n}` : undefined; };

/** строка задания: значок статуса, название, кому · срок, пилюля */
export function TaskLine({ x, today }: { x: TaskRow; today: string }) {
  const tg = TAG[x.r], I = x.r === 3 ? CircleCheck : x.r <= 1 ? CircleAlert : x.r === 4 ? MessageSquareWarning : x.status === "work" ? Clock : Circle;
  const due = x.r === 3 ? ST.done.toLowerCase() : x.due ? (x.r === 0 ? `просрочено ${dDiff(x.due.slice(0, 10), today)} дн.` : "до " + fmtD(x.due.slice(0, 10)).slice(0, 5)) : "без срока";
  return (
    <Row className="min-h-10" to={x.source === "seller" && x.r !== 3 ? { tab: "tasks", params: { view: "problems" } } : { tab: "tasks", params: { task: x.id } }} label={"задание " + x.title}>
      <span className="flex min-w-0 items-center gap-2.5">
        <I className={cn("size-[18px] shrink-0", TONE_TX[tg.tone])} strokeWidth={2} />
        <RowName title={x.title} sub={`${whoLine(x)} · ${due}`} />
      </span>
      <Chip tone={tg.tone} className="justify-self-end">{tg.tag}</Chip>
    </Row>
  );
}

/** пилюли над списком — те же числа, что в разделе «Задания»: срочно — срочные проблемы среди открытых,
 *  проверка — сданные, новые проблемы — все новые, включая срочные (как problemStats.news); пересечение допустимо */
export function TaskChips({ l }: { l: TaskRow[] }) {
  const urgent = l.filter((x) => x.source === "seller" && x.urgent && isOpen(x)).length, check = l.filter((x) => x.status === "done").length, news = l.filter(isNewProblem).length;
  if (!urgent && !check && !news) return null;
  return <span className="flex min-w-0 flex-wrap gap-1.5">{urgent > 0 && <Chip tone="minus">срочно {urgent}</Chip>}{check > 0 && <Chip tone="warn">проверка {check}</Chip>}{news > 0 && <Chip tone="warn">новые проблемы {news}</Chip>}</span>;
}

/** «Задания сегодня» — отдельный блок, когда заданий три и больше; top — сколько строк помещается */
export function TasksCard({ l, today, top, i }: { l: TaskRow[]; today: string; top: number; i: number }) {
  return (
    <Card title="Задания сегодня" mark={mineNote(l)} i={i} className="gap-1.5" action={{ label: l.length > top ? `Все · ещё ${l.length - top}` : "Все", onClick: GO("tasks") }}>
      <div className="-mt-1"><TaskChips l={l} /></div>
      <Rows cols="1fr auto" phone="1fr auto" fill>
        {l.slice(0, top).map((x) => <TaskLine key={x.id} x={x} today={today} />)}
      </Rows>
    </Card>
  );
}

/** короткий блок в один ряд, когда заданий на сегодня нет и тревог мало */
export function TasksCalm({ i }: { i: number }) {
  return (
    <Card title="Задания сегодня" i={i} className="gap-1.5 @min-[640px]/main:py-4" action={{ label: "Все задания", onClick: GO("tasks") }}>
      <div className="glass-inner flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-[18px] px-3.5">
        <CircleCheck className="size-[18px] shrink-0 text-plus" strokeWidth={2} />
        <span className="min-w-0 flex-1 truncate text-[15px]">На сегодня заданий нет</span>
        <Chip tone="plus" className="max-[639px]:hidden">всё спокойно</Chip>
      </div>
    </Card>
  );
}

/** расходы дня по точкам — как в разделе «Продажи» (dayExpOf: все расходы дня, и из Billz, и из резерва); все точки (без расходов —
 *  «расходов нет»), запись без точки — «Общее»; 2–3 крупнейшие записи; сегодня пусто — строка о последнем дне с расходами */
const branchOf = (e: DayExp) => e.branch || "Общее";
export function useDayExp(d: Data, today: string) {
  return useMemo(() => {
    const all = dayExpOf(d).filter((e) => e.date && e.date <= today);
    const by: Record<string, DayExp[]> = {};
    all.filter((e) => e.date === today).forEach((e) => (by[branchOf(e)] ||= []).push(e));
    const rows = [...new Set([...d.points, ...Object.keys(by)])].map((p) => { const l = by[p] || [];
      return { p, sum: l.reduce((s, e) => s + expVal(e), 0), n: l.length, top: [...l].sort((x, y) => expVal(y) - expVal(x)).slice(0, 3) }; });
    const total = rows.reduce((s, r) => s + r.sum, 0);
    const pd = Object.keys(by).length ? null : all.reduce((m, e) => (e.date < today && e.date > m ? e.date : m), "") || null;
    const pl = pd ? all.filter((e) => e.date === pd) : [];
    const prev = pd ? { lbl: pd === addD(today, -1) ? "вчера" : dShort(pd), sum: pl.reduce((s, e) => s + expVal(e), 0), pts: [...new Set(pl.map(branchOf))] } : null;
    return { rows, total, prev };
  }, [d, today]);
}

export function ExpCard({ d, today, i }: { d: Data; today: string; i: number }) {
  const ex = useDayExp(d, today);
  return (
    <Card title="Расходы сегодня" i={i} className="gap-1.5"
      action={<span className="flex items-baseline gap-2 text-sm text-muted-foreground"><span className="max-sm:hidden">по точкам · как в Продажах</span>
        <button type="button" onClick={GO(hashOf("sales", { day: today }))} className="text-[13px] font-semibold text-primary hover:underline max-sm:-my-3 max-sm:min-h-11 max-sm:min-w-11 max-sm:px-1">Журнал дня</button></span>}>
      <Rows cols="1fr auto" phone="1fr auto" fill>
        {ex.rows.map((r) => (
          <Row key={r.p} className="min-h-10" to={{ tab: "sales", params: { day: today, point: r.p === "Общее" ? null : r.p } }} label={"расходы " + r.p}>
            <RowName dot={pointColor(d.points, r.p)} title={<>{r.p}{r.n > 0 && <span className="ml-2 text-[13px] text-muted-foreground">{r.n} {plural(r.n, "запись", "записи", "записей")}</span>}</>}
              sub={r.n ? r.top.map((e) => `${expTitle(e)} ${fmt(expVal(e))}`).join(" · ") : "расходов нет"} />
            <RowCell right className={r.n ? undefined : "font-semibold text-muted-foreground"}>{fmt(r.sum)}</RowCell>
          </Row>))}
        <Row bold className="mt-auto min-h-10 flex-none border-foreground/20">
          <span className="min-w-0 leading-tight">Итого сегодня{ex.prev && <span className="block truncate text-[13px] font-normal text-muted-foreground">{ex.prev.lbl} {fmt(ex.prev.sum)} · {ex.prev.pts.join(", ")}</span>}</span>
          <RowCell right>{fmt(ex.total)}</RowCell></Row>
      </Rows>
    </Card>
  );
}
