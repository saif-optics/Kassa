// Расчёты и работа с базой раздела «Задания» (перенос dev/tasks/tasks.js + календарь).
// Админ (owner/admin) читает и пишет таблицы tasks / task_comments / task_files / cal_events напрямую (RLS), ограниченная роль — только через RPC
// tasks_visible / cal_events_visible / tasks_comment / tasks_problem2 / tasks_take / tasks_finish / tasks_attach.
// С 08.12.2026 (миграция 20261208_01): срок и ответственный обязательны, сдача с фото-доказательством, приёмка владельцем (closed).
// С 08.12.2026 (миграция 20261208_02): проблему с точки владелец/админ берёт в работу со сроком и ответственным (tasks_problem_take);
// без срока закрыть — только с причиной. Пока миграция не применена, раздел работает по старой схеме. В демо данные берутся из demo.ts (в памяти).
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { canPerm, myPoints, type Access } from "@/lib/access";
import { client, isDemo } from "@/lib/source";
import { gridRange, lc, visibleTo } from "./calendar";
import { removeObjects, uploadFiles } from "./files";
import { markRemoved } from "@/lib/removed";

export const TASK_POINTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
export type Priority = "low" | "normal" | "high";
/** new — новое, work — в работе, done — сделано и ждёт проверки, closed — принято владельцем */
export type Status = "new" | "work" | "done" | "closed";
/** кому видно: все сотрудники с правом «Задания», сотрудники одной точки, один человек (и админы) */
export type Scope = "all" | "point" | "person";
export type PType = "cash" | "terminal" | "goods" | "client" | "place" | "other";
export interface Task {
  id: string; scope: Scope; point: string | null; title: string; body: string; priority: Priority; due: string | null; due_time?: string | null; assignee: string | null; assignee_email?: string | null;
  status: Status; source: "owner" | "seller"; created_by?: string | null; created_label?: string;
  created_at: string; updated_at: string; done_at: string | null;
  /** тип и срочность проблемы с точки */
  ptype?: PType | null; urgent?: boolean;
  verified_at?: string | null; verified_by?: string | null;
  /** вошедший — ответственный (для не-админа приходит с сервера, почта не отдаётся) */
  mine?: boolean;
}
export interface CalEvent {
  id: string; title: string; body: string; starts_on: string; start_time: string | null; ends_on: string | null; end_time: string | null; all_day: boolean;
  scope: Scope; point: string | null; assignee_email?: string | null; kind: string | null; color?: string | null; created_at?: string;
}
export type CommentKind = "comment" | "problem" | "done" | "return";
export interface TaskComment { id: string; task_id: string; author_email?: string | null; author_label: string | null; kind: CommentKind; body: string; created_at: string }
export interface TaskFile { id: string; task_id: string; comment_id: string | null; path: string; name: string; size: number; mime: string; created_at: string }
export interface TasksData { tasks: Task[]; comments: TaskComment[]; files: TaskFile[] }
export interface EventsData { events: CalEvent[]; ok: boolean }

export const PRI: Record<Priority, string> = { high: "Срочно", normal: "Обычное", low: "Не горит" };
export const ST: Record<Status, string> = { new: "Новое", work: "В работе", done: "Ждёт проверки", closed: "Принято" };
export const SCOPE_NAME: Record<Scope, string> = { all: "Все", point: "Точка", person: "Человек" };
export const KINDS: Record<string, string> = { meeting: "Собрание", delivery: "Поставка", salary: "Зарплата", other: "Другое" };
export const MAXLEN = { title: 200, body: 4000, assignee: 80, comment: 2000, hint: 1000 };

/** типы проблем с точки; памятка «Что делать» — settings/problem_types (заполняет владелец) */
export const PTYPES: { key: PType; name: string }[] = [
  { key: "cash", name: "Касса" }, { key: "terminal", name: "Терминал" }, { key: "goods", name: "Товар" },
  { key: "client", name: "Клиент" }, { key: "place", name: "Помещение" }, { key: "other", name: "Другое" },
];
export const PTYPE_NAME = Object.fromEntries(PTYPES.map((p) => [p.key, p.name])) as Record<PType, string>;
export interface ProblemType { key: PType; name: string; hint: string }
/** памятка из документа settings/problem_types: {types:[{key,name,hint}]} (или сразу массив); недостающие типы — с пустой памяткой */
export function problemTypes(doc: unknown): ProblemType[] {
  const raw = Array.isArray(doc) ? doc : doc && typeof doc === "object" && Array.isArray((doc as { types?: unknown }).types) ? (doc as { types: unknown[] }).types : [];
  const by = new Map<string, { name?: unknown; hint?: unknown }>();
  raw.forEach((x) => { if (x && typeof x === "object" && typeof (x as { key?: unknown }).key === "string") by.set((x as { key: string }).key, x as { name?: unknown; hint?: unknown }); });
  return PTYPES.map((p) => { const x = by.get(p.key); return { key: p.key, name: typeof x?.name === "string" && x.name.trim() ? x.name : p.name, hint: typeof x?.hint === "string" ? x.hint : "" }; });
}

export const todayTash = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
export const fmtD = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "");
export const fmtT = (t: string) => { const d = new Date(t); return isNaN(+d) ? "" : d.toLocaleString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
/** проблема с точки, которую ещё не взяли в работу (нет срока) — ждёт решения владельца */
export const isNewProblem = (t: Pick<Task, "source" | "status" | "due">) => t.source === "seller" && t.status === "new" && !t.due;
/** минимум знаков в причине закрытия проблемы и в комментарии при приёмке из «В работе» (как в базе) */
export const REASON_MIN = 3;
/** открыто: ещё не сдано и не принято */
export const isOpen = (t: Pick<Task, "status">) => t.status !== "done" && t.status !== "closed";
export const isOverdue = (t: Task, today: string) => isOpen(t) && !!t.due && String(t.due).slice(0, 10) < today;
/** принятые скрываются через 14 дней после приёмки (как раньше сделанные) */
export const CLOSED_DAYS = 14;
const closedAt = (t: Task) => t.verified_at || t.done_at || t.updated_at;

/** строка из базы → задание: старая схема (без scope) — «на точку» */
const normTask = (r: Record<string, unknown>, me?: string): Task => {
  const t = r as unknown as Task;
  return { ...t, scope: t.scope === "all" || t.scope === "person" ? t.scope : "point", due: t.due ? String(t.due).slice(0, 10) : null, due_time: t.due_time ? String(t.due_time).slice(0, 5) : null, point: t.point || null,
    urgent: !!t.urgent, ptype: t.ptype || null, mine: typeof t.mine === "boolean" ? t.mine : !!me && !!t.assignee_email && lc(t.assignee_email) === lc(me) };
};
const normEvent = (r: Record<string, unknown>): CalEvent => {
  const e = r as unknown as CalEvent;
  return { ...e, starts_on: String(e.starts_on).slice(0, 10), ends_on: e.ends_on ? String(e.ends_on).slice(0, 10) : null, start_time: e.start_time ? String(e.start_time).slice(0, 5) : null, end_time: e.end_time ? String(e.end_time).slice(0, 5) : null, all_day: !!e.all_day };
};

/** итоги для плиток: открыто, новые/в работе, просрочено (с названиями), срок сегодня, ждут проверки, принято за неделю */
export function taskStats(tasks: Task[], today: string, now = Date.now()) {
  const open = tasks.filter(isOpen), over = open.filter((t) => isOverdue(t, today));
  const dueToday = open.filter((t) => t.due === today), check = tasks.filter((t) => t.status === "done");
  const doneWeek = tasks.filter((t) => t.status === "closed" && now - +new Date(closedAt(t)) <= 7 * 864e5).length;
  // «из N»: принятые за неделю + сданные + открытые, срок которых уже наступил
  const base = doneWeek + check.length + open.filter((t) => t.due && t.due <= today).length;
  return {
    open: open.length, news: open.filter((t) => t.status === "new").length, work: open.filter((t) => t.status === "work").length,
    overdue: over.length, overNames: over.map((t) => t.title), dueToday: dueToday.length, dueTodayHigh: dueToday.filter((t) => t.priority === "high").length,
    check: check.length, checkNames: check.map((t) => t.title), urgent: open.filter((t) => t.source === "seller" && t.urgent).length,
    doneWeek, base, pct: base ? Math.round((doneWeek / base) * 100) : 0,
  };
}
/** итоги вкладки «Проблемы»: новые (без срока, срочные из них), в работе (просрочено), ждут проверки, решено за 14 дней (строго по verified_at) */
export function problemStats(tasks: Task[], today: string, now = Date.now()) {
  const ps = tasks.filter((t) => t.source === "seller"), news = ps.filter(isNewProblem), work = ps.filter((t) => isOpen(t) && !isNewProblem(t));
  return {
    news: news.length, newsUrgent: news.filter((t) => t.urgent).length, work: work.length, workOver: work.filter((t) => isOverdue(t, today)).length,
    check: ps.filter((t) => t.status === "done").length,
    solved: ps.filter((t) => t.status === "closed" && !!t.verified_at && now - +new Date(t.verified_at) <= CLOSED_DAYS * 864e5).length,
  };
}
/** мои задания (я — ответственный): сегодня, просрочено, в работе, сдано на проверку */
export function myStats(tasks: Task[], today: string) {
  const mine = tasks.filter((t) => t.mine), open = mine.filter(isOpen);
  return { today: open.filter((t) => t.due === today).length, over: open.filter((t) => isOverdue(t, today)).length, work: open.filter((t) => t.status === "work").length, news: open.filter((t) => t.status === "new").length, check: mine.filter((t) => t.status === "done").length, open: open.length };
}

// частые ошибки базы — по-русски, остальное как есть
export function errMsg(e: unknown) {
  const x = e as { message?: string; code?: string } | null, m = x?.message || "", c = x?.code;
  if (/tasks_problem_work_chk/.test(m)) return "У проблемы в работе нужны срок и ответственный";
  if (/tasks_due_required_chk/.test(m)) return "Укажите срок";
  if (/tasks_assignee_required_chk/.test(m)) return "Укажите ответственного";
  if (/tasks_scope_new_chk/.test(m)) return "Задание — точке или человеку";
  if (c === "42501" || /row-level security|permission denied/i.test(m)) return /[А-Яа-я]/.test(m) && c === "42501" ? m : "Нет прав на это действие";
  if (c === "23514" || /violates check constraint/i.test(m)) return "Слишком длинный текст или неверное значение";
  if (c === "23502") return "Заполните обязательное поле";
  return m || "Не получилось, попробуйте ещё раз";
}

/** нет такой таблицы / функции / колонки — база ещё на старой схеме */
export const missing = (e: unknown) => { const x = e as { code?: string; message?: string } | null; return /^(PGRST20[245]|42P01|42883|42703)$/.test(String(x?.code || "")) || /schema cache|does not exist|could not find/i.test(String(x?.message || "")); };
const NEED_DB = "Эта возможность появится после обновления базы";

/** окно [from, to] — для событий и принятых заданий ограниченной роли */
export interface Win { from: string; to: string }
let newRpc: boolean | null = null; // есть ли tasks_visible (null — ещё не проверяли)

async function fetchTasks(a: Access, w: Win): Promise<TasksData> {
  if (isDemo) {
    const { demoStore, DEMO_SELLER } = await import("./demo"), s = demoStore(), me = { email: a.email, point: a.point, points: myPoints(a, TASK_POINTS) };
    const fresh = (t: Task) => t.status !== "closed" || Date.now() - +new Date(closedAt(t)) < CLOSED_DAYS * 864e5 || (!!t.due && t.due >= w.from && t.due <= w.to);
    // демо-продавец C1 — это вошедший в ?demo&role=seller&point=C1
    const meC1 = !a.isAdmin && a.point === "C1", asMe = (e?: string | null) => (meC1 && lc(e) === DEMO_SELLER ? lc(a.email) : e ?? null);
    // автор — как отдаёт база: «Вы», у проблемы с точки «Сотрудник точки», иначе «Владелец»; почту автора видит только админ
    const tasks = s.tasks.map((t) => ({ ...t, assignee_email: asMe(t.assignee_email), created_by: asMe(t.created_by) }))
      .filter((t) => (a.isAdmin || visibleTo(t, me) || lc(t.assignee_email) === lc(a.email)) && fresh(t))
      .map((t) => ({ ...t, mine: !!t.assignee_email && lc(t.assignee_email) === lc(a.email),
        created_label: t.created_by && lc(t.created_by) === lc(a.email) ? "Вы" : t.source === "seller" ? "Сотрудник точки" : t.created_label || "Владелец",
        ...(a.isAdmin ? {} : { assignee_email: null, created_by: null }) }));
    const ids = new Set(tasks.map((t) => t.id));
    return { tasks: [...tasks].sort((x, y) => y.created_at.localeCompare(x.created_at)), comments: s.comments.filter((c) => ids.has(c.task_id)), files: s.files.filter((f) => ids.has(f.task_id)) };
  }
  const c = client();
  if (a.isAdmin) {
    const t = await c.from("tasks").select("*").order("created_at", { ascending: false }); if (t.error) throw t.error;
    const k = await c.from("task_comments").select("*").order("created_at", { ascending: true }); if (k.error) throw k.error;
    const f = await c.from("task_files").select("*").order("created_at", { ascending: true }); // нет таблицы (старая база) — без файлов
    if (f.error && !missing(f.error)) throw f.error;
    // принятые старше 14 дней не показываем (кроме срока в окне календаря) — как у ограниченной роли
    const tasks = (t.data || []).map((r) => normTask(r, a.email)).filter((x) => x.status !== "closed" || Date.now() - +new Date(closedAt(x)) < CLOSED_DAYS * 864e5 || (!!x.due && x.due >= w.from && x.due <= w.to));
    return { tasks, comments: (k.data || []) as TaskComment[], files: (f.error ? [] : f.data || []) as TaskFile[] };
  }
  let r = newRpc === false ? null : await c.rpc("tasks_visible", { p_from: w.from, p_to: w.to });
  if (r && r.error && missing(r.error)) { newRpc = false; r = null; } else if (r && !r.error) newRpc = true;
  if (!r) r = await c.rpc("tasks_my_list");
  if (r.error) throw r.error;
  const d = (r.data || {}) as { tasks?: Record<string, unknown>[]; comments?: TaskComment[]; files?: TaskFile[] };
  return { tasks: (d.tasks || []).map((x) => normTask(x)), comments: d.comments || [], files: d.files || [] };
}

async function fetchEvents(a: Access, w: Win): Promise<EventsData> {
  if (isDemo) {
    const { demoStore } = await import("./demo"), me = { email: a.email, point: a.point, points: myPoints(a, TASK_POINTS) };
    return { ok: true, events: demoStore().events.filter((e) => (a.isAdmin || visibleTo(e, me)) && e.starts_on <= w.to && (e.ends_on || e.starts_on) >= w.from) };
  }
  const c = client();
  if (a.isAdmin) {
    const r = await c.from("cal_events").select("*").lte("starts_on", w.to).or(`ends_on.gte.${w.from},starts_on.gte.${w.from}`).order("starts_on", { ascending: true });
    if (r.error) { if (missing(r.error)) return { events: [], ok: false }; throw r.error; }
    return { events: (r.data || []).map(normEvent), ok: true };
  }
  const r = await c.rpc("cal_events_visible", { p_from: w.from, p_to: w.to });
  if (r.error) { if (missing(r.error)) return { events: [], ok: false }; throw r.error; }
  return { events: ((r.data || []) as Record<string, unknown>[]).map(normEvent), ok: true };
}

export const KEY = "kassa-tasks";
/** задания и комментарии; enabled=false — запрос не идёт (нет права «Задания») */
export function useTasks(a: Access, win?: Win, enabled = true) {
  const w = win || gridRange(todayTash().slice(0, 7)); // без окна (Главная) — текущий месяц
  return useQuery({ queryKey: [KEY, "tasks", a.role, a.point, a.viewPoints.join(), a.email, w.from, w.to], queryFn: () => fetchTasks(a, w), enabled: enabled && canPerm(a, "tasks"), staleTime: 30_000, placeholderData: keepPreviousData });
}
/** события календаря в окне; ok=false — таблицы ещё нет (старая схема) */
export function useEvents(a: Access, w: Win, enabled = true) {
  return useQuery({ queryKey: [KEY, "events", a.role, a.point, a.viewPoints.join(), a.email, w.from, w.to], queryFn: () => fetchEvents(a, w), enabled: enabled && canPerm(a, "tasks"), staleTime: 30_000, placeholderData: keepPreviousData });
}

/** новое задание: точке (ответственный — человек этой точки) или человеку; срок и ответственный обязательны */
export interface NewTask { scope: "point" | "person"; point: string; person: string; personLabel?: string; title: string; body: string; priority: Priority; due: string; time: string }
/** «Каждой точке»: по заданию на точку, у каждого свой ответственный */
export interface BatchItem { point: string; person: string; personLabel: string }
export interface NewBatch { title: string; body: string; priority: Priority; due: string; time: string; items: BatchItem[] }
export interface NewEvent { scope: Scope; point: string; person: string; title: string; body: string; kind: string; date: string; allDay: boolean; startTime: string; endDate: string; endTime: string }
/** взять проблему в работу: срок (обязателен), время (необязательно), ответственный, комментарий */
export interface ProblemTake { due: string; time: string; person: string; personLabel: string; body: string }
export interface NewProblem { title: string; body: string; type: PType; urgent: boolean; files: File[] }

/** запись: после каждого действия список перечитывается; ошибки бросаются наверх (экран показывает toast) */
export function useTaskActions(a: Access) {
  const qc = useQueryClient();
  const done = async () => { await qc.invalidateQueries({ queryKey: [KEY] }); await qc.invalidateQueries({ queryKey: ["kassa-notify"] }); };
  const demo = async () => (await import("./demo")).demoStore();
  const now = () => new Date().toISOString();
  const demoTask = async (id: string) => (await demo()).tasks.find((x) => x.id === id);
  const label = a.isAdmin ? "Владелец" : "Сотрудник точки";
  /** задание из уже загруженного списка (для проверок до запроса) */
  const qcTask = async (id: string) => { for (const [, d] of qc.getQueriesData<TasksData>({ queryKey: [KEY, "tasks"] })) { const t = d?.tasks.find((x) => x.id === id); if (t) return t; } return undefined; };
  const rpc = async (fn: string, args: Record<string, unknown>) => { const r = await client().rpc(fn, args); if (r.error) throw missing(r.error) ? new Error(NEED_DB) : r.error; return r.data; };
  const act = {
    async create(v: NewTask) {
      if (!a.isAdmin) return;
      const person = lc(v.person), assignee = (v.personLabel || person).slice(0, MAXLEN.assignee), point = v.scope === "point" ? v.point : null;
      if (!v.due) throw new Error("Укажите срок");
      if (!person) throw new Error("Укажите ответственного");
      const row = { scope: v.scope, point, assignee_email: person, due_time: v.time || null, title: v.title, body: v.body, priority: v.priority, due: v.due, assignee, source: "owner" as const, created_by: a.email || null };
      if (isDemo) { (await demo()).tasks.push({ id: "n" + Date.now(), ...row, status: "new", created_label: "Владелец", created_at: now(), updated_at: now(), done_at: null }); return done(); }
      let r = await client().from("tasks").insert(row);
      if (r.error && missing(r.error)) {
        // старая схема: «на точку» без времени пишем как раньше, остальное — после миграции
        if (v.scope !== "point") throw new Error(NEED_DB);
        const { scope: _s, assignee_email: _e, due_time: _t, ...old } = row; void _s; void _e; void _t;
        r = await client().from("tasks").insert(old);
      }
      if (r.error) throw r.error; await done();
    },
    /** «Каждой точке»: одним вызовом tasks_create_batch (одна транзакция) */
    async createBatch(v: NewBatch) {
      if (!a.isAdmin) return;
      const items = v.items.map((x) => ({ point: x.point, title: v.title, body: v.body, priority: v.priority, due: v.due, due_time: v.time || null, assignee_email: lc(x.person), assignee: x.personLabel.slice(0, MAXLEN.assignee) }));
      if (!items.length) throw new Error("Выберите хотя бы одну точку");
      if (isDemo) { const s = await demo(); items.forEach((x, i) => s.tasks.push({ id: "b" + Date.now() + i, scope: "point", point: x.point, title: x.title, body: x.body, priority: x.priority, due: x.due, due_time: x.due_time, assignee: x.assignee, assignee_email: x.assignee_email, status: "new", source: "owner", created_label: "Владелец", created_at: now(), updated_at: now(), done_at: null })); return done(); }
      await rpc("tasks_create_batch", { p_items: items }); await done();
    },
    async createEvent(v: NewEvent) {
      if (!a.isAdmin) return;
      const person = lc(v.person), point = v.scope === "point" ? v.point : null, endDate = v.endDate && v.endDate > v.date ? v.endDate : null;
      const row = { title: v.title, body: v.body, kind: v.kind || null, starts_on: v.date, start_time: v.allDay ? null : v.startTime || null, ends_on: endDate, end_time: v.allDay ? null : v.endTime || null, all_day: v.allDay, scope: v.scope, point, assignee_email: v.scope === "person" ? person : null };
      if (isDemo) { (await demo()).events.push({ id: "ne" + Date.now(), ...row, created_at: now() }); return done(); }
      const r = await client().from("cal_events").insert({ ...row, created_by: a.email || null });
      if (r.error) throw missing(r.error) ? new Error("События появятся после обновления базы") : r.error;
      await done();
    },
    async removeEvent(id: string) {
      if (!a.isAdmin) throw new Error("Только владелец или админ");
      markRemoved(id);
      if (isDemo) { const s = await demo(); s.events = s.events.filter((x) => x.id !== id); return done(); }
      const r = await client().from("cal_events").delete().eq("id", id); if (r.error) throw r.error; await done();
    },
    /** принять (closed) или вернуть в работу с комментарием — только владелец/админ (rpc tasks_verify) */
    async verify(id: string, ok: boolean, body = "") {
      if (!a.isAdmin) throw new Error("Только владелец или админ");
      if (!ok && !body.trim()) throw new Error("Напишите, что доделать");
      // проблема с точки: без срока — только с причиной; из «В работе» — с комментарием (те же правила в базе)
      const cur = (await qcTask(id)) || (isDemo ? await demoTask(id) : undefined);
      if (ok && cur?.source === "seller" && cur.status !== "closed" && body.trim().length < REASON_MIN) {
        if (!cur.due) throw new Error("Возьмите в работу или напишите причину закрытия");
        if (cur.status !== "done") throw new Error("Напишите, что сделано или почему закрываете");
      }
      if (isDemo) {
        const s = await demo(), t = s.tasks.find((x) => x.id === id); if (!t) return done();
        if (ok) { t.status = "closed"; t.verified_at = now(); t.done_at ||= now(); if (body.trim()) s.comments.push({ id: "k" + Date.now(), task_id: id, author_label: "Владелец", kind: "comment", body: body.trim(), created_at: now() }); }
        else { t.status = t.source === "seller" && (!t.due || !t.assignee_email) ? "new" : "work"; t.verified_at = null; t.done_at = null; s.comments.push({ id: "k" + Date.now(), task_id: id, author_label: "Владелец", kind: "return", body: body.trim(), created_at: now() }); }
        t.updated_at = now(); return done();
      }
      const r = await client().rpc("tasks_verify", { p_task: id, p_ok: ok, p_body: body.trim() || null });
      if (r.error && missing(r.error)) {
        // старая база: только «сделано» ↔ «новое»
        const u = await client().from("tasks").update({ status: ok ? "done" : "new" }).eq("id", id); if (u.error) throw u.error;
        if (!ok && body.trim()) await act.comment(id, body.trim());
        return done();
      }
      if (r.error) throw r.error; await done();
    },
    /** ответственный: «Взял в работу» (new → work) */
    async take(id: string) {
      if (isDemo) { const t = await demoTask(id); if (t && t.status === "new") { t.status = "work"; t.updated_at = now(); } return done(); }
      await rpc("tasks_take", { p_task: id }); await done();
    },
    /** ответственный: «Сделано» — комментарий и хотя бы одно фото/скриншот; файлы сначала в хранилище, потом tasks_finish */
    async finish(id: string, body: string, files: File[]) {
      if (!body.trim()) throw new Error("Напишите, что сделано");
      if (!files.length) throw new Error("Приложите хотя бы одно фото или скриншот");
      if (isDemo) {
        const s = await demo(), t = s.tasks.find((x) => x.id === id); if (!t) return done();
        const cid = "k" + Date.now(); s.comments.push({ id: cid, task_id: id, author_label: label, kind: "done", body: body.trim(), created_at: now() });
        files.forEach((f, i) => s.files.push({ id: "f" + Date.now() + i, task_id: id, comment_id: cid, path: "", name: f.name, size: f.size, mime: f.type, created_at: now() }));
        t.status = "done"; t.done_at = now(); t.updated_at = now(); return done();
      }
      const up = await uploadFiles(id, files);
      try { await rpc("tasks_finish", { p_task: id, p_body: body.trim(), p_files: up }); }
      catch (e) { await removeObjects(up.map((x) => x.path)); throw e; }
      await done();
    },
    /** прикрепить файлы к заданию (автор проблемы — 30 минут, ответственный, админ) */
    async attach(id: string, files: File[]) {
      if (!files.length) return;
      if (isDemo) { const s = await demo(); files.forEach((f, i) => s.files.push({ id: "f" + Date.now() + i, task_id: id, comment_id: null, path: "", name: f.name, size: f.size, mime: f.type, created_at: now() })); return done(); }
      const up = await uploadFiles(id, files);
      try { await rpc("tasks_attach", { p_task: id, p_files: up }); }
      catch (e) { await removeObjects(up.map((x) => x.path)); throw e; }
      await done();
    },
    /** админ: сменить ответственного (триггер базы пишет ему напоминание) */
    async setAssignee(t: Pick<Task, "id" | "source">, email: string, name: string) {
      if (!a.isAdmin) throw new Error("Только владелец или админ");
      if (t.source === "seller") throw new Error("У проблемы ответственного и срок ставят через «В работу»");
      const id = t.id;
      if (isDemo) { const t = await demoTask(id); if (t) { t.assignee_email = lc(email); t.assignee = name; t.updated_at = now(); } return done(); }
      const r = await client().from("tasks").update({ assignee_email: lc(email), assignee: name.slice(0, MAXLEN.assignee) }).eq("id", id); if (r.error) throw r.error; await done();
    },
    /** владелец/админ: взять проблему в работу — срок, ответственный, комментарий (rpc tasks_problem_take); повтор — перенос срока или смена ответственного */
    async problemTake(id: string, v: ProblemTake) {
      if (!a.isAdmin) throw new Error("Только владелец или админ");
      const person = lc(v.person), body = v.body.trim();
      if (!v.due) throw new Error("Укажите срок устранения");
      if (v.due < todayTash()) throw new Error("Срок не может быть в прошлом");
      if (!person) throw new Error("Укажите, кто устраняет");
      if (isDemo) {
        const s = await demo(), t = s.tasks.find((x) => x.id === id); if (!t) return done();
        if (t.source !== "seller") throw new Error("Это не проблема с точки");
        if (t.status !== "new" && t.status !== "work") throw new Error("Проблема уже сдана или закрыта");
        if (body) s.comments.push({ id: "k" + Date.now(), task_id: id, author_label: "Владелец", kind: "comment", body, created_at: now() });
        Object.assign(t, { due: v.due, due_time: v.time || null, assignee_email: person, assignee: (v.personLabel || "Сотрудник точки").slice(0, MAXLEN.assignee), status: "work", updated_at: now() });
        return done();
      }
      await rpc("tasks_problem_take", { p_task: id, p_due: v.due, p_due_time: v.time || null, p_assignee_email: person, p_body: body || null }); await done();
    },
    async remove(id: string) {
      if (!a.isAdmin) throw new Error("Только владелец или админ");
      markRemoved(id);
      if (isDemo) { const s = await demo(); s.tasks = s.tasks.filter((x) => x.id !== id); s.comments = s.comments.filter((x) => x.task_id !== id); s.files = s.files.filter((x) => x.task_id !== id); return done(); }
      // файлы-доказательства: пути до удаления; после удаления задания строк в task_files нет — объекты можно убрать из хранилища
      const f = await client().from("task_files").select("path").eq("task_id", id);
      const r = await client().from("tasks").delete().eq("id", id); if (r.error) throw r.error;
      if (!f.error && f.data?.length) await removeObjects(f.data.map((x) => (x as { path: string }).path));
      await done();
    },
    async comment(id: string, body: string) {
      if (isDemo) { (await demo()).comments.push({ id: "k" + Date.now(), task_id: id, author_email: null, author_label: label, kind: "comment", body, created_at: now() }); return done(); }
      if (a.isAdmin) { const r = await client().from("task_comments").insert({ task_id: id, author_email: a.email || null, author_label: "Владелец", kind: "comment", body }); if (r.error) throw r.error; }
      else { const r = await client().rpc("tasks_comment", { p_task: id, p_body: body }); if (r.error) throw r.error; }
      await done();
    },
    /** проблема с точки: тип, срочность, текст; фото — после создания (tasks_attach, первые 30 минут). filesFailed — фото не ушли, проблема создана */
    async problem(v: NewProblem): Promise<{ filesFailed?: string }> {
      if (isDemo) {
        const s = await demo(), id = "p" + Date.now();
        s.tasks.push({ id, scope: "point", point: a.point || TASK_POINTS[0], title: v.title, body: v.body, priority: v.urgent ? "high" : "normal", due: null, assignee: null, status: "new", source: "seller", ptype: v.type, urgent: v.urgent, created_by: a.email || null, created_label: "Вы", created_at: now(), updated_at: now(), done_at: null });
        v.files.forEach((f, i) => s.files.push({ id: "f" + Date.now() + i, task_id: id, comment_id: null, path: "", name: f.name, size: f.size, mime: f.type, created_at: now() }));
        await done(); return {};
      }
      let r = await client().rpc("tasks_problem2", { p_title: v.title, p_body: v.body, p_type: v.type, p_urgent: v.urgent });
      if (r.error && missing(r.error)) {
        if (v.files.length) throw new Error("Фото к проблеме — после обновления базы. Отправьте без фото");
        r = await client().rpc("tasks_problem", { p_title: v.title, p_body: v.body });
      }
      if (r.error) throw r.error;
      const id = String(r.data || "");
      let filesFailed: string | undefined;
      if (id && v.files.length) { try { await act.attach(id, v.files); } catch (e) { filesFailed = errMsg(e); } }
      await done(); return { filesFailed };
    },
  };
  return act;
}
