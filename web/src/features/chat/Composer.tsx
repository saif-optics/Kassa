// Поле ввода: автовысота, Enter — отправить (на телефоне Enter — перенос), Shift+Enter — перенос, фото, плашки «Ответ» и «Правка», черновик по беседе.
// Упоминания «@Подпись»: «@» в начале или после пробела — список участников беседы над полем (поиск по подписи, ↑↓, Enter/Tab, Esc);
// ключи уходят при отправке разбором текста (findMentions): стёрли «@Подпись» из поля — ключ не уходит. Нет списка (members=null) — «@» не показывается.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { AtSign, Image as ImageIcon, Loader2, Pencil, Reply, Send, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/features/users/common";
import { initials } from "@/features/users/logic";
import { collapse, pop, useReducedMotion } from "@/lib/motion";
import { uiZ, useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { ALL_KEY, COUNT_FROM, MAXLEN, PHOTO_ACCEPT, errMsg, filterMembers, findMentions, mentionAt, preview, readDraft, saveDraft, shrinkPhoto, type Member, type Msg } from "./logic";
import { useVisualViewport } from "./useViewport";

export interface SendIn { text: string; photo: File | null; clientId: string; reply: Msg | null; mentions: string[] }
export interface ComposerProps {
  tkey: string; reply: Msg | null; edit: Msg | null; canPhoto: boolean; photoHint?: string; focusTick: number;
  /** участники для «@»; null — упоминаний нет (нет базы, личная беседа ещё не создана, только чтение) */
  members?: Member[] | null;
  onCancelReply(): void; onCancelEdit(): void;
  /** true / "queued" — поле очищается; false — ошибка, поле остаётся */
  onSend(x: SendIn): Promise<boolean | "queued">; onEdit(m: Msg, text: string): Promise<boolean>;
}

export function Composer({ tkey, reply, edit, canPhoto, photoHint, focusTick, members, onCancelReply, onCancelEdit, onSend, onEdit }: ComposerProps) {
  const phone = useIsPhone(), reduce = !!useReducedMotion(), ta = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null), cid = useRef(crypto.randomUUID());
  const root = useRef<HTMLDivElement>(null), lid = useId();
  const [text, setText] = useState(() => readDraft(tkey)), [photo, setPhoto] = useState<File | null>(null), [prev, setPrev] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [shrinking, setShrinking] = useState(false);
  const mode = edit ? "edit" : "new";
  // содержимое панелей держим, пока они сворачиваются
  const bar = edit || reply, held = useRef({ bar, isEdit: !!edit, prev, shrinking });
  if (bar || prev || shrinking) held.current = { bar: bar || held.current.bar, isEdit: bar ? !!edit : held.current.isEdit, prev: prev ?? held.current.prev, shrinking };
  const H = held.current;
  // другая беседа — свой черновик
  const lastKey = useRef(tkey), skipSave = useRef(false), wasEdit = useRef<number | null>(null);
  useEffect(() => { if (lastKey.current !== tkey) { lastKey.current = tkey; skipSave.current = true; setText(readDraft(tkey)); setPhoto(null); cid.current = crypto.randomUUID(); setClosedAt(null); picked.current = new Map(); } }, [tkey]);
  // черновик сохраняем только при обычном наборе: не во время правки, не при смене беседы и не в момент выхода из правки (иначе текст правки затрёт черновик)
  useEffect(() => {
    if (skipSave.current) { skipSave.current = false; return; }
    if (!edit && wasEdit.current == null) saveDraft(tkey, text);
  }, [text, tkey, edit]);
  // правка: текст сообщения в поле; закончили — вернуть черновик
  useEffect(() => {
    if (edit && wasEdit.current !== edit.id) { wasEdit.current = edit.id; setText(edit.body); setPhoto(null); }
    if (!edit && wasEdit.current != null) { wasEdit.current = null; setText(readDraft(tkey)); }
  }, [edit, tkey]);
  useEffect(() => { if (focusTick) ta.current?.focus(); }, [focusTick]);
  useEffect(() => { if (!photo) { setPrev(null); return; } const u = URL.createObjectURL(photo); setPrev(u); return () => URL.revokeObjectURL(u); }, [photo]);

  // ---------- упоминания ----------
  const can = mode === "new" && !!members?.length;
  const [caret, setCaret] = useState(0), [focused, setFocused] = useState(false), [closedAt, setClosedAt] = useState<number | null>(null), [act, setAct] = useState(0);
  const picked = useRef(new Map<string, Member>()); // выбранные в списке: подсказка, если список к отправке ещё не пришёл
  const mq = can && focused ? mentionAt(text, caret) : null;
  const found = useMemo(() => (mq && members ? filterMembers(members, mq.q) : []), [mq?.q, members]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = !!mq && mq.start !== closedAt && !(found.length === 0 && /\s/.test(mq.q)); // пробел без совпадений — закрыть
  useEffect(() => { setAct(0); }, [mq?.q, mq?.start]);
  useEffect(() => { if (open) document.getElementById(`${lid}-o${act}`)?.scrollIntoView({ block: "nearest" }); }, [act, open, lid]);
  // высота списка: не выше свободного места над полем в видимой области (клавиатура телефона), минимум 3 строки
  const vv = useVisualViewport(open), row = phone ? 44 : 40, [maxH, setMaxH] = useState(row * 5.5);
  useLayoutEffect(() => {
    if (!open) return;
    const el = root.current, box = el?.parentElement; if (!el || !box) return;
    const z = uiZ(), avail = (el.getBoundingClientRect().top - box.getBoundingClientRect().top) / z - 64;
    setMaxH(Math.round(Math.max(row * 3 + 8, Math.min(avail, row * 6.5 + 8))));
  }, [open, vv.h, vv.top, row]);
  const syncCaret = () => { const e = ta.current; if (e) setCaret(e.selectionStart ?? e.value.length); };
  // каретка после вставки — сразу после отрисовки нового текста (до следующей нажатой клавиши)
  const caretTo = useRef<number | null>(null);
  useLayoutEffect(() => { const pos = caretTo.current, e = ta.current; if (pos == null || !e) return; caretTo.current = null; if (document.activeElement !== e) e.focus({ preventScroll: true }); e.setSelectionRange(pos, pos); setCaret(pos); }, [text]);
  const putCaret = (pos: number) => { caretTo.current = pos; };
  const choose = (m: Member) => {
    if (!mq) return;
    const before = text.slice(0, mq.start), after = text.slice(caret), ins = "@" + m.label + " ";
    const next = (before + ins + after.replace(/^ +/, "")).slice(0, MAXLEN + 200);
    picked.current.set(m.label.toLowerCase(), m);
    setText(next); setClosedAt(mq.start); putCaret(before.length + ins.length);
  };
  const atBtn = () => {
    const e = ta.current, pos = e && document.activeElement === e ? e.selectionStart ?? text.length : text.length;
    const pre = text.slice(0, pos), add = pre && !/\s$/.test(pre) ? " @" : "@";
    setText(pre + add + text.slice(pos)); setClosedAt(null); putCaret(pos + add.length);
  };

  const pick = async (f: File | undefined | null) => {
    if (!f) return;
    if (!canPhoto) { toast.message(photoHint || "Сначала отправьте текстовое сообщение"); return; }
    setShrinking(true);
    try { setPhoto(await shrinkPhoto(f)); cid.current = crypto.randomUUID(); ta.current?.focus(); } catch (e) { toast.error(errMsg(e)); }
    setShrinking(false);
  };
  const empty = !text.trim() && !photo, over = text.length > MAXLEN;
  const submit = async () => {
    if (busy || shrinking || over || (mode === "new" && empty) || (mode === "edit" && !text.trim() && !edit?.photo_path)) return;
    setBusy(true);
    try {
      if (edit) { if (await onEdit(edit, text)) { onCancelEdit(); } }
      else {
        const pool = [...(members || []), ...[...picked.current.values()].filter((p) => !members?.some((m) => m.key === p.key))];
        const r = await onSend({ text, photo, clientId: cid.current, reply, mentions: findMentions(text.trim(), pool) });
        if (r) { setText(""); saveDraft(tkey, ""); setPhoto(null); cid.current = crypto.randomUUID(); picked.current = new Map(); setClosedAt(null); if (reply) onCancelReply(); }
      }
    } finally { setBusy(false); ta.current?.focus({ preventScroll: true }); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    const ime = e.nativeEvent.isComposing || e.keyCode === 229;
    if (open && !ime) {
      const n = found.length;
      if (e.key === "ArrowDown" && n) { e.preventDefault(); setAct((i) => (i + 1) % n); return; }
      if (e.key === "ArrowUp" && n) { e.preventDefault(); setAct((i) => (i - 1 + n) % n); return; }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") { if (n) { e.preventDefault(); choose(found[Math.min(act, n - 1)]); return; } }
      if (e.key === "Escape") { e.preventDefault(); setClosedAt(mq!.start); return; }
    }
    if (e.key === "Escape" && (edit || reply)) { e.preventDefault(); if (edit) onCancelEdit(); else onCancelReply(); return; }
    if (e.key === "Enter" && !e.shiftKey && !phone && !ime) { e.preventDefault(); void submit(); }
  };
  const onPaste = (e: React.ClipboardEvent) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); void pick(f); } };

  return (
    <div ref={root} className="relative border-t border-border bg-card/60 p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:pb-2.5">
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="mention" {...pop(reduce)} style={{ maxHeight: maxH, transformOrigin: "50% 100%" }}
            className="absolute inset-x-2.5 bottom-full z-20 mb-1.5 flex flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10">
            <div className="flex shrink-0 items-center gap-1.5 px-3 pt-2 pb-1 text-[11.5px] font-semibold text-muted-foreground"><AtSign className="size-3.5" />Упомянуть участника</div>
            {found.length ? (
              <ul id={lid} role="listbox" aria-label="Участники беседы" data-scroll-ok="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
                {found.map((m, i) => (
                  <li key={m.key} id={`${lid}-o${i}`} role="option" aria-selected={i === act} onPointerDown={(e) => e.preventDefault()} onPointerMove={() => i !== act && setAct(i)} onClick={() => choose(m)}
                    className={cn("flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl px-2 text-[14px] select-none", phone ? "min-h-11" : "min-h-10", i === act && "bg-accent")}>
                    {m.key === ALL_KEY ? <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"><Users className="size-4" /></span>
                      : <Avatar text={initials(m.label)} color="var(--chart-2)" size={28} />}
                    <span className="min-w-0 flex-1 truncate">{m.key === ALL_KEY ? <><b className="font-semibold">Все</b><span className="text-muted-foreground"> — позвать всех в беседе</span></> : m.label}</span>
                  </li>))}
              </ul>
            ) : <p role="status" className="px-3 pt-1 pb-3 text-[13px] text-muted-foreground">Никого не нашли</p>}
          </motion.div>)}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {bar && H.bar && (
          <motion.div key="bar" {...collapse(reduce)} className="overflow-hidden">
            <div className="mb-2 flex items-center gap-2 rounded-xl border-l-[3px] border-primary bg-muted/70 py-1.5 pr-1.5 pl-2.5 text-[12.5px]">
              {H.isEdit ? <Pencil className="size-4 shrink-0 text-primary" /> : <Reply className="size-4 shrink-0 text-primary" />}
              <span className="min-w-0 flex-1"><b className="block truncate text-[12px] text-primary">{H.isEdit ? "Правка сообщения" : H.bar.author_label}</b>
                <span className="block truncate text-muted-foreground">{preview(H.bar.body, !!H.bar.photo_path, 100)}</span></span>
              <button type="button" aria-label={H.isEdit ? "Отменить правку" : "Отменить ответ"} onClick={H.isEdit ? onCancelEdit : onCancelReply} className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/50"><X className="size-4" /></button>
            </div>
          </motion.div>)}
        {(prev || shrinking) && (
          <motion.div key="photo" {...collapse(reduce)} className="overflow-hidden">
            <div className="mb-2 flex items-center gap-2">
              <span className="relative block size-16 overflow-hidden rounded-xl bg-muted">{H.prev ? <img src={H.prev} alt="Фото к сообщению" className="size-full object-cover" /> : null}
                {shrinking && <span className="absolute inset-0 grid place-items-center bg-background/60"><Loader2 className="size-5 animate-spin" /></span>}</span>
              {photo && <button type="button" onClick={() => setPhoto(null)} className="inline-flex h-8 items-center gap-1 rounded-full bg-muted px-3 text-[12.5px] font-semibold"><X className="size-3.5" />Убрать фото</button>}
            </div>
          </motion.div>)}
      </AnimatePresence>
      <div className="flex items-end gap-2">
        {mode === "new" && <>
          <input ref={file} type="file" accept={PHOTO_ACCEPT} hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          <Button type="button" variant="secondary" size="icon-lg" className="size-11 shrink-0 rounded-full" aria-label="Прикрепить фото" title={canPhoto ? "Фото" : photoHint || "Фото"} onClick={() => (canPhoto ? file.current?.click() : toast.message(photoHint || "Сначала отправьте текстовое сообщение"))}><ImageIcon /></Button>
        </>}
        {can && <Button type="button" variant="secondary" size="icon-lg" className="size-11 shrink-0 rounded-full" aria-label="Упомянуть участника" title="Упомянуть участника (@)" aria-expanded={open} aria-controls={open && found.length ? lid : undefined}
          onPointerDown={(e) => { if (document.activeElement === ta.current) e.preventDefault(); }} onClick={atBtn}><AtSign /></Button>}
        <textarea ref={ta} value={text} rows={1} maxLength={MAXLEN + 200} aria-label={edit ? "Правка сообщения" : "Сообщение"}
          placeholder={can ? (phone ? "Текст или @имя" : "Сообщение · @ — позвать участника") : "Сообщение"}
          aria-autocomplete={can ? "list" : undefined} aria-expanded={can ? open : undefined} aria-controls={open && found.length ? lid : undefined}
          aria-activedescendant={open && found.length ? `${lid}-o${Math.min(act, found.length - 1)}` : undefined}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); const m = mentionAt(e.target.value, e.target.selectionStart ?? 0); if (!m || m.start !== closedAt) setClosedAt(null); }}
          onSelect={syncCaret} onKeyDown={onKey} onPaste={onPaste} onFocus={() => { setFocused(true); syncCaret(); }} onBlur={() => setFocused(false)}
          className={cn("field-sizing-content max-h-40 min-h-11 w-full min-w-0 flex-1 resize-none rounded-3xl border border-input bg-background/70 px-4 py-[10px] text-[16px] leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 sm:text-[14.5px]", over && "border-minus")} />
        <Button type="button" size="icon-lg" className="size-11 shrink-0 rounded-full" aria-label={edit ? "Сохранить правку" : "Отправить"} disabled={busy || shrinking || over || (mode === "new" && empty) || (mode === "edit" && !text.trim())} onClick={() => void submit()}>
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </div>
      {text.length >= COUNT_FROM && <div className={cn("num mt-1 px-2 text-right text-[11.5px]", over ? "text-minus" : "text-muted-foreground")}>{text.length}/{MAXLEN}</div>}
    </div>
  );
}
