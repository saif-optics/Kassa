// Колокольчик в шапке (у всех с правом «Задания»): непрочитанные напоминания из очереди notify_queue (rpc my_notifications),
// опрос раз в минуту (функции нет — опрос прекращается; в демо базу не спрашиваем); нажатие на строку — отметка «прочитано» и переход к заданию (#tasks?task=<id>).
// База без очереди (миграция 20261208_01 не применена) — колокольчика нет. В демо — примеры из features/tasks/demo.ts.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Bell as BellIcon, CheckCheck, CircleAlert, Hourglass, ListPlus, Undo2, Check, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { canPerm, useAccess } from "@/lib/access";
import { go } from "@/lib/go";
import { client, isDemo } from "@/lib/source";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";

interface Note { id: string; kind: string; task_id: string | null; title: string; body: string; due_at: string; created_at: string; read_at: string | null }
const KIND: Record<string, { label: string; icon: LucideIcon; tone: string }> = {
  assigned: { label: "Новое задание", icon: ListPlus, tone: "bg-primary/12 text-primary" },
  due_tomorrow: { label: "Срок завтра", icon: AlarmClock, tone: "bg-primary/12 text-primary" },
  due_today: { label: "Срок сегодня", icon: AlarmClock, tone: "bg-warn-soft text-warn" },
  overdue: { label: "Просрочено", icon: CircleAlert, tone: "bg-minus-soft text-minus" },
  awaiting_check: { label: "Ждёт проверки", icon: Hourglass, tone: "bg-warn-soft text-warn" },
  verified: { label: "Принято", icon: Check, tone: "bg-plus-soft text-plus" },
  returned: { label: "Вернули в работу", icon: Undo2, tone: "bg-minus-soft text-minus" },
  problem_urgent: { label: "Срочная проблема", icon: TriangleAlert, tone: "bg-minus-soft text-minus" },
  problem_new: { label: "Проблема с точки", icon: TriangleAlert, tone: "bg-warn-soft text-warn" },
};
const gone = (e: unknown) => { const x = e as { code?: string; message?: string } | null; return /^(PGRST20[245]|42P01|42883)$/.test(String(x?.code || "")) || /schema cache|does not exist|could not find/i.test(String(x?.message || "")); };

async function load(admin: boolean): Promise<Note[] | null> {
  if (isDemo) { const s = (await import("@/features/tasks/demo")).demoStore(); return [...(admin ? s.notes.admin : s.notes.staff)]; }
  const r = await client().rpc("my_notifications");
  if (r.error) { if (r.status === 404 || gone(r.error)) return null; throw r.error; }
  return Array.isArray(r.data) ? (r.data as Note[]) : [];
}
async function markRead(admin: boolean, ids: string[] | null) {
  if (isDemo) { const s = (await import("@/features/tasks/demo")).demoStore(), now = new Date().toISOString(); (admin ? s.notes.admin : s.notes.staff).forEach((n) => { if (!ids || ids.includes(n.id)) n.read_at ||= now; }); return; }
  const r = await client().rpc("notify_read", { p_ids: ids }); if (r.error) throw r.error;
}
const when = (t: string) => {
  const d = new Date(t); if (isNaN(+d)) return "";
  const day = (x: Date) => new Date(+x + 5 * 3600e3).toISOString().slice(0, 10), today = day(new Date()), dd = day(d);
  const hm = d.toLocaleTimeString("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" });
  return (dd === today ? "сегодня" : `${dd.slice(8, 10)}.${dd.slice(5, 7)}`) + " " + hm;
};

export function Bell() {
  const a = useAccess(), on = canPerm(a, "tasks"), phone = useIsPhone(), qc = useQueryClient(), [open, setOpen] = useState(false);
  const key = ["kassa-notify", a.email, a.role];
  // data === null — функции в базе нет (404): больше не опрашиваем; демо — примеры из памяти, без опроса
  const q = useQuery({ queryKey: key, queryFn: () => load(a.isAdmin), enabled: on, refetchInterval: (x) => (isDemo || x.state.data === null ? false : 60_000), staleTime: (x) => (isDemo || x.state.data === null ? Infinity : 30_000), retry: false });
  if (!on || q.data === null || (q.error && !q.data)) return null;
  const list = q.data || [], unread = list.filter((n) => !n.read_at).length;
  const read = async (ids: string[] | null) => { try { await markRead(a.isAdmin, ids); } catch { /* не страшно: отметится в следующий раз */ } await qc.invalidateQueries({ queryKey: key }); };
  const pick = (n: Note) => { setOpen(false); if (!n.read_at) void read([n.id]); if (n.task_id) go("tasks", { task: n.task_id }); else go("tasks"); };
  return (
    <>
      <Button variant="secondary" size="icon-lg" className="glass relative rounded-full" onClick={() => setOpen(true)} aria-label={unread ? `Уведомления: непрочитанных ${unread}` : "Уведомления"} title="Уведомления">
        <BellIcon />
        {unread > 0 && <span aria-hidden="true" className="num absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-minus px-1 text-[11px] leading-none font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(88dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-md")}>
          <SheetHeader className="border-b border-border p-4">
            <SheetTitle>Уведомления</SheetTitle>
            <SheetDescription>{unread ? `Непрочитанных: ${unread}` : "Всё прочитано"} · за 7 дней</SheetDescription>
            {unread > 0 && <Button type="button" variant="secondary" size="sm" className="mt-1 self-start rounded-full" onClick={() => read(null)}><CheckCheck />Прочитать все</Button>}
          </SheetHeader>
          <div className="flex flex-col gap-2 p-3">
            {!list.length && <p className="px-2 py-6 text-center text-[13.5px] text-muted-foreground">Уведомлений нет</p>}
            {list.map((n) => { const k = KIND[n.kind] || { label: "Задание", icon: BellIcon, tone: "bg-muted text-muted-foreground" }, I = k.icon; return (
              <button key={n.id} type="button" onClick={() => pick(n)}
                className={cn("glass-inner flex min-w-0 items-start gap-3 rounded-2xl px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40", n.read_at && "opacity-70")}>
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-[15px]", k.tone)}><I className="size-[18px]" strokeWidth={1.9} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2"><small className="truncate text-[11.5px] font-semibold text-muted-foreground">{k.label}</small><small className="num shrink-0 text-[11px] text-muted-foreground">{when(n.due_at)}</small></span>
                  <b className="block truncate text-[14px] font-semibold">{n.title}</b>
                  {n.body && <span className="line-clamp-2 text-[12.5px] whitespace-pre-line text-muted-foreground">{n.body}</span>}
                </span>
                {!n.read_at && <i aria-label="не прочитано" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
              </button>); })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
