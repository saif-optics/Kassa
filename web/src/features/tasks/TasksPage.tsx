// Раздел «Задания»: календарь месяца и список заданий и событий. Каждый видит своё: все / его точка / лично он;
// владелец и админ — всё, с фильтрами по точке и исполнителю. Создают, принимают и возвращают задания только owner/admin;
// ответственный берёт в работу и сдаёт с фото, продавец и кассир комментируют и сообщают о проблеме (тип, срочность, фото, памятка).
// Вид «Проблемы» — только проблемы с точки: владелец/админ берёт их в работу со сроком и ответственным. Адрес #tasks?view=problems
// открывает его, #tasks?task=<id> — карточку; оба параметра разбираются вместе и убираются из адреса.
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CalendarPlus, CircleAlert, Clock, Hourglass, ListChecks, Plus, Settings2, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterBar } from "@/components/FilterSheet";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Chip, Tile, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { DUR, EASE } from "@/lib/motion";
import { useAccess } from "@/lib/access";
import { clearHashParams, useHashParams } from "@/lib/go";
import { useIsPhone, useNarrowMain, uiZ } from "@/lib/useMedia";
import { RowHCtx } from "@/features/analytics/Puzzle";
import type { Data } from "@/lib/types";
import { pl } from "@/features/pay/logic";
import { addDays, dayList, diffDays, gridRange, itemsByDay, passFilter, upcoming, ymOf, type CalItem } from "./calendar";
import { CalendarPhone, CalendarPuzzle, type CalP } from "./CalendarView";
import { userName, useUsers, useWho } from "./common";
import { EventDetail, TaskDetail } from "./details";
import { EventSheet, TaskSheet, type TaskInitial } from "./forms";
import { TASK_STASH } from "@/features/chat/logic";
import { ListView } from "./ListView";
import { FormShell, ProblemForm } from "./parts";
import { ProblemsView } from "./ProblemsView";
import { TypesSheet } from "./TypesSheet";
import { activePoints } from "@/lib/closed";
import { MineTile } from "./MineTile";
import { MAXLEN, TASK_POINTS, errMsg, isNewProblem, myStats, problemTypes, taskStats, todayTash, useEvents, useTaskActions, useTasks, type Task } from "./logic";

const ROW = "flex flex-col gap-1.5 @min-[1060px]/main:flex-row @min-[1060px]/main:items-end @min-[1060px]/main:justify-between @min-[1060px]/main:gap-3"; // значение и пояснение: на узких плитках друг под другом
const VIEWKEY = "kassa-web.tasks.view";
type View = "cal" | "list" | "problems";
const isView = (v: unknown): v is View => v === "cal" || v === "list" || v === "problems";
const readView = (): View => { try { const v = localStorage.getItem(VIEWKEY); return isView(v) ? v : "cal"; } catch { return "cal"; } };

function Flt({ value, onChange, items, label }: { value: string; onChange: (v: string) => void; items: { key: string; label: string }[]; label: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-10 w-auto min-w-[140px] rounded-full border-0 bg-muted/70 px-4 text-[13.5px] font-semibold max-sm:w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{items.map((i) => <SelectItem key={i.key} value={i.key}>{i.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function TasksPage({ d }: { d: Data }) {
  const a = useAccess(), admin = a.isAdmin, today = todayTash(), phone = useIsPhone(), narrow = useNarrowMain();
  const [view, setViewS] = useState<View>(readView), [ym, setYmS] = useState(ymOf(today)), [sel, setSel] = useState(today);
  const [filt, setFilt] = useState({ point: "all", user: "all" }), [onlyMine, setOnlyMine] = useState(false);
  const [taskForm, setTaskForm] = useState<string | null>(null), [eventForm, setEventForm] = useState<string | null>(null), [problem, setProblem] = useState(false);
  const [seed, setSeed] = useState<TaskInitial | null>(null);
  const [openTask, setOpenTask] = useState<string | null>(null), [openEvent, setOpenEvent] = useState<string | null>(null), [setup, setSetup] = useState(false);
  const types = useMemo(() => problemTypes(d.rows.settings?.problem_types), [d]);

  const g = useMemo(() => gridRange(ym), [ym]);
  const ew = useMemo(() => {
    const from = g.from < today ? g.from : today, to = g.to > addDays(today, 60) ? g.to : addDays(today, 60);
    return diffDays(to, from) > 400 ? g : { from, to };
  }, [g, today]);
  const q = useTasks(a, g), eq = useEvents(a, ew), act = useTaskActions(a);
  const users = useUsers(a), w = useWho(a, users);
  const eventsOk = eq.data?.ok ?? true;

  // фильтры админа; остальные уже получили от базы только своё
  const lite = useMemo(() => users.map((u) => ({ email: u.email, point: u.point })), [users]);
  const on = admin && (filt.point !== "all" || filt.user !== "all");
  // «только мои» — для владельца и админа; не осталось своих заданий — фильтр не действует (плитки тоже нет)
  const hasMine = admin && !!q.data?.tasks.some((t) => t.mine), mineOn = onlyMine && hasMine;
  const tasks = useMemo(() => (q.data?.tasks || []).filter((t) => (!mineOn || t.mine) && (!on || passFilter(t, filt, lite))), [q.data, mineOn, on, filt, lite]);
  // своих заданий не осталось (удалили, передали другому) — выключаем «только мои», иначе фильтр включится сам при новом задании
  useEffect(() => { if (q.data && !hasMine) setOnlyMine(false); }, [q.data, hasMine]);
  // новые проблемы считаем без «только мои»: у них ещё нет ответственного, а вкладка «Проблемы» показывает все
  const newProblems = useMemo(() => (q.data?.tasks || []).filter((t) => isNewProblem(t) && (!on || passFilter(t, filt, lite))).length, [q.data, on, filt, lite]);
  const events = useMemo(() => (eq.data?.events || []).filter((e) => !on || passFilter(e, filt, lite)), [eq.data, on, filt, lite]);
  const comments = q.data?.comments || [], files = q.data?.files || [];
  // переход по ссылке: #tasks?view=problems (вид) и #tasks?task=<id> (карточка, из колокольчика) — разбираются в одном месте:
  // вид — сразу, карточка — когда задания загружены; затем параметры убираются из адреса одним вызовом (иначе закрытая
  // карточка открывается снова при каждом обновлении заданий). Новый переход — новый hp.
  const hp = useHashParams(), linkTask = hp.get("task"), linkView = hp.get("view"), linkDone = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    if ((!linkTask && !linkView) || linkDone.current === hp) return;
    if (linkTask && !q.data && !q.error) return; // карточку откроем, когда задания загрузятся
    linkDone.current = hp;
    if (isView(linkView)) { setViewS(linkView); try { localStorage.setItem(VIEWKEY, linkView); } catch { /* нет хранилища */ } }
    if (linkTask && q.data?.tasks.some((t) => t.id === linkTask)) setOpenTask(linkTask);
    clearHashParams();
  }, [hp, linkTask, linkView, q.data, q.error]);

  // «Сделать заданием» из чата (#tasks?new=chat): заготовка лежит в sessionStorage, форма открывается с ней
  const linkNew = hp.get("new");
  useEffect(() => {
    if (linkNew !== "chat") return;
    clearHashParams();
    if (!admin) return;
    try {
      const raw = sessionStorage.getItem(TASK_STASH); // убирается при закрытии формы (в режиме разработки эффект идёт дважды)
      const x = raw ? JSON.parse(raw) as Record<string, unknown> : null, str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
      if (x) { setSeed({ title: str(x.title, MAXLEN.title), body: str(x.body, MAXLEN.body), point: typeof x.point === "string" ? x.point : null, notice: str(x.notice, 200) || undefined }); setTaskForm(today); }
    } catch { /* битая заготовка — форма не открывается */ }
  }, [linkNew, admin, today]);

  const st = taskStats(tasks, today);
  const byDay = useMemo(() => itemsByDay(tasks, events, g.from, g.to, today), [tasks, events, g, today]);
  const dayItems = useMemo(() => dayList(tasks, events, sel, today), [tasks, events, sel, today]);
  const soon = useMemo(() => upcoming(events, today), [events, today]);

  const setView = (k: string) => { setViewS(k as View); try { localStorage.setItem(VIEWKEY, k); } catch { /* нет хранилища */ } };
  const setYm = (m: string) => { setYmS(m); setSel(m === ymOf(today) ? today : m + "-01"); };
  // галочка у админа — «Принять» сданное задание (rpc tasks_verify); у проблемы с точки — открыть карточку (срок, ответственный, причина)
  const toggle = async (t: Task) => {
    if (t.source === "seller") { setOpenTask(t.id); return; }
    try { await act.verify(t.id, true); toast.success("Принято"); } catch (e) { toast.error(errMsg(e)); }
  };
  const open = (it: CalItem) => { if (it.kind === "event" && it.event) setOpenEvent(it.event.id); else if (it.task) setOpenTask(it.task.id); };
  const tOpen = (q.data?.tasks || []).find((t) => t.id === openTask) || null, eOpen = (eq.data?.events || []).find((e) => e.id === openEvent) || null;

  // высота ряда пазла от высоты окна, как в Аналитике: четыре ряда помещаются на экран (150–200 px)
  const bodyRef = useRef<HTMLDivElement>(null), rootRef = useRef<HTMLDivElement>(null), [rh, setRh] = useState<number | null>(null);
  useEffect(() => {
    const calc = () => { const el = bodyRef.current; if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY; setRh(Math.round(Math.max(150, Math.min(200, ((window.innerHeight - top) / uiZ() - 40 - 3 * 14) / 4)))); };
    calc(); window.addEventListener("resize", calc);
    const ro = new ResizeObserver(calc); if (rootRef.current) ro.observe(rootRef.current);
    return () => { window.removeEventListener("resize", calc); ro.disconnect(); };
  }, [view, phone, narrow, q.isLoading]);

  const P: CalP = { ym, setYm, sel, setSel, today, byDay, dayItems, upcoming: soon, w, eventsOk, onToggle: toggle, onOpen: open, onAdd: (day) => setTaskForm(day), onAllEvents: () => setView("list"), point: filt.point !== "all" ? filt.point : a.point || "" };
  // новые задания и события — только на работающие сегодня точки (закрытая точка, settings/sales.closed, не предлагается; старые задания видны как есть)
  const env = { users, point: P.point, points: activePoints(TASK_POINTS, d.closed, today) };

  const pointItems = [{ key: "all", label: "Все точки" }, ...TASK_POINTS.map((p) => ({ key: p, label: p }))];
  const userItems = [{ key: "all", label: "Все исполнители" }, ...users.map((u) => ({ key: u.email, label: userName(u) }))];
  const fOn = +(filt.point !== "all") + +(filt.user !== "all") + +mineOn;
  // включение «только мои» сбрасывает точку и исполнителя, чтобы на экране было то же, что посчитано в плитке
  const toggleMine = () => { if (!mineOn) setFilt({ point: "all", user: "all" }); setOnlyMine(!mineOn); };
  const filters = admin ? <>
    <Flt label="Точка" value={filt.point} onChange={(v) => setFilt((f) => ({ ...f, point: v }))} items={pointItems} />
    <Flt label="Исполнитель" value={filt.user} onChange={(v) => setFilt((f) => ({ ...f, user: v }))} items={userItems} />
    {hasMine && <Button type="button" variant={mineOn ? "default" : "secondary"} aria-pressed={mineOn} onClick={toggleMine} className="h-10 rounded-full px-4 text-[13.5px] font-semibold">Только мои</Button>}
  </> : null;
  const violet = "bg-[color-mix(in_srgb,var(--chart-2)_16%,transparent)] text-chart-2 hover:bg-[color-mix(in_srgb,var(--chart-2)_24%,transparent)]";
  const evTitle = eventsOk ? "Новое событие" : "События появятся после обновления базы";

  const gear = <Button variant="secondary" size="icon-lg" className="size-10 rounded-full" aria-label="Настройки заданий" title="Настройки заданий: памятка по проблемам" onClick={() => setSetup(true)}><Settings2 /></Button>;
  const probs = view === "problems"; // у «Проблем» свои фильтры (точка, тип, срочные) — общие фильтры админа не показываем
  const actions = admin ? (phone ? <>
    {gear}
    <Button variant="secondary" size="icon-lg" className={`size-10 rounded-full ${violet}`} aria-label="Новое событие" title={evTitle} disabled={!eventsOk} onClick={() => setEventForm(sel)}><CalendarPlus /></Button>
    <Button size="icon-lg" className="size-10 rounded-full" aria-label="Новое задание" onClick={() => setTaskForm(sel)}><Plus /></Button>
  </> : <>
    {!probs && filters}
    {gear}
    <Button variant="secondary" size="lg" className={`h-10 rounded-full px-4 ${violet}`} title={evTitle} disabled={!eventsOk} onClick={() => setEventForm(sel)}><CalendarDays />Событие</Button>
    <Button size="lg" className="h-10 rounded-full px-4" onClick={() => setTaskForm(sel)}><Plus />Задание</Button>
  </>) : (
    phone ? <Button size="icon-lg" className="size-10 rounded-full" aria-label="Сообщить о проблеме" onClick={() => setProblem((x) => !x)}><TriangleAlert /></Button>
      : <Button size="lg" className="h-10 rounded-full px-4" onClick={() => setProblem((x) => !x)}><TriangleAlert />Сообщить о проблеме</Button>);

  const sub = admin ? "задачи, сроки и события по точкам" : a.point ? `${[a.point, ...a.viewPoints].join(", ")} · ваши и общие` : "ваши и общие задания";
  // на телефоне три вида — без иконок и с узкими отступами, чтобы встали в одну строку и при крупном тексте
  const ic = (I: typeof CalendarDays) => (phone ? null : <I className="size-4" />);
  const mid = <Segments aria-label="Вид" value={view} onChange={setView} dense={phone} className={phone ? "w-full [&>div]:w-full [&_button]:flex-1 [&_button]:justify-center" : undefined}
    items={[{ key: "cal", label: <>{ic(CalendarDays)}Календарь</> }, { key: "list", label: <>{ic(ListChecks)}Список</> },
      { key: "problems", label: <>{ic(TriangleAlert)}Проблемы</>, badge: newProblems || undefined }]} />;

  let k = 0; const nx = () => Math.min(k++, 8);
  const names = st.overNames.slice(0, 2).join(", ") + (st.overNames.length > 2 ? "…" : "");
  const body = q.isLoading ? <div className="grid gap-3"><Skeleton className="h-[420px] rounded-3xl" /></div>
    : q.error ? <p role="alert" className="glass rounded-3xl p-6 text-minus">Не удалось загрузить задания: {errMsg(q.error)}<Button variant="secondary" className="mt-3 block rounded-full" onClick={() => q.refetch()}>Повторить</Button></p>
    : probs ? <ProblemsView tasks={q.data?.tasks || []} files={files} types={types} w={w} a={a} today={today} onOpen={setOpenTask} />
    : view === "list" ? <ListView tasks={tasks} events={events} eventsOk={eventsOk} files={files} w={w} today={today} onOpenEvent={(e) => setOpenEvent(e.id)} onProblems={() => setView("problems")} onOpenTask={setOpenTask} onToggle={toggle}
      extra={admin && phone ? filters : undefined} extraOn={admin && phone ? fOn : 0} />
    : phone || narrow ? <CalendarPhone P={P} />
    : <div ref={bodyRef}><RowHCtx.Provider value={rh}><CalendarPuzzle P={P} /></RowHCtx.Provider></div>;

  return (
    <div ref={rootRef} className="flex flex-col gap-3.5">
      <PageHead compact title="Задания" sub={sub} mid={mid} actions={actions} />
      {/* у «Списка» своя полоса фильтров — на телефоне точка и исполнитель встают в неё, второй кнопки «Фильтры» нет */}
      {admin && phone && !probs && view !== "list" && <FilterBar count={fOn} summary={`${tasks.length} ${pl(tasks.length, "задание", "задания", "заданий")}`}>{filters}</FilterBar>}

      {!probs && hasMine && <MineTile s={myStats(q.data?.tasks || [], today)} on={mineOn} onClick={toggleMine} />}

      {!probs && <div className="grid grid-cols-2 gap-3.5 @min-[640px]/main:grid-cols-4">
        {!phone && <Tile i={nx()} hero icon={CalendarDays}>
          <TileLabel>Открыто</TileLabel>
          <div className={ROW}><TileValue count={st.open} /><TileSub className="mt-0"><span>{st.news} {pl(st.news, "новое", "новых", "новых")}{newProblems ? ` (из них ${newProblems} ${pl(newProblems, "проблема", "проблемы", "проблем")})` : ""} · {st.work} в работе</span></TileSub></div>
        </Tile>}
        <Tile i={nx()} icon={CircleAlert} tone="minus" glow="minus" warn={st.overdue > 0}>
          <TileLabel>Просрочено</TileLabel>
          <div className={ROW}><TileValue count={st.overdue} className={st.overdue ? "text-minus" : undefined} />
            {!phone && <TileSub className="mt-0 min-w-0"><span>{st.overdue ? names : "всё в срок"}</span></TileSub>}</div>
        </Tile>
        <Tile i={nx()} icon={Clock} tone="warn" glow="warn">
          <TileLabel>Срок сегодня</TileLabel>
          <div className={ROW}><TileValue count={st.dueToday} />
            <TileSub className="mt-0">{st.dueTodayHigh ? <Chip tone="warn">{st.dueTodayHigh} {pl(st.dueTodayHigh, "важное", "важных", "важных")}</Chip> : <span>{st.dueToday ? "ничего срочного" : "на сегодня пусто"}</span>}</TileSub></div>
        </Tile>
        {/* на телефоне третья плитка — во всю ширину, чтобы не было дыры */}
        <Tile i={nx()} icon={Hourglass} tone="warn" glow="warn" className={phone ? "col-span-2" : undefined} to={st.check ? () => setView("list") : undefined} label="задания, которые ждут проверки">
          <TileLabel>Ждут проверки</TileLabel>
          <div className={ROW}><TileValue count={st.check} className={st.check ? "text-warn" : undefined} />
            <TileSub className="mt-0 min-w-0"><span>{st.check ? (admin ? "примите или верните" : "сданы владельцу") : "всё проверено"}</span><span className="num">за неделю {st.doneWeek} из {st.base} · {st.pct}%</span></TileSub></div>
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1.5 bg-muted"><motion.i className="block h-full bg-plus" initial={{ width: 0 }} animate={{ width: `${Math.min(100, st.pct)}%` }} transition={{ duration: DUR.slow, ease: EASE.out }} /></span>
        </Tile>
      </div>}

      {!admin && <FormShell open={problem} title="Сообщить о проблеме" onClose={() => setProblem(false)}><ProblemForm types={types} onSave={act.problem} onClose={() => setProblem(false)} /></FormShell>}
      {body}

      <TaskSheet open={taskForm !== null} initial={seed} onClose={() => { setTaskForm(null); setSeed(null); try { sessionStorage.removeItem(TASK_STASH); } catch { /* нет хранилища */ } }} day={taskForm || today} env={env} onSave={act.create} onBatch={act.createBatch} />
      <EventSheet open={eventForm !== null} onClose={() => setEventForm(null)} day={eventForm || today} env={env} onSave={act.createEvent} />
      <TaskDetail t={tOpen} comments={comments.filter((c) => c.task_id === openTask)} files={files.filter((f) => f.task_id === openTask)} w={w} today={today} act={act} onClose={() => setOpenTask(null)} />
      {admin && <TypesSheet open={setup} onClose={() => setSetup(false)} types={types} />}
      <EventDetail e={eOpen} w={w} act={act} onClose={() => setOpenEvent(null)} />
    </div>
  );
}
