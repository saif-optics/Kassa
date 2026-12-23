// Вкладка «Проблемы» раздела «Задания»: только проблемы с точки (source seller). Сверху итоги — новые (без срока, ждут решения
// владельца), в работе (просрочено красным), ждут проверки, решено за 14 дней; фильтры — точка, тип, только срочные;
// группы — «Срочные и новые», «В работе», «Ждут проверки», «Решено». Нажатие на карточку — подробности (там «Устранение» у владельца).
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Banknote, CheckCheck, CircleHelp, CreditCard, Hourglass, Package, Paperclip, Store, TriangleAlert, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { FilterBar } from "@/components/FilterSheet";
import { Fold } from "@/components/Fold";
import { Segments } from "@/components/Segments";
import { Chip, Tile, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { myPoints, type Access } from "@/lib/access";
import { land } from "@/lib/motion";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { pl } from "@/features/pay/logic";
import { PointChip } from "@/features/users/common";
import { TONE_COL, ddmm, type Tone } from "./calendar";
import { agoText, assigneeName, mixC, reporterName, type Who } from "./common";
import { CLOSED_DAYS, ST, TASK_POINTS, isNewProblem, isOverdue, problemStats, type PType, type ProblemType, type Task, type TaskFile } from "./logic";
import { Leave, useLeaving } from "@/components/Leaving";

const ROW = "flex flex-col gap-1.5 @min-[1060px]/main:flex-row @min-[1060px]/main:items-end @min-[1060px]/main:justify-between @min-[1060px]/main:gap-3";
const ICON: Record<PType, LucideIcon> = { cash: Banknote, terminal: CreditCard, goods: Package, client: UserRound, place: Store, other: CircleHelp };
type GKey = "new" | "work" | "check" | "closed";
const GROUPS: { key: GKey; title: string; tone: Tone }[] = [
  { key: "new", title: "Срочные и новые", tone: "coral" }, { key: "work", title: "В работе", tone: "brand" },
  { key: "check", title: "Ждут проверки", tone: "amber" }, { key: "closed", title: "Решено", tone: "green" },
];
const groupOf = (t: Task): GKey => (t.status === "closed" ? "closed" : t.status === "done" ? "check" : isNewProblem(t) ? "new" : "work");

/** столбик карточек проблем: удалённая схлопывается, а не пропадает рывком */
function Kept({ rows, render }: { rows: Task[]; render: (t: Task, i: number) => React.ReactNode }) {
  const [view, gone] = useLeaving(rows, (t) => t.id);
  return <div className="flex flex-col gap-2">{view.map(({ row: t, leaving }, i) => <Leave key={t.id} leaving={leaving} gap={8} onGone={() => gone(t.id)}>{render(t, i)}</Leave>)}</div>;
}

export function ProblemsView({ tasks, files, types, w, a, today, onOpen }: {
  tasks: Task[]; files: TaskFile[]; types: ProblemType[]; w: Who; a: Access; today: string; onOpen: (id: string) => void;
}) {
  const phone = useIsPhone(), admin = a.isAdmin;
  const [point, setPoint] = useState("all"), [type, setType] = useState("all"), [urgent, setUrgent] = useState(false);
  const all = useMemo(() => tasks.filter((t) => t.source === "seller"), [tasks]);
  const points = useMemo(() => { const own = admin ? TASK_POINTS : myPoints(a, TASK_POINTS); return [...own, ...all.map((t) => t.point || "").filter((p) => p && !own.includes(p))].filter((p, i, x) => x.indexOf(p) === i); }, [admin, a, all]);
  const list = useMemo(() => all.filter((t) => (point === "all" || t.point === point) && (type === "all" || (t.ptype || "other") === type) && (!urgent || !!t.urgent)), [all, point, type, urgent]);
  const st = problemStats(list, today);
  const nFiles = useMemo(() => { const m = new Map<string, number>(); files.forEach((f) => m.set(f.task_id, (m.get(f.task_id) || 0) + 1)); return m; }, [files]);
  const groups = useMemo(() => {
    const at = (t: Task) => String(t.verified_at || t.done_at || t.updated_at || "");
    const due = (t: Task) => (t.due || "9999") + (t.due_time || "99");
    const sort: Record<GKey, (x: Task, y: Task) => number> = {
      new: (x, y) => +!!y.urgent - +!!x.urgent || y.created_at.localeCompare(x.created_at),
      work: (x, y) => due(x).localeCompare(due(y)),
      check: (x, y) => at(x).localeCompare(at(y)),
      closed: (x, y) => at(y).localeCompare(at(x)),
    };
    return GROUPS.map((g) => ({ ...g, rows: list.filter((t) => groupOf(t) === g.key && (g.key !== "closed" || (!!t.verified_at && Date.now() - +new Date(t.verified_at) <= CLOSED_DAYS * 864e5))).sort(sort[g.key]) })).filter((g) => g.rows.length);
  }, [list]);
  const on = +(point !== "all") + +(type !== "all") + +urgent;

  let k = 0; const nx = () => Math.min(k++, 8);
  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-3.5 @min-[640px]/main:grid-cols-4">
        <Tile i={nx()} icon={TriangleAlert} tone={st.newsUrgent ? "minus" : "warn"} glow={st.newsUrgent ? "minus" : "warn"} warn={st.newsUrgent > 0}>
          <TileLabel>Новые</TileLabel>
          <div className={ROW}><TileValue count={st.news} className={st.news ? "text-warn" : undefined} />
            <TileSub className="mt-0 min-w-0">{st.newsUrgent ? <Chip tone="minus">{st.newsUrgent} {pl(st.newsUrgent, "срочная", "срочных", "срочных")}</Chip> : <span>{st.news ? (admin ? "требуют решения" : "ждут владельца") : "все разобраны"}</span>}</TileSub></div>
        </Tile>
        <Tile i={nx()} icon={Wrench} tone={st.workOver ? "minus" : "brand"} warn={st.workOver > 0}>
          <TileLabel>В работе</TileLabel>
          <div className={ROW}><TileValue count={st.work} />
            <TileSub className="mt-0 min-w-0">{st.workOver ? <span className="font-semibold text-minus">{st.workOver} просрочено</span> : <span>{st.work ? "всё в срок" : "нет"}</span>}</TileSub></div>
        </Tile>
        <Tile i={nx()} icon={Hourglass} tone="warn">
          <TileLabel>Ждут проверки</TileLabel>
          <div className={ROW}><TileValue count={st.check} className={st.check ? "text-warn" : undefined} />
            <TileSub className="mt-0 min-w-0"><span>{st.check ? (admin ? "примите или верните" : "сданы владельцу") : "всё проверено"}</span></TileSub></div>
        </Tile>
        <Tile i={nx()} icon={CheckCheck} tone="plus" glow="plus">
          <TileLabel>Решено за {CLOSED_DAYS} дней</TileLabel>
          <div className={ROW}><TileValue count={st.solved} className={st.solved ? "text-plus" : undefined} />
            <TileSub className="mt-0 min-w-0"><span>принято владельцем</span></TileSub></div>
        </Tile>
      </div>

      <FilterBar count={on} summary={`${list.length} ${pl(list.length, "проблема", "проблемы", "проблем")}`}>
        {points.length > 1 && <Segments size="sm" aria-label="Точка" value={point} onChange={setPoint} items={[{ key: "all", label: "Все точки" }, ...points.map((p) => ({ key: p, label: p }))]} />}
        <Segments size="sm" aria-label="Тип проблемы" value={type} onChange={setType} items={[{ key: "all", label: "Любой тип" }, ...types.map((t) => ({ key: t.key, label: t.name }))]} />
        <label className="flex h-9 items-center gap-2.5 text-[13.5px] font-medium"><Switch checked={urgent} onCheckedChange={setUrgent} aria-label="Только срочные" />Только срочные</label>
      </FilterBar>

      {!groups.length && <div className="glass rounded-3xl px-4 py-8 text-center text-[13.5px] text-muted-foreground">{all.length ? "По фильтрам ничего не найдено" : "Проблем нет"}</div>}
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 px-1 text-[14px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE_COL[g.tone] }} />{g.title}<span className="num text-[13px] font-semibold text-muted-foreground">· {g.rows.length}</span></h2>
          <Fold id={`tasks.problems.${g.key}`} rows={g.rows} className="flex flex-col gap-2">
            {(sh) => <Kept rows={sh} render={(t, j) => <ProblemCard t={t} i={j} w={w} today={today} files={nFiles.get(t.id) || 0} types={types} phone={phone} onOpen={() => onOpen(t.id)} />} />}
          </Fold>
        </section>
      ))}
    </div>
  );
}

/** карточка проблемы: иконка типа, название, точка, кто сообщил и когда, фото; со сроком — «срок дд.мм · Имя» (просрочка красным) */
function ProblemCard({ t, i, w, today, files, types, phone, onOpen }: { t: Task; i: number; w: Who; today: string; files: number; types: ProblemType[]; phone: boolean; onOpen: () => void }) {
  const I = ICON[t.ptype || "other"] || CircleHelp, od = isOverdue(t, today), an = assigneeName(w, t);
  const tone = t.urgent && t.status !== "closed" ? "var(--minus)" : t.status === "closed" ? "var(--plus)" : "var(--chart-1)";
  const typeName = types.find((x) => x.key === (t.ptype || "other"))?.name || "Другое";
  return (
    <motion.button type="button" {...(i < 12 ? land(i) : {})} onClick={onOpen} aria-label={`Открыть проблему: ${t.title}`}
      className="glass-inner flex min-w-0 items-start gap-3 rounded-2xl px-3.5 py-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: mixC(tone, 16), color: tone }}><I className="size-5" strokeWidth={1.9} /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex min-w-0 items-start gap-2">
          <b className={cn("min-w-0 flex-1 text-[14.5px] leading-snug font-semibold [overflow-wrap:anywhere]", t.status === "closed" && "text-muted-foreground")}>{t.title}</b>
          {files > 0 && <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-[12px] text-muted-foreground" title="Фото и файлы"><Paperclip className="size-3.5" />{files}</span>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
          {t.urgent && t.status !== "closed" && <Chip tone="minus">Срочно</Chip>}
          {t.point && <PointChip color={w.col(t.point)} className="h-6 text-[12px]">{t.point}</PointChip>}
          {!phone && <span>{typeName}</span>}
          <span className="min-w-0 truncate">{reporterName(w, t)} · {agoText(t.created_at)}</span>
        </span>
        {(t.due || t.status === "done" || t.status === "closed") && (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
            {t.due && <span className={cn("min-w-0 truncate", od ? "font-semibold text-minus" : "text-muted-foreground")}>{od ? "просрочено · " : ""}срок {ddmm(t.due)}{t.due_time ? " " + t.due_time : ""}{an ? " · " + an : ""}</span>}
            {(t.status === "done" || t.status === "closed") && <Chip tone={t.status === "done" ? "warn" : "plus"}>{ST[t.status]}</Chip>}
          </span>
        )}
      </span>
    </motion.button>
  );
}
