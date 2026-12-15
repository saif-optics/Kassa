// Поле ввода: автовысота, Enter — отправить (на телефоне Enter — перенос), Shift+Enter — перенос, фото, плашки «Ответ» и «Правка», черновик по беседе.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { Image as ImageIcon, Loader2, Pencil, Reply, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { collapse, useReducedMotion } from "@/lib/motion";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { COUNT_FROM, MAXLEN, PHOTO_ACCEPT, errMsg, preview, readDraft, saveDraft, shrinkPhoto, type Msg } from "./logic";

export interface SendIn { text: string; photo: File | null; clientId: string; reply: Msg | null }
export interface ComposerProps {
  tkey: string; reply: Msg | null; edit: Msg | null; canPhoto: boolean; photoHint?: string; focusTick: number;
  onCancelReply(): void; onCancelEdit(): void;
  /** true / "queued" — поле очищается; false — ошибка, поле остаётся */
  onSend(x: SendIn): Promise<boolean | "queued">; onEdit(m: Msg, text: string): Promise<boolean>;
}

export function Composer({ tkey, reply, edit, canPhoto, photoHint, focusTick, onCancelReply, onCancelEdit, onSend, onEdit }: ComposerProps) {
  const phone = useIsPhone(), reduce = !!useReducedMotion(), ta = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null), cid = useRef(crypto.randomUUID());
  const [text, setText] = useState(() => readDraft(tkey)), [photo, setPhoto] = useState<File | null>(null), [prev, setPrev] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [shrinking, setShrinking] = useState(false);
  const mode = edit ? "edit" : "new";
  // содержимое панелей держим, пока они сворачиваются
  const bar = edit || reply, held = useRef({ bar, isEdit: !!edit, prev, shrinking });
  if (bar || prev || shrinking) held.current = { bar: bar || held.current.bar, isEdit: bar ? !!edit : held.current.isEdit, prev: prev ?? held.current.prev, shrinking };
  const H = held.current;
  // другая беседа — свой черновик
  const lastKey = useRef(tkey), skipSave = useRef(false), wasEdit = useRef<number | null>(null);
  useEffect(() => { if (lastKey.current !== tkey) { lastKey.current = tkey; skipSave.current = true; setText(readDraft(tkey)); setPhoto(null); cid.current = crypto.randomUUID(); } }, [tkey]);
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
      else { const r = await onSend({ text, photo, clientId: cid.current, reply }); if (r) { setText(""); saveDraft(tkey, ""); setPhoto(null); cid.current = crypto.randomUUID(); if (reply) onCancelReply(); } }
    } finally { setBusy(false); ta.current?.focus({ preventScroll: true }); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && (edit || reply)) { e.preventDefault(); if (edit) onCancelEdit(); else onCancelReply(); return; }
    if (e.key === "Enter" && !e.shiftKey && !phone && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
  };
  const onPaste = (e: React.ClipboardEvent) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); void pick(f); } };

  return (
    <div className="border-t border-border bg-card/60 p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:pb-2.5">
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
        <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onPaste={onPaste} rows={1} maxLength={MAXLEN + 200} aria-label={edit ? "Правка сообщения" : "Сообщение"} placeholder="Сообщение"
          className={cn("field-sizing-content max-h-40 min-h-11 w-full min-w-0 flex-1 resize-none rounded-3xl border border-input bg-background/70 px-4 py-[10px] text-[16px] leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 sm:text-[14.5px]", over && "border-minus")} />
        <Button type="button" size="icon-lg" className="size-11 shrink-0 rounded-full" aria-label={edit ? "Сохранить правку" : "Отправить"} disabled={busy || shrinking || over || (mode === "new" && empty) || (mode === "edit" && !text.trim())} onClick={() => void submit()}>
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </div>
      {text.length >= COUNT_FROM && <div className={cn("num mt-1 px-2 text-right text-[11.5px]", over ? "text-minus" : "text-muted-foreground")}>{text.length}/{MAXLEN}</div>}
    </div>
  );
}
