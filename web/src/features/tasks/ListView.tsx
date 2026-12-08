// Вид «Список»: задания группами — просрочено, сегодня, скоро, без срока (старые), ждут проверки, принято; внизу ближайшие события.
// Новые проблемы без срока здесь не перечисляются — одна строка-ссылка «Новые проблемы: N → Проблемы».
import { useMemo, useState } from "react";
import { ChevronRight, Search, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FilterBar } from "@/components/FilterSheet";
import { Fold } from "@/components/Fold";
import { Segments } from "@/components/Segments";
import { cn } from "@/lib/utils";
import { TONE_COL, isOver, upcoming, type Tone } from "./calendar";
import { DateTile, scopeWords, type Who } from "./common";
import { eventWhen } from "./calendar";
import { PRI, isNewProblem, type CalEvent, type Priority, type Task, type TaskComment, type TaskFile, type useTaskActions } from "./logic";
import { TaskCard } from "./parts";

const GROUPS: { key: string; title: string; tone: Tone }[] = [
  { key: "over", title: "Просрочено", tone: "coral" }, { key: "today", title: "Сегодня", tone: "brand" }, { key: "soon", title: "Скоро", tone: "violet" },
  { key: "none", title: "Без срока", tone: "muted" }, { key: "check", title: "Ждут проверки", tone: "amber" }, { key: "closed", title: "Принято", tone: "green" },
];

export function ListView({ tasks, events, eventsOk, comments, files, w, today, act, onOpenEvent, onProblems }: {
  tasks: Task[]; events: CalEvent[]; eventsOk: boolean; comments: TaskComment[]; files: TaskFile[]; w: Who; today: string; act: ReturnType<typeof useTaskActions>; onOpenEvent: (e: CalEvent) => void; onProblems: () => void;
}) {
  const [pri, setPri] = useState("all"), [text, setText] = useState(""), [openId, setOpenId] = useState<string | null>(null);
  const byTask = useMemo(() => { const m = new Map<string, TaskComment[]>(); comments.forEach((c) => m.set(c.task_id, [...(m.get(c.task_id) || []), c])); return m; }, [comments]);
  const filesBy = useMemo(() => { const m = new Map<string, TaskFile[]>(); files.forEach((f) => m.set(f.task_id, [...(m.get(f.task_id) || []), f])); return m; }, [files]);
  const list = useMemo(() => {
    const s = text.trim().toLowerCase();
    return tasks.filter((t) => (pri === "all" || t.priority === pri) && (!s || (t.title + " " + t.body + " " + (t.assignee || "")).toLowerCase().includes(s)));
  }, [tasks, pri, text]);
  const newProblems = useMemo(() => list.filter(isNewProblem).length, [list]);
  const groups = useMemo(() => {
    const g = (k: string) => {
      const pick = (t: Task) => (t.status === "closed" ? "closed" : t.status === "done" ? "check" : isOver(t, today) ? "over" : !t.due ? "none" : t.due === today ? "today" : "soon");
      const rows = list.filter((t) => !isNewProblem(t) && pick(t) === k);
      const key = (t: Task) => (t.due || "9999") + (t.due_time || "99");
      const at = (t: Task) => String(t.verified_at || t.done_at || "");
      return k === "closed" || k === "check" ? rows.sort((a, b) => (k === "check" ? at(a).localeCompare(at(b)) : at(b).localeCompare(at(a)))) : k === "none" ? rows.sort((a, b) => +!!b.urgent - +!!a.urgent || b.created_at.localeCompare(a.created_at)) : rows.sort((a, b) => key(a).localeCompare(key(b)));
    };
    return GROUPS.map((x) => ({ ...x, rows: g(x.key) })).filter((x) => x.rows.length);
  }, [list, today]);
  const ev = useMemo(() => upcoming(events, today), [events, today]);
  const on = (pri !== "all" ? 1 : 0) + (text.trim() ? 1 : 0);

  return (
    <div className="flex flex-col gap-3.5">
      <FilterBar count={on} summary={`${list.length} ${list.length === 1 ? "задание" : "заданий"}`}>
        <Segments size="sm" aria-label="Важность" value={pri} onChange={setPri} items={[{ key: "all", label: "Любая" }, ...(Object.keys(PRI) as Priority[]).map((p) => ({ key: p, label: PRI[p] }))]} />
        <div className="relative min-w-0 sm:w-64">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Поиск по тексту" aria-label="Поиск" className="h-9 rounded-full pl-9" />
        </div>
      </FilterBar>
      {newProblems > 0 && (
        <button type="button" onClick={onProblems} className="glass flex min-w-0 items-center gap-3 rounded-2xl px-4 py-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-warn-soft text-warn"><TriangleAlert className="size-[18px]" /></span>
          <span className="min-w-0 flex-1"><b className="block text-[14.5px] font-semibold">Новые проблемы: <span className="num">{newProblems}</span></b>
            <span className="block truncate text-[12.5px] text-muted-foreground">{w.me.isAdmin ? "нужны срок и ответственный" : "ждут владельца"}</span></span>
          <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-primary">Проблемы<ChevronRight className="size-4" /></span>
        </button>
      )}
      {!groups.length && !newProblems && <div className="glass rounded-3xl px-4 py-8 text-center text-[13.5px] text-muted-foreground">{tasks.length ? "По фильтрам ничего не найдено" : w.me.isAdmin ? "Заданий пока нет. Нажмите «Задание»" : "Для вас заданий нет. Если что-то не так — нажмите «Сообщить о проблеме»"}</div>}
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 px-1 text-[14px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE_COL[g.tone] }} />{g.title}<span className="num text-[13px] font-semibold text-muted-foreground">· {g.rows.length}</span></h2>
          <Fold id={`tasks.${g.key}`} rows={g.rows} className="flex flex-col gap-2">
            {(sh) => <div className="flex flex-col gap-2">{sh.map((t, j) => <TaskCard key={t.id} t={t} i={j} w={w} comments={byTask.get(t.id) || []} files={filesBy.get(t.id) || []} today={today} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)} act={act} />)}</div>}
          </Fold>
        </section>
      ))}
      <section aria-label="События" className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 px-1 text-[14px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE_COL.violet }} />События<span className="num text-[13px] font-semibold text-muted-foreground">· {eventsOk ? ev.length : 0}</span></h2>
        {!eventsOk ? <p className="px-1 text-[13px] text-muted-foreground">События появятся после обновления базы</p>
          : !ev.length ? <p className="px-1 text-[13px] text-muted-foreground">Ближайших событий нет</p>
          : <Fold id="tasks.events" rows={ev} className="flex flex-col gap-2">
            {(sh) => <div className="flex flex-col gap-2">{sh.map((e) => (
              <button key={e.id} type="button" onClick={() => onOpenEvent(e)} className={cn("glass-inner flex min-w-0 items-center gap-3 rounded-2xl px-3.5 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-primary/40")}>
                <DateTile day={e.starts_on < today ? today : e.starts_on} />
                <span className="min-w-0"><b className="block truncate text-[14px] font-semibold">{e.title}</b><span className="block truncate text-[12.5px] text-muted-foreground">{[eventWhen(e), scopeWords(e, w)].filter(Boolean).join(" · ")}</span></span>
              </button>))}</div>}
          </Fold>}
      </section>
    </div>
  );
}
