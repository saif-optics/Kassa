// Вид «Список»: бенто-блоки сверху вниз — «Просрочено» и «Сегодня» крупными цифрами рядом, ниже «Скоро» (в конце — старые задания
// без срока) и «Ждут проверки» с превью фото, «Принято» свёрнуто со счётчиком. На широком экране справа — «Ближайшие» события и под ними
// «Ждут проверки» (если правая колонка выходит не ниже 60 % левой); иначе «Ближайшие» — внизу во всю ширину плитками.
// Новые проблемы без срока здесь не перечисляются — одна строка-ссылка «Новые проблемы: N → Проблемы».
// Компактная карточка: название, «срок · точка · ответственный», статус — полоса слева, срочность — значком, вложения — скрепкой;
// клик — карточка задания, галочка — как в календаре (у проблемы открывает карточку). Блоки одного ряда — одной высоты:
// лишняя высота делится между карточками, а не копится внизу короткого блока.
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Flame, Paperclip, Search, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FilterBar } from "@/components/FilterSheet";
import { Fold } from "@/components/Fold";
import { Segments } from "@/components/Segments";
import { fillLayout, pickCols } from "@/lib/fillgrid";
import { cn } from "@/lib/utils";
import { useWidth } from "@/features/sales/useWidth";
import { TONE_COL, eventWhen, isOver, mineFirst, upcoming, type Tone } from "./calendar";
import { Check22, DateTile, MineChip, agoText, assigneeName, dueWords, scopeWords, type Who } from "./common";
import { PRI, ST, isNewProblem, type CalEvent, type Priority, type Status, type Task, type TaskFile } from "./logic";
import { FileList } from "./parts";
import { Leave, useLeaving } from "@/components/Leaving";

type LP = {
  tasks: Task[]; events: CalEvent[]; eventsOk: boolean; files: TaskFile[]; w: Who; today: string;
  onOpenEvent: (e: CalEvent) => void; onProblems: () => void; onOpenTask: (id: string) => void; onToggle: (t: Task) => void;
  /** фильтры страницы (точка, исполнитель) — на телефоне у админа встают в ту же полосу «Фильтры», что и важность с поиском */
  extra?: ReactNode; extraOn?: number;
};
type Key = "over" | "today" | "soon" | "check" | "closed";
const G: Record<Key, { title: string; tone: Tone }> = {
  over: { title: "Просрочено", tone: "coral" }, today: { title: "Сегодня", tone: "brand" }, soon: { title: "Скоро", tone: "violet" },
  check: { title: "Ждут проверки", tone: "amber" }, closed: { title: "Принято", tone: "green" },
};
/** статус полосой слева: новое — серая, в работе — синяя, ждёт проверки — жёлтая, принято — зелёная */
const ST_COL: Record<Status, string> = { new: "var(--chart-5)", work: "var(--chart-1)", done: "var(--warn)", closed: "var(--plus)" };
const remPx = () => (typeof document === "undefined" ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
/** лимит свёртки: «Ещё 1» не показываем — одна лишняя карточка влезает сразу */
const lim = (n: number, l: number) => (n === l + 1 ? n : l);
const plT = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "задание" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "задания" : "заданий");
/** Fold внутри блока тянется на всю высоту блока, сетка карточек — на всю высоту Fold */
const FOLD_FILL = "flex min-h-0 flex-1 flex-col [&>div:first-child]:flex [&>div:first-child]:flex-1 [&>div:first-child]:flex-col";

/** оценка высоты блока (px): поля и шапка, ряды карточек (ряд — по самой высокой: название в две строки, превью фото), кнопка «Ещё» */
function blockH(rows: Task[], limit: number, w: number, min: number, max: number, thumbs: (t: Task) => boolean) {
  const n = lim(rows.length, limit), sh = rows.slice(0, n), k = pickCols(sh.length, w, min, 8, max);
  const chars = Math.max(10, ((w - 8 * (k - 1)) / k - 70) / 8);
  let h = 0; for (let i = 0; i < sh.length; i += k) h += 8 + Math.max(...sh.slice(i, i + k).map((t) => 61 + (t.title.length > chars ? 19 : 0) + (thumbs(t) ? 54 : 0)));
  return 61 + h - 8 + (rows.length > n ? 40 : 0);
}

/** фильтры и группы; в «Просрочено», «Сегодня» и «Скоро» свои первыми; «Без срока» — в конце «Скоро» */
function useModel(tasks: Task[], files: TaskFile[], today: string, extra?: ReactNode, extraOn = 0) {
  const [pri, setPri] = useState("all"), [text, setText] = useState("");
  const filesBy = useMemo(() => { const m = new Map<string, TaskFile[]>(); files.forEach((f) => m.set(f.task_id, [...(m.get(f.task_id) || []), f])); return m; }, [files]);
  const list = useMemo(() => {
    const s = text.trim().toLowerCase();
    return tasks.filter((t) => (pri === "all" || t.priority === pri) && (!s || (t.title + " " + t.body + " " + (t.assignee || "")).toLowerCase().includes(s)));
  }, [tasks, pri, text]);
  const newProblems = useMemo(() => list.filter(isNewProblem).length, [list]);
  const groups = useMemo(() => {
    const pick = (t: Task): Key => (t.status === "closed" ? "closed" : t.status === "done" ? "check" : isOver(t, today) ? "over" : t.due === today ? "today" : "soon");
    const out: Record<Key, Task[]> = { over: [], today: [], soon: [], check: [], closed: [] };
    list.filter((t) => !isNewProblem(t)).forEach((t) => out[pick(t)].push(t));
    const key = (t: Task) => (t.due || "9999") + (t.due_time || "99") + (t.urgent || t.priority === "high" ? "0" : "1");
    const at = (t: Task) => String(t.verified_at || t.done_at || "");
    const open = (a: Task, b: Task) => mineFirst(a, b) || key(a).localeCompare(key(b));
    out.over.sort(open); out.today.sort(open); out.soon.sort(open);
    out.check.sort((a, b) => at(a).localeCompare(at(b))); out.closed.sort((a, b) => at(b).localeCompare(at(a)));
    return out;
  }, [list, today]);
  const on = (pri !== "all" ? 1 : 0) + (text.trim() ? 1 : 0) + extraOn;
  const bar = (
    <FilterBar count={on} summary={`${list.length} ${plT(list.length)}`}>
      {extra}
      <Segments size="sm" aria-label="Важность" value={pri} onChange={setPri} items={[{ key: "all", label: "Любая" }, ...(Object.keys(PRI) as Priority[]).map((p) => ({ key: p, label: PRI[p] }))]} />
      <div className="relative min-w-0 sm:w-64">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Поиск по тексту" aria-label="Поиск" className="h-9 rounded-full pl-9" />
      </div>
    </FilterBar>
  );
  return { list, newProblems, groups, filesBy, bar };
}

function ProblemsLink({ n, w, onClick }: { n: number; w: Who; onClick: () => void }) {
  if (!n) return null;
  return (
    <button type="button" onClick={onClick} className="glass flex min-w-0 items-center gap-3 rounded-2xl px-4 py-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-warn-soft text-warn"><TriangleAlert className="size-[18px]" /></span>
      <span className="min-w-0 flex-1"><b className="block text-[14.5px] font-semibold">Новые проблемы: <span className="num">{n}</span></b>
        <span className="block truncate text-[13px] text-muted-foreground">{w.me.isAdmin ? "нужны срок и ответственный" : "ждут владельца"}</span></span>
      <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-primary">Проблемы<ChevronRight className="size-4" /></span>
    </button>
  );
}

/** компактная карточка задания; превью фото — вне нажимаемой области (у фото свои кнопки «открыть») */
function Mini({ t, w, today, files, onOpen, onToggle, thumbs }: { t: Task; w: Who; today: string; files: TaskFile[]; onOpen: () => void; onToggle: () => void; thumbs?: boolean }) {
  const dw = dueWords(t, today), closed = t.status === "closed", problem = t.source === "seller", can = w.me.isAdmin && (t.status === "done" || (problem && !closed));
  // своё задание — пилюля «Вы» в начале строки, без повтора «Вы» в тексте
  const mine = !!t.mine, an = t.scope !== "person" && !mine ? assigneeName(w, t) : "", where = t.scope === "person" && mine ? "" : scopeWords(t, w), hot = t.urgent || t.priority === "high";
  const when = t.status === "done" ? (t.done_at ? "сдано " + agoText(t.done_at) : "сдано") : closed ? (t.verified_at ? "принято " + agoText(t.verified_at) : "принято") : dw.text || (t.due ? "" : "без срока");
  const key = (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } };
  return (
    <div title={`Статус: ${ST[t.status]}`} style={{ boxShadow: `inset 3px 0 0 ${ST_COL[t.status]}` }} className="glass-inner flex h-full min-w-0 items-center gap-2.5 rounded-xl py-2.5 pr-3 pl-3.5">
      <span className="pt-px"><Check22 done={closed} wait={t.status === "done"} can={can} label={problem ? "Открыть проблему" : "Принять"} onClick={() => (problem ? onOpen() : onToggle())} /></span>
      <div className="flex min-w-0 flex-1 flex-col">
        <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={key} className="flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
          <span className="flex min-w-0 items-start gap-1.5">
            <b className={cn("line-clamp-2 min-w-0 flex-1 text-[14px] leading-snug font-semibold [overflow-wrap:anywhere]", closed && "text-muted-foreground line-through")}>{t.title}</b>
            {hot && <Flame aria-label="Срочно" className="mt-0.5 size-4 shrink-0 text-minus" />}
            {files.length > 0 && <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-[13px] text-muted-foreground" aria-label={`Файлов: ${files.length}`}><Paperclip className="size-3.5" />{files.length}</span>}
          </span>
          <span className="truncate text-[13px] text-muted-foreground">
            {mine && <MineChip className="mr-1.5" />}
            {when && <span className={cn(dw.over && t.status !== "done" ? "font-semibold text-minus" : t.status === "done" ? "font-semibold text-warn" : undefined)}>{when}</span>}
            {[where, an].filter(Boolean).map((x, i) => <span key={i}>{(when || i) ? " · " : ""}{x}</span>)}
          </span>
        </div>
        {thumbs && files.length > 0 && <div className="mt-1.5 [&_figcaption]:hidden [&_figure]:w-12 [&_figure>*:first-child]:size-12"><FileList files={files.slice(0, 4)} /></div>}
      </div>
    </div>
  );
}

/** сетка карточек внутри блока: колонок по ширине (карточка не уже min rem, не больше max), без сироты в последнем ряду;
 *  fill — сетка тянется на высоту блока, ряды делят лишнее место поровну */
function Cards({ rows, max, render, min = 19, fill }: { rows: Task[]; max: number; render: (t: Task, i: number) => ReactNode; min?: number; fill?: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [view, gone] = useLeaving(rows, (t) => t.id);
  const k = w ? pickCols(view.length, w, min * remPx(), 8, max) : 1, L = fillLayout(view.length, k);
  return <div ref={ref} className={cn("grid min-w-0 gap-2", fill && "flex-1 content-stretch")} style={L.style}>{view.map(({ row: t, leaving }, i) => <Leave key={t.id} leaving={leaving} gap={k === 1 ? 8 : 0} onGone={() => gone(t.id)} className="min-w-0" style={L.span(i)}>{render(t, i)}</Leave>)}</div>;
}

function Head({ k, n, big, sub }: { k: Key; n: number; big?: boolean; sub?: string }) {
  const g = G[k];
  if (big) return (
    <header className="flex min-w-0 items-end gap-3 px-1">
      <b className="num text-[40px] leading-[0.95] font-bold" style={{ color: TONE_COL[g.tone] }}>{n}</b>
      <span className="flex min-w-0 flex-col pb-0.5"><span className="text-[15px] font-bold">{g.title}</span>{sub && <span className="truncate text-[13px] text-muted-foreground">{sub}</span>}</span>
    </header>);
  return <header className="flex items-center gap-2 px-1 text-[15px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE_COL[g.tone] }} />{g.title}<span className="num text-[13px] font-semibold text-muted-foreground">· {n}</span></header>;
}

/** «Принято»: свёрнутый блок со счётчиком */
function Closed({ rows, card, max }: { rows: Task[]; card: (t: Task, i: number) => ReactNode; max: number }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  return (
    <section aria-label="Принято" className="glass flex min-w-0 flex-col gap-2 rounded-3xl p-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 items-center gap-2 rounded-xl px-1 py-0.5 text-left text-[15px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
        <i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE_COL.green }} />Принято<span className="num text-[13px] font-semibold text-muted-foreground">· {rows.length}</span>
        <span className="ml-auto flex items-center gap-1 text-[13px] font-semibold text-primary">{open ? "Свернуть" : "Показать"}<ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} /></span>
      </button>
      {open && <Cards rows={rows} max={max} render={card} />}
    </section>
  );
}

/** «Ближайшие»: в правой колонке — списком; во всю ширину — плитками в ряд (плитка не уже 15rem, без сироты в последнем ряду) */
function Events({ ev, eventsOk, w, today, onOpenEvent, tiles }: { ev: CalEvent[]; eventsOk: boolean; w: Who; today: string; onOpenEvent: (e: CalEvent) => void; tiles?: boolean }) {
  const [ref, sw] = useWidth<HTMLElement>(), n = lim(ev.length, 6);
  /** сетка плиток: колонок по ширине для показанных событий */
  const grid = (sh: CalEvent[]) => fillLayout(sh.length, sw ? pickCols(sh.length, sw - 24, 15 * remPx(), 6, 6) : 1);
  const item = (e: CalEvent) => (
    <button key={e.id} type="button" onClick={() => onOpenEvent(e)} className={cn("flex min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40", tiles && "bg-muted/40")}>
      <DateTile day={e.starts_on < today ? today : e.starts_on} className="w-11 py-1" />
      <span className="min-w-0"><b className="block truncate text-[14px] font-semibold">{e.title}</b><span className="block truncate text-[13px] text-muted-foreground">{[eventWhen(e), scopeWords(e, w)].filter(Boolean).join(" · ")}</span></span>
    </button>);
  return (
    <section ref={ref} aria-label="Ближайшие события" className="glass flex min-w-0 flex-col gap-2 rounded-3xl p-3">
      <header className="flex items-center gap-2 px-1 text-[15px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE_COL.violet }} />Ближайшие<span className="num text-[13px] font-semibold text-muted-foreground">· {eventsOk ? ev.length : 0}</span></header>
      {!eventsOk ? <p className="px-1 text-[13px] text-muted-foreground">События появятся после обновления базы</p>
        : !ev.length ? <p className="px-1 text-[13px] text-muted-foreground">Ближайших событий нет</p>
        : <Fold id="tasks.events" rows={ev} limit={n}>{(sh) => tiles
          ? (() => { const L = grid(sh); return <div className="grid min-w-0 gap-1.5" style={L.style}>{sh.map((e, i) => <div key={e.id} className="grid min-w-0" style={L.span(i)}>{item(e)}</div>)}</div>; })()
          : <div className="flex flex-col gap-1.5">{sh.map(item)}</div>}</Fold>}
    </section>
  );
}

function Empty({ tasks, w }: { tasks: Task[]; w: Who }) {
  return <div className="glass rounded-3xl px-4 py-8 text-center text-[13.5px] text-muted-foreground">{tasks.length ? "По фильтрам ничего не найдено" : w.me.isAdmin ? "Заданий пока нет. Нажмите «Задание»" : "Для вас заданий нет. Если что-то не так — нажмите «Сообщить о проблеме»"}</div>;
}

export function ListView(P: LP) {
  const M = useModel(P.tasks, P.files, P.today, P.extra, P.extraOn), [ref, W] = useWidth<HTMLDivElement>(), ev = useMemo(() => upcoming(P.events, P.today), [P.events, P.today]);
  const rem = remPx(), side = W >= 1100, phone = W > 0 && W < 640, g = M.groups;
  const card = (t: Task, i: number, thumbs?: boolean) => { void i; return <Mini t={t} w={P.w} today={P.today} files={M.filesBy.get(t.id) || []} thumbs={thumbs} onOpen={() => P.onOpenTask(t.id)} onToggle={() => P.onToggle(t)} />; };
  const names = (rows: Task[]) => { const s = [...new Set(rows.map((t) => t.point || scopeWords(t, P.w)).filter(Boolean))]; return s.slice(0, 3).join(", ") + (s.length > 3 ? "…" : ""); };
  const block = (k: Key, span: number, opts: { big?: boolean; max: number; limit: number; thumbs?: boolean }) => (
    <section key={k} aria-label={G[k].title} style={{ gridColumn: `span ${span}` }} className="glass flex min-w-0 flex-1 flex-col gap-2.5 rounded-3xl p-3.5">
      <Head k={k} n={g[k].length} big={opts.big} sub={opts.big ? names(g[k]) : undefined} />
      <Fold id={`tasks.${k}`} rows={g[k]} limit={lim(g[k].length, opts.limit)} className={FOLD_FILL}>{(sh) => <Cards fill rows={sh} max={opts.max} min={k === "soon" ? 15 : 19} render={(t, i) => card(t, i, opts.thumbs)} />}</Fold>
    </section>
  );
  // ряды по 12 колонок: «Просрочено» и «Сегодня» — крупные, рядом; ниже «Скоро» и «Ждут проверки»; отсутствующий блок отдаёт место соседу
  const T = phone ? 1 : 12, wide = !phone && W >= 1100, sideW = (W >= 1600 ? 18 : 16) * rem;
  const r1 = (["over", "today"] as Key[]).filter((k) => g[k].length);
  // правая колонка на широком: «Ближайшие» сверху и «Ждут проверки» под ними (тянется до низа). Делается, только если проверка не пуста
  // и правая колонка по оценке (строки: событие 2, карточка проверки 4 с превью / 2 без, шапка 1,5) не ниже 60 % левой части;
  // иначе «Ближайшие» — во всю ширину внизу плитками, а «Ждут проверки» остаётся во втором ряду рядом со «Скоро»
  const th = (t: Task) => (M.filesBy.get(t.id)?.length || 0) > 0;
  const right = useMemo(() => {
    const no = { on: false, c1: 2, cs: W >= 1600 ? 3 : 2 };
    if (!wide || !g.check.length || (!r1.length && !g.soon.length)) return no; // слева пусто — правой колонки нет
    const lw = W - sideW - 12, half = (lw - 12) / 2 - 28, rowsOf = (n: number, lm: number, bw: number, mn: number, mx: number) => { const sh = Math.min(n, lim(n, lm)); return sh ? Math.ceil(sh / pickCols(sh, bw, mn, 8, mx)) : 0; };
    const leftOf = (c1: number, cs: number) => (r1.length ? 1.9 + 2 * Math.max(...r1.map((k) => rowsOf(g[k].length, 6, r1.length === 1 ? lw - 28 : half, 19 * rem, c1))) : 0)
      + (g.soon.length ? 1.9 + 2 * rowsOf(g.soon.length, 8, lw - 28, 15 * rem, cs) : 0) + (g.closed.length ? 1.9 : 0);
    const evN = P.eventsOk ? Math.min(ev.length, lim(ev.length, 6)) : 0, chk = g.check.slice(0, lim(g.check.length, 6));
    const rgt = 1.9 + (evN ? 2 * evN : 1) + 1.9 + chk.reduce((a, t) => a + (th(t) ? 4 : 2), 0);
    if (rgt < 0.6 * leftOf(no.c1, no.cs)) return no;
    // левая часть подгоняется к правой числом колонок карточек: меньше колонок — выше блоки, меньше растяжения карточек
    let best = { on: true, c1: no.c1, cs: no.cs }, bs = Infinity;
    // на ≥1600 карточки остаются минимум в две колонки: правую колонку тянут карточки «Ждут проверки» (до 1,6×); не сходится — «Ближайшие» вниз
    if (W >= 1600) {
      const chkRows = chk.reduce((a, t) => a + (th(t) ? 4 : 2), 0);
      for (const cs of [3, 2]) { const l = leftOf(2, cs); if (rgt <= l * 1.1 && l - rgt <= 0.6 * chkRows) return { on: true, c1: 2, cs }; }
      return no;
    }
    for (const c1 of [2, 1]) for (const cs of [2, 1]) {
      const sc = Math.abs(Math.log(leftOf(c1, cs) / rgt)) + (c1 !== no.c1 ? 0.05 : 0) + (cs !== no.cs ? 0.03 : 0);
      if (sc < bs - 1e-9) { bs = sc; best = { on: true, c1, cs }; }
    }
    return best;
  }, [wide, W, sideW, rem, g, r1.length, ev.length, P.eventsOk, M.filesBy]);
  const r2 = (right.on ? ["soon"] : ["soon", "check"] as Key[]).filter((k) => g[k as Key].length) as Key[];
  // «Скоро» + «Ждут проверки» рядом: ширины (8/4, 6/6, 4/8) и число колонок карточек — по оценке высоты, чтобы блоки были близки по высоте
  // и короткому не пришлось сильно растягивать карточки; при равенстве — обычная раскладка 8/4, «Скоро» в две колонки, проверка в одну
  const pair = useMemo(() => {
    const def = { span: 8, soon: 2, check: 1 };
    if (!wide || r2.length < 2) return def;
    const unit = (W - 11 * 12) / 12, bw = (sp: number) => unit * sp + 12 * (sp - 1) - 28;
    let best = def, bs = Infinity;
    for (const span of [8, 6, 4]) for (const soon of W >= 1600 ? [2, 3] : [1, 2, 3]) for (const check of [1, 2]) {
      const hs = blockH(g.soon, 8, bw(span), 15 * rem, soon, () => false), hc = blockH(g.check, 6, bw(12 - span), 19 * rem, check, th);
      const sc = Math.abs(Math.log(hs / hc)) + (span !== 8 ? 0.08 : 0) + (soon !== 2 ? 0.04 : 0) + (check !== 1 ? 0.04 : 0);
      if (sc < bs - 1e-9) { bs = sc; best = { span, soon, check }; }
    }
    return best;
  }, [wide, r2.length, W, rem, g, M.filesBy]);
  const sp2 = (k: Key) => (phone ? 1 : r2.length === 1 || !wide ? 12 : k === "soon" ? pair.span : 12 - pair.span);
  const mx2 = (k: Key) => (!wide ? 2 : r2.length < 2 ? (k === "soon" ? right.cs : 2) : k === "soon" ? pair.soon : pair.check);
  const none = !r1.length && !r2.length && !g.check.length && !g.closed.length && !M.newProblems;
  const main = (
    <div className="flex min-w-0 flex-col gap-3">
      {(r1.length > 0 || r2.length > 0) && <div className="grid min-w-0 flex-1 gap-3" style={{ gridTemplateColumns: `repeat(${T}, minmax(0,1fr))` }}>
        {r1.map((k) => block(k, phone ? 1 : r1.length === 1 ? 12 : 6, { big: true, max: right.c1, limit: 6 }))}
        {r2.map((k) => block(k, sp2(k), { max: mx2(k), limit: k === "soon" ? 8 : 6, thumbs: k === "check" }))}
      </div>}
      <Closed rows={g.closed} card={(t, i) => card(t, i)} max={3} />
    </div>
  );
  const events = (tiles: boolean) => <Events tiles={tiles} ev={ev} eventsOk={P.eventsOk} w={P.w} today={P.today} onOpenEvent={P.onOpenEvent} />;
  return (
    <div ref={ref} className="flex min-w-0 flex-col gap-3.5">
      {M.bar}
      <ProblemsLink n={M.newProblems} w={P.w} onClick={P.onProblems} />
      {none ? <Empty tasks={P.tasks} w={P.w} /> : null}
      {right.on ? <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: `minmax(0,1fr) ${sideW}px` }}>{main}
        <div className="flex min-w-0 flex-col gap-3">{events(false)}{block("check", 1, { max: 1, limit: 6, thumbs: true })}</div></div>
        : <>{main}{events(true)}</>}
    </div>
  );
}
