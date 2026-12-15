// Формы «Задание» и «Событие» (лист справа, на телефоне — снизу): название, описание, срок или дата, кому. Проверка полей — zod.
// Задание (с 08.12.2026): срок и ответственный обязательны; «Точка» — человек этой точки (форма помнит последнего по точке),
// «Человек», «Каждой точке» — по заданию на каждую точку со своим ответственным (одним вызовом tasks_create_batch). «Все» — только у событий.
import { useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Segments } from "@/components/Segments";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import type { UserRow } from "@/features/users/logic";
import { Checkbox } from "@/components/ui/checkbox";
import { pointPeople, taskPeople, userHint, userName } from "./common";
import { lc } from "./calendar";
import { KINDS, MAXLEN, PRI, SCOPE_NAME, TASK_POINTS, errMsg, type NewBatch, type NewEvent, type NewTask, type Priority, type Scope } from "./logic";

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const date = z.string().refine((v) => !v || DATE.test(v), "Неверная дата");
const time = z.string().refine((v) => !v || TIME.test(v), "Неверное время");
const base = {
  title: z.string().trim().min(1, "Напишите название").max(MAXLEN.title, `Не больше ${MAXLEN.title} знаков`),
  body: z.string().max(MAXLEN.body, `Не больше ${MAXLEN.body} знаков`),
  scope: z.enum(["all", "point", "person"]), point: z.string(), person: z.string(),
};
type Sc = { scope: Scope; point: string; person: string };
const scopeRule = (v: Sc, ctx: z.RefinementCtx) => {
  if (v.scope === "point" && !v.point) ctx.addIssue({ code: "custom", path: ["point"], message: "Выберите точку" });
  if (v.scope === "person" && !v.person) ctx.addIssue({ code: "custom", path: ["person"], message: "Выберите человека" });
};
type Who = "point" | "person" | "each";
const WHO_NAME: Record<Who, string> = { point: "Точка", person: "Человек", each: "Каждой точке" };
const taskSchema = z.object({
  title: base.title, body: base.body, priority: z.enum(["low", "normal", "high"]), due: z.string().regex(DATE, "Укажите срок"), time,
  scope: z.enum(["point", "person", "each"]), point: z.string(), person: z.string(),
  each: z.record(z.string(), z.object({ person: z.string(), skip: z.boolean() })),
}).superRefine((v, ctx) => {
  if (v.scope === "point" && !v.point) ctx.addIssue({ code: "custom", path: ["point"], message: "Выберите точку" });
  if (v.scope !== "each" && !v.person) ctx.addIssue({ code: "custom", path: ["person"], message: "Укажите ответственного" });
  if (v.scope === "each") {
    const on = TASK_POINTS.filter((p) => !v.each[p]?.skip);
    if (!on.length) ctx.addIssue({ code: "custom", path: ["each"], message: "Выберите хотя бы одну точку" });
    else if (on.some((p) => !v.each[p]?.person)) ctx.addIssue({ code: "custom", path: ["each"], message: "У каждой точки — ответственный, или отметьте «пропустить»" });
  }
});
// последний выбранный ответственный по точке — подставляется в следующий раз
const LAST = (p: string) => "kassa-web.tasks.lastAssignee." + p;
const readLast = (p: string) => { try { return localStorage.getItem(LAST(p)) || ""; } catch { return ""; } };
const saveLast = (p: string, email: string) => { try { if (email) localStorage.setItem(LAST(p), email); } catch { /* нет хранилища */ } };
/** кого подставить: последнего выбранного (если он ещё в точке), иначе единственного человека точки */
const defPerson = (users: UserRow[], p: string) => { const ppl = pointPeople(users, p), last = readLast(p); return ppl.some((u) => lc(u.email) === last) ? last : ppl.length === 1 ? lc(ppl[0].email) : ""; };
const eventSchema = z.object({ ...base, kind: z.string(), date: z.string().regex(DATE, "Укажите дату"), allDay: z.boolean(), startTime: time, endDate: date, endTime: time }).superRefine((v, ctx) => {
  scopeRule(v, ctx);
  if (v.endDate && v.endDate < v.date) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Конец раньше начала" });
  if (!v.allDay && v.endTime && !v.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "Сначала время начала" });
  if (!v.allDay && v.startTime && v.endTime && (!v.endDate || v.endDate === v.date) && v.endTime < v.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "Конец раньше начала" });
});

const Field = ({ label, count, error, children, className }: { label: string; count?: string; error?: string; children: ReactNode; className?: string }) => (
  <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
    <div className="flex items-baseline justify-between gap-2"><Label className="text-[12.5px] text-muted-foreground">{label}</Label>{count && <span className="num text-[11px] text-muted-foreground">{count}</span>}</div>
    {children}
    {error && <p role="alert" className="text-[12px] text-minus">{error}</p>}
  </div>
);

function Shell({ open, onClose, title, hint, children }: { open: boolean; onClose: () => void; title: string; hint: string; children: ReactNode }) {
  const phone = useIsPhone();
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(92dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-md")}>
        <SheetHeader className="border-b border-border p-4"><SheetTitle>{title}</SheetTitle><SheetDescription>{hint}</SheetDescription></SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}

const Pick = ({ value, onChange, items, placeholder, label, error }: { value: string; onChange: (v: string) => void; items: { key: string; label: string; hint?: string }[]; placeholder: string; label: string; error?: string }) => (
  <Field label={label} error={error}>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} aria-invalid={!!error} className="h-10 w-full rounded-lg"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{items.map((i) => <SelectItem key={i.key} value={i.key}>{i.label}{i.hint && <span className="ml-1.5 text-muted-foreground">· {i.hint}</span>}</SelectItem>)}</SelectContent>
    </Select>
  </Field>
);

/** «Кому видно»: все / точка / человек + выбор точки или человека */
function Whom({ f, users, points, errors }: { f: ReturnType<typeof useForm<any>>; users: UserRow[]; points: string[]; errors: Record<string, { message?: string } | undefined> }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const scope = f.watch("scope") as Scope;
  const set = (k: string, v: string) => f.setValue(k, v, { shouldValidate: true, shouldDirty: true });
  return (
    <>
      <Field label="Кому видно">
        <Segments size="sm" aria-label="Кому видно" value={scope} onChange={(k) => { set("scope", k); }} items={(Object.keys(SCOPE_NAME) as Scope[]).map((k) => ({ key: k, label: SCOPE_NAME[k] }))} />
        <p className="text-[12px] text-muted-foreground">{scope === "all" ? "Увидят все сотрудники с доступом к заданиям." : scope === "point" ? "Увидят те, у кого доступ к этой точке." : "Увидит только этот человек и админы."}</p>
      </Field>
      {scope === "point" && <Pick label="Точка" value={f.watch("point")} onChange={(v) => set("point", v)} placeholder="Выберите точку" items={points.map((p) => ({ key: p, label: p }))} error={errors.point?.message} />}
      {scope === "person" && <Pick label="Человек" value={f.watch("person")} onChange={(v) => set("person", v)} placeholder={users.length ? "Выберите человека" : "Список людей недоступен"}
        items={users.map((u) => ({ key: u.email.toLowerCase(), label: userName(u), hint: userHint(u) }))} error={errors.person?.message} />}
    </>
  );
}

/** кому задание: точке (ответственный — из людей точки), человеку или каждой точке (таблица «точка → человек») */
function TaskWhom({ f, users, points, errors }: { f: ReturnType<typeof useForm<TF>>; users: UserRow[]; points: string[]; errors: ReturnType<typeof useForm<TF>>["formState"]["errors"] }) {
  const scope = f.watch("scope") as Who, point = f.watch("point"), each = f.watch("each");
  const opt = { shouldValidate: f.formState.isSubmitted, shouldDirty: true };
  const ppl = pointPeople(users, point), all = taskPeople(users);
  const setScope = (k: Who) => {
    f.setValue("scope", k, opt);
    if (k === "point") f.setValue("person", defPerson(users, point), opt);
    if (k === "person") f.setValue("person", "", opt);
  };
  const setPoint = (p: string) => { f.setValue("point", p, opt); f.setValue("person", defPerson(users, p), opt); };
  const setEach = (p: string, patch: Partial<{ person: string; skip: boolean }>) => f.setValue("each", { ...each, [p]: { ...each[p], ...patch } }, opt);
  return (
    <>
      <Field label="Кому">
        <Segments size="sm" aria-label="Кому" value={scope} onChange={(k) => setScope(k as Who)} items={(Object.keys(WHO_NAME) as Who[]).map((k) => ({ key: k, label: WHO_NAME[k] }))} />
        <p className="text-[12px] text-muted-foreground">{scope === "point" ? "Видят все на точке, отвечает один человек." : scope === "person" ? "Видит только этот человек и админы." : "По заданию на каждую точку, у каждой — свой ответственный."}</p>
      </Field>
      {scope === "point" && <Pick label="Точка" value={point} onChange={setPoint} placeholder="Выберите точку" items={points.map((p) => ({ key: p, label: p }))} error={errors.point?.message} />}
      {scope === "point" && <Pick label="Ответственный" value={f.watch("person")} onChange={(v) => f.setValue("person", v, opt)} placeholder={ppl.length ? "Выберите человека точки" : users.length ? "В точке нет людей с доступом к заданиям" : "Список людей недоступен"}
        items={ppl.map((u) => ({ key: lc(u.email), label: userName(u), hint: u.position || undefined }))} error={errors.person?.message} />}
      {scope === "person" && <Pick label="Ответственный" value={f.watch("person")} onChange={(v) => f.setValue("person", v, opt)} placeholder={all.length ? "Выберите человека" : "Список людей недоступен"}
        items={all.map((u) => ({ key: lc(u.email), label: userName(u), hint: userHint(u) }))} error={errors.person?.message} />}
      {scope === "each" && (
        <Field label="Точка → ответственный" error={(errors.each as { message?: string } | undefined)?.message}>
          <div className="flex flex-col gap-2">
            {points.map((p) => {
              const pp = pointPeople(users, p), row = each[p] || { person: "", skip: true };
              return (
                <div key={p} className={cn("grid min-w-0 grid-cols-[minmax(0,88px)_minmax(0,1fr)_auto] items-center gap-2", row.skip && "opacity-60")}>
                  <b className="truncate text-[13.5px]">{p}</b>
                  <Select value={row.person || undefined} onValueChange={(v) => setEach(p, { person: v, skip: false })} disabled={row.skip || !pp.length}>
                    <SelectTrigger aria-label={`Ответственный · ${p}`} className="h-10 w-full min-w-0 rounded-lg"><SelectValue placeholder={pp.length ? "Человек" : "нет людей"} /></SelectTrigger>
                    <SelectContent>{pp.map((u) => <SelectItem key={u.email} value={lc(u.email)}>{userName(u)}</SelectItem>)}</SelectContent>
                  </Select>
                  <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><Checkbox checked={row.skip} onCheckedChange={(c) => setEach(p, { skip: c === true })} aria-label={`Пропустить ${p}`} />пропустить</label>
                </div>);
            })}
          </div>
        </Field>
      )}
    </>
  );
}

const Actions = ({ busy, ok, onClose }: { busy: boolean; ok: string; onClose: () => void }) => (
  <div className="flex gap-2 pt-1">
    <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full">{ok}</Button>
    <Button type="button" variant="secondary" onClick={onClose} className="h-10 flex-1 rounded-full">Отмена</Button>
  </div>
);

/** points — точки для новых заданий и событий (без закрытых, settings/sales.closed); нет — все TASK_POINTS */
export interface FormEnv { users: UserRow[]; point: string; points?: string[] }

/** новое задание (админ) */
/** initial — заготовка из чата («Сделать заданием»): название, текст, точка беседы и предупреждение */
export interface TaskInitial { title: string; body: string; point?: string | null; notice?: string }
export function TaskSheet({ open, onClose, day, env, onSave, onBatch, initial }: { open: boolean; onClose: () => void; day: string; env: FormEnv; onSave: (v: NewTask) => Promise<void>; onBatch: (v: NewBatch) => Promise<void>; initial?: TaskInitial | null }) {
  return <Shell open={open} onClose={onClose} title="Новое задание" hint="Срок и ответственный обязательны">{open && <TaskForm key={day + (initial?.title || "")} day={day} env={env} initial={initial} onSave={onSave} onBatch={onBatch} onClose={onClose} />}</Shell>;
}
type TF = z.infer<typeof taskSchema>;
function TaskForm({ day, env, initial, onSave, onBatch, onClose }: { day: string; env: FormEnv; initial?: TaskInitial | null; onSave: (v: NewTask) => Promise<void>; onBatch: (v: NewBatch) => Promise<void>; onClose: () => void }) {
  const pts = env.points || TASK_POINTS, p0 = initial?.point && pts.includes(initial.point) ? initial.point : env.point && pts.includes(env.point) ? env.point : pts[0] || "";
  // закрытая точка в режиме «каждой точке» сразу пропущена: задание на неё не создаётся
  const each0 = Object.fromEntries(TASK_POINTS.map((p) => { const d = defPerson(env.users, p); return [p, { person: d, skip: !pts.includes(p) || !pointPeople(env.users, p).length }]; }));
  const f = useForm<TF>({ resolver: zodResolver(taskSchema), defaultValues: { title: initial?.title || "", body: initial?.body || "", priority: "normal", due: day, time: "", scope: "point", point: p0, person: defPerson(env.users, p0), each: each0 } });
  const [busy, setBusy] = useState(false), { errors } = f.formState, v = f.watch();
  const name = (em: string) => userName(env.users.find((u) => lc(u.email) === lc(em)));
  const submit = f.handleSubmit(async (x) => {
    if (busy) return;
    setBusy(true);
    try {
      const common = { title: x.title.trim(), body: x.body.trim(), priority: x.priority, due: x.due, time: x.time };
      if (x.scope === "each") {
        const items = TASK_POINTS.filter((p) => !x.each[p]?.skip).map((p) => ({ point: p, person: x.each[p].person, personLabel: name(x.each[p].person) }));
        await onBatch({ ...common, items });
        items.forEach((it) => saveLast(it.point, lc(it.person)));
        toast.success(`Создано заданий: ${items.length}`);
      } else {
        await onSave({ ...common, scope: x.scope, point: x.point, person: x.person, personLabel: name(x.person) });
        if (x.scope === "point") saveLast(x.point, lc(x.person));
        toast.success("Задание создано");
      }
      onClose();
    } catch (e) { toast.error(errMsg(e)); }
    setBusy(false);
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3.5 p-4">
      {initial?.notice && <p role="note" className="rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] text-warn">{initial.notice}</p>}
      <Field label="Название" count={`${v.title.length}/${MAXLEN.title}`} error={errors.title?.message}><Input {...f.register("title")} maxLength={MAXLEN.title} aria-invalid={!!errors.title} autoFocus className="h-10" /></Field>
      <Field label="Описание" count={`${v.body.length}/${MAXLEN.body}`} error={errors.body?.message}><Textarea {...f.register("body")} maxLength={MAXLEN.body} className="min-h-20 text-[14px]" /></Field>
      <Field label="Важность">
        <Controller control={f.control} name="priority" render={({ field }) => <Segments size="sm" aria-label="Важность" value={field.value} onChange={(k) => field.onChange(k as Priority)} items={(Object.keys(PRI) as Priority[]).map((k) => ({ key: k, label: PRI[k] }))} />} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Срок" error={errors.due?.message}><Input type="date" {...f.register("due")} required aria-invalid={!!errors.due} className="h-10" /></Field>
        <Field label="Время (необязательно)" error={errors.time?.message}><Input type="time" {...f.register("time")} aria-invalid={!!errors.time} className="h-10" /></Field>
      </div>
      <TaskWhom f={f} users={env.users} points={pts} errors={errors} />
      <Actions busy={busy} ok={busy ? "Создаём…" : v.scope === "each" ? `Создать (${TASK_POINTS.filter((p) => !v.each[p]?.skip).length})` : "Создать"} onClose={onClose} />
    </form>
  );
}

/** новое событие (админ) */
export function EventSheet({ open, onClose, day, env, onSave }: { open: boolean; onClose: () => void; day: string; env: FormEnv; onSave: (v: NewEvent) => Promise<void> }) {
  return <Shell open={open} onClose={onClose} title="Новое событие" hint="Собрание, поставка, зарплата и другое">{open && <EventForm key={day} day={day} env={env} onSave={onSave} onClose={onClose} />}</Shell>;
}
type EF = z.infer<typeof eventSchema>;
function EventForm({ day, env, onSave, onClose }: { day: string; env: FormEnv; onSave: (v: NewEvent) => Promise<void>; onClose: () => void }) {
  const f = useForm<EF>({ resolver: zodResolver(eventSchema), defaultValues: { title: "", body: "", kind: "meeting", date: day, allDay: false, startTime: "", endDate: "", endTime: "", scope: "all", point: env.point && (env.points || TASK_POINTS).includes(env.point) ? env.point : (env.points || TASK_POINTS)[0] || "", person: "" } });
  const [busy, setBusy] = useState(false), { errors } = f.formState, v = f.watch();
  const submit = f.handleSubmit(async (x) => {
    setBusy(true);
    try { await onSave({ ...x, title: x.title.trim(), body: x.body.trim() }); toast.success("Событие создано"); onClose(); } catch (e) { toast.error(errMsg(e)); }
    setBusy(false);
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3.5 p-4">
      <Field label="Название" count={`${v.title.length}/${MAXLEN.title}`} error={errors.title?.message}><Input {...f.register("title")} maxLength={MAXLEN.title} aria-invalid={!!errors.title} autoFocus className="h-10" /></Field>
      <Field label="Описание" count={`${v.body.length}/${MAXLEN.body}`} error={errors.body?.message}><Textarea {...f.register("body")} maxLength={MAXLEN.body} className="min-h-16 text-[14px]" /></Field>
      <Field label="Что за событие">
        <Controller control={f.control} name="kind" render={({ field }) => <Segments size="sm" aria-label="Вид события" value={field.value} onChange={field.onChange} items={Object.entries(KINDS).map(([key, label]) => ({ key, label }))} />} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Дата" error={errors.date?.message}><Input type="date" {...f.register("date")} aria-invalid={!!errors.date} className="h-10" /></Field>
        <Field label="Конец (дата)" error={errors.endDate?.message}><Input type="date" {...f.register("endDate")} min={v.date} aria-invalid={!!errors.endDate} className="h-10" /></Field>
      </div>
      <label className="flex items-center gap-2.5 text-[13.5px]"><Controller control={f.control} name="allDay" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Весь день" />} />Весь день</label>
      {!v.allDay && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Начало" error={errors.startTime?.message}><Input type="time" {...f.register("startTime")} aria-invalid={!!errors.startTime} className="h-10" /></Field>
          <Field label="Конец (время)" error={errors.endTime?.message}><Input type="time" {...f.register("endTime")} aria-invalid={!!errors.endTime} className="h-10" /></Field>
        </div>
      )}
      <Whom f={f as never} users={env.users} points={env.points || TASK_POINTS} errors={errors as never} />
      <Actions busy={busy} ok="Создать" onClose={onClose} />
    </form>
  );
}
