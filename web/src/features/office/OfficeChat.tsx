// «Офис»: чат владельца с Fable — лента, поле ввода, фото, подпись по расписанию, ссылки «Срочно» и «Открыть сессию».
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, Image as ImageIcon, Loader2, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MAXLEN, MAX_PHOTOS } from "./logic";
import type { ChatMsg } from "./types";
import type { UseOffice } from "./useOffice";
import { hm } from "./view";

const DRAFT = "kassa-web.office.draft";
const readDraft = () => { try { return localStorage.getItem(DRAFT) || ""; } catch { return ""; } };
const saveDraft = (v: string) => { try { if (v) localStorage.setItem(DRAFT, v); else localStorage.removeItem(DRAFT); } catch { /* память переполнена или закрыта */ } };

function Thumb({ path, o }: { path: string; o: UseOffice }) {
  const [u, setU] = useState<string | null>(() => o.cachedUrl(path));
  useEffect(() => { let on = true; if (!u) void o.signedUrl(path).then((x) => { if (on) setU(x); }); return () => { on = false; }; }, [path, u, o]);
  return u
    ? <a href={u} target="_blank" rel="noopener" className="block"><img src={u} alt="Фото из чата" loading="lazy" className="size-20 rounded-lg object-cover" /></a>
    : <span className="grid size-20 place-items-center rounded-lg bg-muted text-[11px] text-muted-foreground">фото…</span>;
}

const STATUS: Record<string, string> = { queued: "отправлено", ack: "Fable прочёл", answered: "ответ получен" };
function Bubble({ m, o }: { m: ChatMsg; o: UseOffice }) {
  const mine = m.from === "owner";
  return (
    <li className={cn("flex max-w-full flex-col gap-1", mine ? "items-end" : "items-start")}>
      <div className={cn("min-w-0 max-w-[88%] rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap", mine ? "bg-primary text-primary-foreground" : "bg-muted")}>
        {m.text}
        {m.assets.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{m.assets.map((a) => <Thumb key={a.path} path={a.path} o={o} />)}</div>}
      </div>
      <span className="num px-1 text-[11px] text-muted-foreground">{mine ? "Вы" : "Fable"} · {hm(m.at)}{mine ? ` · ${m.pending ? "отправляется…" : m.status ? STATUS[m.status] : ""}` : ""}</span>
    </li>
  );
}

export function OfficeChat({ o, inject, onInjected }: { o: UseOffice; inject?: { text: string; n: number } | null; onInjected?: () => void }) {
  const [text, setText] = useState(readDraft), [files, setFiles] = useState<File[]>([]), [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null), pick = useRef<HTMLInputElement>(null), ta = useRef<HTMLTextAreaElement>(null);
  const links = o.data.state.links;
  useEffect(() => { saveDraft(text); }, [text]);
  // подстановка из очереди («Ответить», «Отменить»): текст в начало, фокус в поле
  useEffect(() => {
    if (!inject) return;
    setText((t) => (t.trim() && !t.startsWith(inject.text) ? `${inject.text}\n${t}` : t.startsWith(inject.text) ? t : inject.text));
    onInjected?.();
    requestAnimationFrame(() => { const el = ta.current; if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inject?.n]);
  const n = o.data.chat.length, last = o.data.chat[n - 1]?.id;
  useLayoutEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [n, last]);
  const send = async () => {
    if (busy || (!text.trim() && !files.length)) return;
    setBusy(true);
    try { await o.sendChat(text, files); setText(""); setFiles([]); saveDraft(""); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Сообщение не отправлено"); }
    finally { setBusy(false); }
  };
  const over = text.length > MAXLEN;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <ul ref={list} aria-label="Сообщения" aria-live="polite" className="flex min-h-40 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain pr-1">
        {n ? o.data.chat.map((m) => <Bubble key={m.id} m={m} o={o} />) : <li className="m-auto text-center text-sm text-muted-foreground">Напишите первую задачу</li>}
      </ul>
      {files.length > 0 && <ul className="flex flex-wrap gap-1.5">{files.map((f, i) => <li key={i} className="flex max-w-full items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[12px]"><span className="max-w-32 truncate" title={f.name}>{f.name || "фото"}</span>
        <button type="button" aria-label="Убрать фото" className="grid size-6 place-items-center rounded-full hover:bg-background max-sm:size-8" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="size-3.5" /></button></li>)}</ul>}
      <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label="Сообщение Fable" placeholder="Напишите Fable… (Ctrl+Enter — отправить)"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
        className="w-full min-w-0 resize-y rounded-2xl border border-border bg-background/70 px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:text-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => {
          const add = Array.from(e.target.files || []); e.target.value = "";
          if (files.length + add.length > MAX_PHOTOS) toast.error(`Не больше ${MAX_PHOTOS} фото в одном сообщении`);
          setFiles([...files, ...add].slice(0, MAX_PHOTOS));
        }} />
        <Button type="button" variant="outline" onClick={() => pick.current?.click()} disabled={busy || files.length >= MAX_PHOTOS}><ImageIcon /> Фото</Button>
        <span className={cn("num ml-auto text-[12px]", over ? "text-destructive" : "text-muted-foreground")}>{text.length} / {MAXLEN}</span>
        <Button type="button" onClick={() => void send()} disabled={busy || over || (!text.trim() && !files.length)}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Отправить</Button>
      </div>
      <p className="text-[12px] leading-snug text-muted-foreground">Fable отвечает при ближайшей проверке очереди (раз в час) или сразу, если работает. Срочно — кнопка ниже. Отменить задачу: «/отмена номер».</p>
      {(links?.bridge || links?.session) && <div className="flex flex-wrap gap-2">
        {links.bridge && <a href={links.bridge} target="_blank" rel="noopener" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-amber-500/90 px-3 text-sm font-semibold text-black hover:bg-amber-500 max-sm:min-h-10"><ExternalLink className="size-4" /> Срочно к Fable</a>}
        {links.session && <a href={links.session} target="_blank" rel="noopener" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted max-sm:min-h-10"><ExternalLink className="size-4" /> Открыть сессию</a>}
      </div>}
    </div>
  );
}
