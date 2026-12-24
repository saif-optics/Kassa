// Общие мелочи «Заданий»: список людей, чип «кому видно», строка дня (задание или событие), цветные метки.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Hourglass, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Access } from "@/lib/access";
import { Avatar, PointChip, usePointCol } from "@/features/users/common";
import { ROLES, initials, listUsers, permsOf, type UserRow } from "@/features/users/logic";
import { MON_SHORT, TONE_COL, diffDays, lc, type CalItem, type Scoped, type Tone } from "./calendar";
import { isOpen, type CalEvent, type Task } from "./logic";

export const mixC = (c: string, p: number) => `color-mix(in srgb, ${c} ${p}%, transparent)`;
const VIOLET = "var(--chart-2)";

/** люди для выбора и подписей: только владелец и админ (список — RPC access_list); остальным — пусто */
export function useUsers(a: Access) {
  const q = useQuery({ queryKey: ["kassa-users"], queryFn: listUsers, enabled: a.isAdmin, staleTime: 30_000, retry: false });
  return useMemo(() => (q.data || []).filter((u) => u.active), [q.data]);
}
export const userName = (u?: UserRow | null) => (u ? u.label || u.email.split("@")[0] : "");
export const userHint = (u: UserRow) => [u.point || "все точки", ROLES[u.role]].join(" · ");
/** кто может отвечать за задание точки: активные с правом «Задания», основная точка = точка задания (точки просмотра не считаются) */
export const pointPeople = (users: UserRow[], point: string) => users.filter((u) => u.active && u.point === point && u.role !== "owner" && u.role !== "admin" && !!permsOf(u).tasks);
/** кто может устранять проблему точки: люди этой точки с правом «Задания» и владелец с админами (как проверяет tasks_problem_take) */
export const problemPeople = (users: UserRow[], point: string | null) => [
  ...users.filter((u) => u.active && (u.role === "owner" || u.role === "admin")),
  ...(point ? pointPeople(users, point) : []),
];
/** все, кому можно поручить задание «человеку»: активные с правом «Задания» (и админы) */
export const taskPeople = (users: UserRow[]) => users.filter((u) => u.active && !!permsOf(u).tasks);

export interface Who { me: Access; users: UserRow[]; col: (p?: string | null) => string }
export function useWho(a: Access, users: UserRow[]): Who {
  const col = usePointCol();
  return { me: a, users, col };
}
/** подпись человека: «Вы», имя из списка, текст исполнителя или начало почты */
export function personName(w: Who, s: Scoped & { assignee?: string | null; mine?: boolean }) {
  const em = lc(s.assignee_email);
  if (s.mine || (em && em === lc(w.me.email))) return "Вы";
  if (!em) return s.assignee || "Человек";
  return userName(w.users.find((u) => lc(u.email) === em)) || s.assignee || (w.me.isAdmin ? em.split("@")[0] : "Вы");
}

/** спокойная пилюля «Вы»: задание, где вошедший — ответственный */
export const MineChip = ({ className }: { className?: string }) => <span className={cn("inline-flex h-[18px] shrink-0 items-center rounded-full bg-primary/12 px-2 align-[-3px] text-[12px] font-bold text-primary", className)}>Вы</span>;

/** кому видно: все — иконка, точка — цветной кружок, человек — аватар с инициалами */
export function ScopeChip({ s, w, className }: { s: Scoped & { assignee?: string | null }; w: Who; className?: string }) {
  if (s.scope === "all") return <span className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-primary/12 px-2 text-[12px] font-semibold text-primary", className)}><Users className="size-3.5" />Все</span>;
  if (s.scope === "point") return <PointChip color={w.col(s.point)} className={cn("h-6 text-[12px]", className)}>{s.point || "Точка"}</PointChip>;
  const n = personName(w, s);
  return <span className={cn("inline-flex h-6 max-w-full shrink-0 items-center gap-1.5 rounded-full py-0 pr-2.5 pl-0.5 text-[12px] font-semibold", className)} style={{ background: mixC(VIOLET, 15), color: VIOLET }}>
    <Avatar text={initials(n).slice(0, 1)} color={VIOLET} size={20} /><span className="min-w-0 truncate">{n}</span></span>;
}
/** то же словами, для строки события: «все точки», «Премиум», «Мадина» */
export const scopeWords = (s: Scoped & { assignee?: string | null }, w: Who) => (s.scope === "all" ? "все точки" : s.scope === "point" ? s.point || "точка" : personName(w, s));

/** ответственный словами: «Вы», имя из списка или подпись задания; у старых заданий без ответственного — пусто */
export function assigneeName(w: Who, t: Task) {
  if (t.mine || (t.assignee_email && lc(t.assignee_email) === lc(w.me.email))) return "Вы";
  const u = t.assignee_email ? w.users.find((x) => lc(x.email) === lc(t.assignee_email)) : null;
  return userName(u) || t.assignee || "";
}

/** кто сообщил о проблеме (или создал задание): «Вы»; админу — имя автора из списка людей; иначе «Сотрудник точки» / «Владелец» */
export function reporterName(w: Who, t: Task) {
  if (t.created_by && lc(t.created_by) === lc(w.me.email)) return "Вы";
  const u = t.created_by ? w.users.find((x) => lc(x.email) === lc(t.created_by)) : null;
  if (u) return userName(u);
  return t.source === "seller" ? (t.created_label === "Вы" ? "Вы" : "Сотрудник точки") : t.created_label || "Владелец";
}
/** давность: «только что», «25 мин назад», «2 ч назад», «3 дн. назад» */
export function agoText(iso: string, now = Date.now()) {
  const m = Math.floor((now - +new Date(iso)) / 60000);
  if (!isFinite(m)) return "";
  if (m < 1) return "только что";
  if (m < 60) return `${m} мин назад`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} ч назад`;
  return `${Math.floor(m / 1440)} дн. назад`;
}

/** кружок-галочка у задания: принято — зелёная галочка, ждёт проверки — жёлтые часы; админ жмёт — «Принять» */
export function Check22({ done, wait, can, label, onClick }: { done: boolean; wait?: boolean; can: boolean; label: string; onClick?: () => void }) {
  const cls = cn("grid size-[22px] shrink-0 place-items-center rounded-[7px] transition-colors", done ? "bg-plus text-[#04202b]" : wait ? "bg-warn-soft text-warn shadow-[inset_0_0_0_2px_var(--warn)]" : "shadow-[inset_0_0_0_2px_var(--border)]");
  const body = done ? <Check className="size-3.5" strokeWidth={3} /> : wait ? <Hourglass className="size-3" strokeWidth={2.4} /> : null;
  if (!can) return <span aria-hidden="true" className={cn(cls, !done && "opacity-60")}>{body}</span>;
  // цель касания 44×44 (поля по 11 px съедены отрицательным отступом — вид и раскладка как у квадрата 22×22)
  return <button type="button" role="checkbox" aria-checked={done} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick?.(); }}
    className="group relative -m-[11px] grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] outline-none focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-primary/50">
    <span className={cn(cls, "group-hover:shadow-[inset_0_0_0_2px_var(--primary)]", done && "group-hover:opacity-85")}>{body}</span></button>;
}

/** плитка даты у события: число и месяц */
export function DateTile({ day, className }: { day: string; className?: string }) {
  return <span className={cn("grid w-[52px] shrink-0 place-items-center rounded-xl py-1.5 leading-none", className)} style={{ background: mixC(VIOLET, 16), color: VIOLET }}>
    <b className="num text-[16px]">{+day.slice(8, 10)}</b><span className="mt-1 text-[11px] font-semibold">{MON_SHORT[+day.slice(5, 7) - 1]}</span></span>;
}

/** срок словами: «просрочено 2 дн.» коралловым, «до 20:00», «до 05.12» */
export function dueWords(t: Task, today: string): { text: string; over: boolean } {
  if (t.status === "done") return { text: "ждёт проверки", over: false };
  if (isOpen(t) && t.due && t.due < today) { const n = diffDays(today, t.due); return { text: `просрочено ${n} дн.`, over: true }; }
  if (t.due_time) return { text: "до " + t.due_time, over: false };
  if (t.due && t.due !== today) return { text: "до " + t.due.slice(8, 10) + "." + t.due.slice(5, 7), over: false };
  return { text: t.due ? "в течение дня" : "", over: false };
}

/** строка списка дня: задание с галочкой и полоской важности или событие с плиткой даты */
export function DayRow({ it, w, today, day, onToggle, onOpen, card, i = 0 }: { it: CalItem; w: Who; today: string; day: string; onToggle: (t: Task) => void; onOpen: (it: CalItem) => void; card?: boolean; i?: number }) {
  void i;
  const wrap = cn("flex min-w-0 items-center gap-3", card ? "glass rounded-[22px] px-4 py-3.5" : "border-t border-border/70 py-2.5 group-first/leave:border-t-0");
  const open = (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(it); } };
  if (it.kind === "event" && it.event) {
    const e: CalEvent = it.event, d = e.starts_on < day ? day : e.starts_on;
    return (
      <div role="button" tabIndex={0} onClick={() => onOpen(it)} onKeyDown={open} className={cn(wrap, "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/40")}>
        <DateTile day={d} />
        <div className="min-w-0 flex-1"><b className="block truncate text-[14.5px] font-semibold">{e.title}</b>
          <span className="block truncate text-[12.5px] text-muted-foreground">{[it.time, scopeWords(e, w)].filter(Boolean).join(" · ")}</span></div>
      </div>
    );
  }
  const t = it.task as Task, dw = dueWords(t, today), tone: Tone = it.tone, done = t.status === "closed";
  // админ принимает галочкой сданное задание; у проблемы с точки галочка открывает карточку (срок, ответственный, причина закрытия)
  const problem = t.source === "seller", can = w.me.isAdmin && (t.status === "done" || (problem && !done));
  return (
    <div className={wrap}>
      <Check22 done={done} wait={t.status === "done"} can={can} label={problem ? "Открыть проблему" : "Принять"} onClick={() => (problem ? onOpen(it) : onToggle(t))} />
      <span aria-hidden="true" className="w-1 self-stretch rounded-full" style={{ background: TONE_COL[tone] }} />
      <div role="button" tabIndex={0} onClick={() => onOpen(it)} onKeyDown={open} className="min-w-0 flex-1 cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
        <b className={cn("block truncate text-[14.5px] font-semibold", done && "text-muted-foreground line-through")}>{t.title}</b>
        <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <ScopeChip s={t} w={w} />
          {t.scope !== "person" && (t.mine ? <MineChip /> : assigneeName(w, t) && <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{assigneeName(w, t)}</span>)}
          {dw.text && <span className={cn("text-[12.5px]", dw.over ? "font-semibold text-minus" : t.status === "done" ? "font-semibold text-warn" : "text-muted-foreground")}>{dw.text}</span>}
        </span>
      </div>
    </div>
  );
}
