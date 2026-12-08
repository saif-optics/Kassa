// Части раздела «Задания»: карточка задания (раскрывается), подробности с действиями по роли, файлы-доказательства,
// оболочка формы (лист снизу / карточка сверху), форма «Сообщить о проблеме».
// Действия: ответственный — «Взял в работу», «Сделано» (комментарий + фото/скриншот); владелец/админ — «Принять», «Вернуть в работу»,
// смена ответственного, удаление. Сотрудник сам задание не закрывает.
// Проблема с точки у владельца/админа: блок «Устранение» — срок, время, ответственный, комментарий → «В работу» (tasks_problem_take);
// «Закрыть без устранения» — только с причиной (от 3 знаков); из «В работе» «Принять» — с комментарием, из «Ждёт проверки» — как задание.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { CalendarClock, Camera, Check, ChevronDown, FileText, ImageIcon, Paperclip, Play, Send, Trash2, Undo2, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/Card";
import { Chip, type ChipTone } from "@/components/Tile";
import { DUR, EASE, land } from "@/lib/motion";
import { isDemo } from "@/lib/source";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { MAXLEN, PRI, PTYPE_NAME, PTYPES, REASON_MIN, ST, errMsg, fmtD, fmtT, isOpen, isOverdue, todayTash, type CommentKind, type NewProblem, type PType, type Priority, type ProblemType, type Status, type Task, type TaskComment, type TaskFile, type useTaskActions } from "./logic";
import { ACCEPT, MAX_FILES, isImage, signedUrl, sizeText } from "./files";
import { ScopeChip, assigneeName, pointPeople, problemPeople, reporterName, taskPeople, userName, type Who } from "./common";
import { addDays, lc } from "./calendar";

type Actions = ReturnType<typeof useTaskActions>;
const PRI_TONE: Record<Priority, ChipTone> = { high: "minus", normal: "muted", low: "info" };
/** статус цветом: ждёт проверки — жёлтый, принято — зелёный */
export const ST_TONE: Record<Status, ChipTone> = { new: "muted", work: "info", done: "warn", closed: "plus" };
const fail = (e: unknown) => { toast.error(errMsg(e)); };
const KIND_LABEL: Partial<Record<CommentKind, string>> = { problem: "проблема", done: "сдано", return: "вернули в работу" };
const KIND_BOX: Record<CommentKind, string> = { comment: "bg-background/60 dark:bg-white/5", problem: "bg-warn-soft", done: "bg-plus-soft", return: "bg-minus-soft" };
const KIND_TEXT: Record<CommentKind, string> = { comment: "text-muted-foreground", problem: "font-semibold text-warn", done: "font-semibold text-plus", return: "font-semibold text-minus" };

export function TaskCard({ t, comments, files, today, open, onToggle, act, i, w }: {
  t: Task; comments: TaskComment[]; files: TaskFile[]; today: string; open: boolean; onToggle: () => void; act: Actions; i: number; w: Who;
}) {
  const od = isOverdue(t, today), an = assigneeName(w, t);
  return (
    <motion.div {...(i < 12 ? land(i) : {})} className="glass-inner min-w-0 rounded-2xl px-3.5 py-3">
      <div role="button" tabIndex={0} aria-expanded={open} onClick={onToggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="flex cursor-pointer flex-col gap-1.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
        <div className="flex items-start gap-3">
          <b className="min-w-0 flex-1 text-[14px] leading-snug font-semibold [overflow-wrap:anywhere]">{t.title}</b>
          {files.length > 0 && <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-[12px] text-muted-foreground"><Paperclip className="size-3.5" />{files.length}</span>}
          <ChevronDown aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {t.source === "seller" && t.urgent ? <Chip tone="minus">Срочно</Chip> : <Chip tone={PRI_TONE[t.priority]}>{PRI[t.priority]}</Chip>}
          <Chip tone={ST_TONE[t.status]}>{ST[t.status]}</Chip>
          {t.due && <Chip tone={od ? "minus" : "muted"}>{od ? "Просрочено · " : "Срок "}{fmtD(t.due)}{t.due_time ? " " + t.due_time : ""}</Chip>}
          <ScopeChip s={t} w={w} />
          {t.source === "seller" && <Chip tone="warn">{t.ptype ? "Проблема · " + PTYPE_NAME[t.ptype].toLowerCase() : "от продавца"}</Chip>}
          {an && t.scope !== "person" && <span className="min-w-0 truncate text-[12px] text-muted-foreground">Ответственный: {an}</span>}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="more" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: DUR.base, ease: EASE.out }} className="overflow-hidden">
            <Details t={t} comments={comments} files={files} w={w} act={act} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** миниатюра файла: фото — картинка по подписанной ссылке (10 минут), PDF — значок; нажатие — открыть в новой вкладке. В демо — значок без ссылки */
function FileThumb({ f }: { f: TaskFile }) {
  const img = isImage(f.mime), live = !isDemo && !!f.path;
  const q = useQuery({ queryKey: ["task-file-url", f.path], queryFn: () => signedUrl(f.path), enabled: live && img, staleTime: 8 * 60_000, retry: false });
  const box = "relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted text-muted-foreground";
  const inner = q.data ? <img src={q.data} alt={f.name} className="size-full object-cover" loading="lazy" /> : img ? <ImageIcon className="size-6" /> : <FileText className="size-6" />;
  const open = async () => {
    const win = window.open("", "_blank"); // окно сразу — иначе браузер заблокирует открытие после ожидания ссылки
    try { const u = await signedUrl(f.path); if (win) win.location.href = u; else location.href = u; } catch (e) { win?.close(); fail(e); }
  };
  return (
    <figure className="flex w-16 shrink-0 flex-col gap-1">
      {live ? <button type="button" onClick={open} aria-label={`Открыть ${f.name}`} title={f.name} className={cn(box, "outline-none hover:ring-2 hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-primary/50")}>{inner}</button>
        : <span className={box} title={f.name + (isDemo ? " · в демо без файла" : "")}>{inner}</span>}
      <figcaption className="truncate text-[10.5px] text-muted-foreground">{sizeText(f.size)}</figcaption>
    </figure>
  );
}
export function FileList({ files }: { files: TaskFile[] }) {
  if (!files.length) return null;
  return <div className="flex flex-wrap gap-2" aria-label="Файлы">{files.map((f) => <FileThumb key={f.id} f={f} />)}</div>;
}

/** выбор фото/скриншота: «Снять фото» (камера телефона) и «Файл» (галерея, скриншот, PDF); выбранные — списком с удалением */
export function FilePick({ files, onChange, label = "Фото или скриншот" }: { files: File[]; onChange: (f: File[]) => void; label?: string }) {
  const cam = useRef<HTMLInputElement>(null), pick = useRef<HTMLInputElement>(null), phone = useIsPhone();
  const add = (list: FileList | null) => {
    const a = Array.from(list || []); if (!a.length) return;
    const next = [...files, ...a].slice(0, MAX_FILES);
    if (files.length + a.length > MAX_FILES) toast.error(`Не больше ${MAX_FILES} файлов`);
    onChange(next);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label className="text-[12.5px] text-muted-foreground">{label}</Label>
      <div className="flex flex-wrap gap-2">
        {phone && <Button type="button" variant="secondary" className="h-10 rounded-full" onClick={() => cam.current?.click()}><Camera />Снять фото</Button>}
        <Button type="button" variant="secondary" className="h-10 rounded-full" onClick={() => pick.current?.click()}><Paperclip />{phone ? "Из галереи" : "Выбрать файл"}</Button>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <input ref={pick} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      {files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((f, i) => (
            <li key={i + f.name} className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-[12.5px]">
              {isImage(f.type) ? <ImageIcon className="size-4 shrink-0 text-muted-foreground" /> : <FileText className="size-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate">{f.name}</span><span className="num shrink-0 text-muted-foreground">{sizeText(f.size)}</span>
              <button type="button" aria-label={`Убрать ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))} className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"><X className="size-3.5" /></button>
            </li>))}
        </ul>
      )}
      <p className="text-[11.5px] text-muted-foreground">Фото сжимаются перед отправкой; до 5 МБ каждый, PDF тоже можно.</p>
    </div>
  );
}

const Info = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex min-w-0 gap-2"><span className="w-[104px] shrink-0 text-muted-foreground">{k}</span><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span></div>
);

/** раскрытое задание: описание, кто и когда, файлы, комментарии, действия по роли */
export function Details({ t, comments, files, w, act }: { t: Task; comments: TaskComment[]; files: TaskFile[]; w: Who; act: Actions }) {
  const admin = w.me.isAdmin, mine = !!t.mine || (!!t.assignee_email && lc(t.assignee_email) === lc(w.me.email));
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false);
  // finish — сдача с фото; return — вернуть; reason — закрыть проблему без устранения; accept — принять проблему из «В работе» с комментарием
  const [mode, setMode] = useState<null | "finish" | "return" | "reason" | "accept">(null), [note, setNote] = useState(""), [pics, setPics] = useState<File[]>([]);
  const problem = t.source === "seller", today = todayTash(), od = isOverdue(t, today);
  // блок «Устранение»: у новой проблемы без срока открыт всегда; в работе — по кнопке, при просрочке открыт сразу
  const takeable = admin && problem && (t.status === "new" || t.status === "work"), fresh = takeable && !t.due;
  const [takeOpen, setTakeOpen] = useState(fresh || od);
  // статус или срок сменились (вернули в новые / в работу) — блок открывается заново
  useEffect(() => { setTakeOpen(fresh || od); }, [t.status, t.due]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (f: () => Promise<void>, ok?: string) => { if (busy) return; setBusy(true); try { await f(); if (ok) toast.success(ok); } catch (e) { fail(e); } setBusy(false); };
  const send = (e: React.FormEvent) => { e.preventDefault(); const b = text.trim(); if (!b) return; run(async () => { await act.comment(t.id, b); setText(""); }); };
  const finish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) { toast.error("Напишите, что сделано"); return; }
    if (!pics.length) { toast.error("Приложите хотя бы одно фото или скриншот"); return; }
    run(async () => { await act.finish(t.id, note.trim(), pics); setMode(null); setNote(""); setPics([]); }, "Отправлено на проверку");
  };
  const ret = (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) { toast.error("Напишите, что доделать"); return; }
    run(async () => { await act.verify(t.id, false, note.trim()); setMode(null); setNote(""); }, t.status === "closed" && backToNew ? "Возвращено в новые" : "Возвращено в работу");
  };
  // кто может отвечать: задание точки — люди этой точки, задание человеку — все с правом «Задания»
  const people = t.scope === "point" && t.point ? pointPeople(w.users, t.point) : taskPeople(w.users);
  const an = assigneeName(w, t), byComment = new Map<string, TaskFile[]>();
  files.forEach((f) => { const k = f.comment_id || ""; byComment.set(k, [...(byComment.get(k) || []), f]); });
  const loose = files.filter((f) => !f.comment_id || !comments.some((c) => c.id === f.comment_id));
  const reason = (e: React.FormEvent, ok: string) => {
    e.preventDefault();
    if (note.trim().length < REASON_MIN) { toast.error(fresh ? "Возьмите в работу или напишите причину закрытия" : "Напишите, что сделано или почему закрываете"); return; }
    run(async () => { await act.verify(t.id, true, note.trim()); setMode(null); setNote(""); }, ok);
  };
  // принять: сданное — сразу; проблему в работе — с комментарием (режим accept); проблему без срока — через «Закрыть без устранения»
  const canAccept = admin && (t.status === "done" || (problem && !!t.due && isOpen(t)));
  const canReturn = admin && (t.status === "done" || t.status === "closed");
  const backToNew = problem && (!t.due || !t.assignee_email);

  return (
    <div className="mt-2.5 flex flex-col gap-3 border-t border-border/70 pt-2.5 text-[13px]">
      {t.body ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{t.body}</p> : <p className="text-muted-foreground">Без описания</p>}
      {takeable && od && <p role="alert" className="rounded-xl bg-minus-soft px-3 py-2 text-[12.5px] font-semibold text-minus">Срок прошёл — поставьте новый</p>}
      {takeable && mode !== "reason" && (takeOpen
        ? <TakeForm key={t.status + (t.due || "")} t={t} w={w} act={act} busy={busy} run={run} today={today} onDone={() => setTakeOpen(false)}
            onCancel={fresh ? undefined : () => setTakeOpen(false)} onReason={fresh ? () => { setMode("reason"); setNote(""); } : undefined} />
        : <Button type="button" variant="secondary" onClick={() => setTakeOpen(true)} className="h-10 rounded-full max-sm:w-full sm:self-start"><CalendarClock />Перенести срок или сменить ответственного</Button>)}
      {mode === "reason" && (
        <form onSubmit={(e) => reason(e, "Закрыто без устранения")} className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3">
          <b className="text-[13.5px]">Почему закрываете без устранения</b>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAXLEN.comment} aria-label="Причина закрытия" placeholder="Например: не проблема, само прошло" className="min-h-16 text-[14px]" autoFocus />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full sm:flex-none sm:px-5"><XCircle />Закрыть</Button>
            <Button type="button" variant="secondary" onClick={() => setMode(null)} className="h-10 flex-1 rounded-full sm:flex-none">Отмена</Button>
          </div>
        </form>
      )}
      <div className="flex flex-col gap-1 text-[12.5px]">
        {(an || t.source === "owner") && <Info k="Ответственный">{an || "не назначен"}{t.point && t.scope !== "all" ? <span className="text-muted-foreground"> · {t.point}</span> : null}</Info>}
        {t.due && <Info k="Срок">{fmtD(t.due)}{t.due_time ? " до " + t.due_time : ""}</Info>}
        {t.source === "seller" && <Info k="Проблема">{t.ptype ? PTYPE_NAME[t.ptype] : "без типа"}{t.urgent ? <b className="text-minus"> · срочно</b> : " · обычно"}</Info>}
        <Info k="Статус"><Chip tone={ST_TONE[t.status]}>{ST[t.status]}</Chip>{t.status === "closed" && t.verified_at ? <span className="ml-1.5 text-muted-foreground">{fmtT(t.verified_at)}</span> : null}</Info>
        <Info k={problem ? "Сообщил" : "Создано"}>{fmtT(t.created_at)}{" · " + reporterName(w, t)}</Info>
      </div>
      {loose.length > 0 && <FileList files={loose} />}
      <div className="flex flex-col gap-1.5">
        {comments.length ? comments.map((c) => (
          <div key={c.id} className={cn("flex flex-col gap-1.5 rounded-xl px-3 py-2", KIND_BOX[c.kind] || KIND_BOX.comment)}>
            <small className={cn("block text-[11.5px]", KIND_TEXT[c.kind] || KIND_TEXT.comment)}>
              {(c.author_label || (admin ? c.author_email : "") || "") + " · " + fmtT(c.created_at) + (KIND_LABEL[c.kind] ? " · " + KIND_LABEL[c.kind] : "")}</small>
            <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{c.body}</span>
            <FileList files={byComment.get(c.id) || []} />
          </div>
        )) : <p className="text-[12px] text-muted-foreground">Комментариев пока нет</p>}
      </div>

      {/* ответственный: взять в работу и сдать с доказательством */}
      {mine && isOpen(t) && mode !== "finish" && (
        <div className="flex flex-wrap gap-2">
          {t.status === "new" && <Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => act.take(t.id), "Взято в работу")} className="h-10 rounded-full max-sm:flex-1"><Play />Взял в работу</Button>}
          <Button type="button" disabled={busy} onClick={() => { setMode("finish"); setNote(""); }} className="h-10 rounded-full max-sm:flex-1"><Check />Сделано</Button>
        </div>
      )}
      {mine && t.status === "done" && <p className="rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] text-warn">Сдано — ждёт проверки владельца</p>}
      {mode === "finish" && (
        <form onSubmit={finish} className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3">
          <b className="text-[13.5px]">Что сделано</b>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAXLEN.comment} aria-label="Что сделано" placeholder="Коротко: что сделали" className="min-h-16 text-[14px]" autoFocus />
          <FilePick files={pics} onChange={setPics} label="Доказательство — фото или скриншот (обязательно)" />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full sm:flex-none sm:px-5"><Send />{busy ? "Отправляем…" : "Отправить на проверку"}</Button>
            <Button type="button" variant="secondary" onClick={() => setMode(null)} className="h-10 flex-1 rounded-full sm:flex-none">Отмена</Button>
          </div>
        </form>
      )}

      {/* владелец/админ: принять или вернуть */}
      {(canAccept || canReturn) && mode !== "return" && mode !== "accept" && (
        <div className="flex flex-wrap gap-2">
          {canAccept && <Button type="button" disabled={busy} onClick={() => (t.status === "done" ? run(() => act.verify(t.id, true), "Принято") : (setMode("accept"), setNote("")))} className="h-10 rounded-full bg-plus text-[#04202b] hover:bg-plus/90 max-sm:flex-1"><Check />Принять</Button>}
          {canReturn && <Button type="button" variant="secondary" disabled={busy} onClick={() => { setMode("return"); setNote(""); }} className="h-10 rounded-full max-sm:flex-1"><Undo2 />{t.status === "closed" && backToNew ? "Вернуть в новые" : "Вернуть в работу"}</Button>}
        </div>
      )}
      {admin && t.source === "owner" && isOpen(t) && <p className="text-[12px] text-muted-foreground">Принять можно, когда ответственный нажмёт «Сделано» и приложит фото.</p>}
      {admin && problem && t.status === "work" && mode !== "accept" && <p className="text-[12px] text-muted-foreground">Ответственный сдаст с фото. Устранили сами — «Принять» с комментарием.</p>}
      {mode === "accept" && (
        <form onSubmit={(e) => reason(e, "Принято")} className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3">
          <b className="text-[13.5px]">Что сделано / почему закрываете</b>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAXLEN.comment} aria-label="Что сделано или почему закрываете" className="min-h-16 text-[14px]" autoFocus />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full bg-plus text-[#04202b] hover:bg-plus/90 sm:flex-none sm:px-5"><Check />Принять</Button>
            <Button type="button" variant="secondary" onClick={() => setMode(null)} className="h-10 flex-1 rounded-full sm:flex-none">Отмена</Button>
          </div>
        </form>
      )}
      {mode === "return" && (
        <form onSubmit={ret} className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3">
          <b className="text-[13.5px]">Что доделать</b>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAXLEN.comment} aria-label="Что доделать" className="min-h-16 text-[14px]" autoFocus />
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={busy} className="h-10 flex-1 rounded-full sm:flex-none sm:px-5"><Undo2 />Вернуть</Button>
            <Button type="button" variant="secondary" onClick={() => setMode(null)} className="h-10 flex-1 rounded-full sm:flex-none">Отмена</Button>
          </div>
        </form>
      )}

      <form onSubmit={send} className="flex flex-col gap-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAXLEN.comment} aria-label="Комментарий" placeholder="Комментарий" className="min-h-16 text-[14px]" />
        <Button type="submit" variant="secondary" disabled={busy || !text.trim()} className="h-10 rounded-full max-sm:w-full sm:self-start"><Send />Отправить</Button>
      </form>

      {admin && (
        <div className="flex flex-col gap-2 border-t border-border/70 pt-2.5">
          {t.source === "owner" && isOpen(t) && t.scope !== "all" && (
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label className="text-[12.5px] text-muted-foreground">Сменить ответственного</Label>
              <Select value={lc(t.assignee_email) || undefined} onValueChange={(v) => { const u = people.find((x) => lc(x.email) === v); if (u) run(() => act.setAssignee(t, u.email, userName(u)), "Ответственный изменён"); }}>
                <SelectTrigger aria-label="Ответственный" className="h-10 w-full rounded-lg"><SelectValue placeholder={people.length ? "Выберите человека" : "В точке нет людей с доступом к заданиям"} /></SelectTrigger>
                <SelectContent>{people.map((u) => <SelectItem key={u.email} value={lc(u.email)}>{userName(u)}{u.point && t.scope === "person" ? <span className="ml-1.5 text-muted-foreground">· {u.point}</span> : null}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {!ask ? (
            <Button type="button" variant="ghost" onClick={() => setAsk(true)} className="h-9 rounded-full text-minus hover:text-minus max-sm:w-full sm:self-start"><Trash2 />Удалить</Button>
          ) : (
            <div role="alert" className="flex flex-col gap-2 rounded-xl bg-minus-soft p-3">
              <span className="text-minus">Удалить задание вместе с комментариями и файлами?</span>
              <div className="flex gap-2">
                <Button type="button" variant="destructive" disabled={busy} onClick={() => run(() => act.remove(t.id))} className="h-9 flex-1 rounded-full sm:flex-none">Удалить</Button>
                <Button type="button" variant="secondary" onClick={() => setAsk(false)} className="h-9 flex-1 rounded-full sm:flex-none">Отмена</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** «Устранение» проблемы (владелец/админ): срок — пустой и обязательный, не раньше сегодня по Ташкенту; время — необязательно;
 *  ответственный — люди точки с «Заданиями» и владелец с админами; комментарий — необязательно. Смена ответственного — тоже здесь (с новым сроком). */
function TakeForm({ t, w, act, busy, run, today, onDone, onCancel, onReason }: {
  t: Task; w: Who; act: Actions; busy: boolean; run: (f: () => Promise<void>, ok?: string) => Promise<void>; today: string; onDone: () => void; onCancel?: () => void; onReason?: () => void;
}) {
  const people = problemPeople(w.users, t.point), cur = lc(t.assignee_email);
  const [due, setDue] = useState(""), [time, setTime] = useState(""), [person, setPerson] = useState(cur && people.some((u) => lc(u.email) === cur) ? cur : ""), [note, setNote] = useState("");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!due) { toast.error("Укажите срок устранения"); return; }
    if (due < today) { toast.error("Срок не может быть в прошлом"); return; }
    if (!person) { toast.error("Укажите, кто устраняет"); return; }
    const u = people.find((x) => lc(x.email) === person);
    run(async () => { await act.problemTake(t.id, { due, time, person, personLabel: u ? u.label || u.position || "" : "", body: note.trim() }); onDone(); }, t.status === "new" ? "Взято в работу" : "Сохранено");
  };
  const fieldCls = "h-10 rounded-lg text-[14px]";
  return (
    <form onSubmit={submit} aria-label="Устранение" className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
      <b className="text-[13.5px]">Устранение{t.status === "work" ? " — новый срок или ответственный" : ""}</b>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)] gap-2">
        <div className="flex min-w-0 flex-col gap-1"><Label htmlFor={"due-" + t.id} className="text-[12px] text-muted-foreground">Срок устранения</Label>
          <Input id={"due-" + t.id} type="date" required value={due} min={today} max={addDays(today, 400)} onChange={(e) => setDue(e.target.value)} className={fieldCls} /></div>
        <div className="flex min-w-0 flex-col gap-1"><Label htmlFor={"time-" + t.id} className="text-[12px] text-muted-foreground">Время</Label>
          <Input id={"time-" + t.id} type="time" value={time} onChange={(e) => setTime(e.target.value)} className={fieldCls} /></div>
      </div>
      <Select value={person || undefined} onValueChange={setPerson}>
        <SelectTrigger aria-label="Кто устраняет" className="h-10 w-full rounded-lg"><SelectValue placeholder="Кто устраняет" /></SelectTrigger>
        <SelectContent>{people.map((u) => <SelectItem key={u.email} value={lc(u.email)}>{userName(u)}<span className="ml-1.5 text-muted-foreground">· {u.point || "все точки"}</span></SelectItem>)}</SelectContent>
      </Select>
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAXLEN.comment} aria-label="Комментарий ответственному" placeholder="Комментарий (необязательно)" className="min-h-10 text-[14px]" rows={1} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full sm:flex-none sm:px-5"><Play />{t.status === "new" ? "В работу" : "Сохранить"}</Button>
        {onReason && <Button type="button" variant="secondary" disabled={busy} onClick={onReason} className="h-10 flex-1 rounded-full sm:flex-none"><XCircle />Закрыть без устранения</Button>}
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel} className="h-10 flex-1 rounded-full sm:flex-none">Отмена</Button>}
      </div>
    </form>
  );
}

/** форма: на телефоне — лист снизу, на компьютере — карточка над списком */
export function FormShell({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const phone = useIsPhone();
  if (phone) return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[calc(90dvh/var(--ui-z))] gap-0 overflow-y-auto rounded-t-[28px] p-4 pb-5">
        <SheetTitle className="mb-3 text-[16px] font-semibold">{title}</SheetTitle>
        <SheetDescription className="sr-only">{title}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
  return open ? <Card title={title} action={{ label: "Закрыть", onClick: onClose }}>{children}</Card> : null;
}

const Field = ({ label, count, children, className }: { label: string; count?: string; children: ReactNode; className?: string }) => (
  <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
    <div className="flex items-baseline justify-between gap-2"><Label className="text-[12.5px] text-muted-foreground">{label}</Label>{count && <span className="num text-[11px] text-muted-foreground">{count}</span>}</div>
    {children}
  </div>
);
const Buttons = ({ busy, ok, onClose }: { busy: boolean; ok: string; onClose: () => void }) => (
  <div className="flex gap-2 sm:col-span-2">
    <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full sm:flex-none sm:px-6">{busy ? "Отправляем…" : ok}</Button>
    <Button type="button" variant="secondary" onClick={onClose} className="h-10 flex-1 rounded-full sm:flex-none sm:px-6">Отмена</Button>
  </div>
);

/** проблема с точки (ограниченная роль): тип, срочность, что случилось, фото; под типом — памятка «Что делать» владельца */
export function ProblemForm({ types, onSave, onClose }: { types: ProblemType[]; onSave: (v: NewProblem) => Promise<{ filesFailed?: string }>; onClose: () => void }) {
  const [type, setType] = useState<PType | "">(""), [urgent, setUrgent] = useState(false), [title, setTitle] = useState(""), [body, setBody] = useState("");
  const [pics, setPics] = useState<File[]>([]), [busy, setBusy] = useState(false);
  const hint = types.find((x) => x.key === type)?.hint.trim() || "";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!type) { toast.error("Выберите, что случилось: касса, терминал…"); return; }
    if (!title.trim()) { toast.error("Напишите коротко, что случилось"); return; }
    setBusy(true);
    try {
      const r = await onSave({ title: title.trim(), body: body.trim(), type, urgent, files: pics });
      if (r.filesFailed) toast.warning("Проблема отправлена, но фото не прикрепились: " + r.filesFailed); else toast.success(urgent ? "Отправлено владельцу как срочное" : "Отправлено");
      onClose();
    } catch (x) { fail(x); }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Что случилось" className="sm:col-span-2">
        {/* шесть типов: на телефоне (лист вне контейнера страницы) — сетка 3×2 без прокрутки, на широком — одна строка-пилюля */}
        <div role="radiogroup" aria-label="Тип проблемы" className="grid grid-cols-3 gap-1 rounded-3xl border border-border bg-muted/60 p-1 sm:inline-flex sm:w-fit sm:max-w-full sm:flex-wrap sm:rounded-full">
          {(types.length ? types : PTYPES.map((p) => ({ ...p, hint: "" }))).map((p) => (
            <button key={p.key} type="button" role="radio" aria-checked={type === p.key} onClick={() => setType(p.key as PType)}
              className={cn("h-10 min-w-0 truncate rounded-full px-2 text-[13.5px] font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40 sm:h-8 sm:px-3.5",
                type === p.key && "bg-popover text-foreground shadow-sm ring-1 ring-border dark:bg-white/12 dark:ring-primary/30")}>{p.name}</button>
          ))}
        </div>
      </Field>
      {hint && (
        <div role="note" className="flex flex-col gap-1 rounded-xl bg-primary/10 px-3.5 py-2.5 text-[13px] sm:col-span-2">
          <b className="text-primary">Что делать</b>
          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{hint}</span>
        </div>
      )}
      <label className="flex items-center gap-2.5 text-[13.5px] sm:col-span-2"><Switch checked={urgent} onCheckedChange={setUrgent} aria-label="Срочно" />Срочно — владелец узнает сразу</label>
      <Field label="Коротко" count={`${title.length}/${MAXLEN.title}`}><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={MAXLEN.title} required placeholder="Например: терминал не печатает чек" className="h-10" /></Field>
      <Field label="Подробнее (необязательно)" count={`${body.length}/${MAXLEN.body}`}><Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAXLEN.body} className="min-h-10 text-[14px]" /></Field>
      <div className="sm:col-span-2"><FilePick files={pics} onChange={setPics} label="Фото (необязательно)" /></div>
      <Buttons busy={busy} ok="Отправить" onClose={onClose} />
    </form>
  );
}
