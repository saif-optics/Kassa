// Одно сообщение ленты: пузырь (свои справа, чужие слева с подписью), цитата, фото, метки, меню действий («…»).
// «@Подпись» из снимка mentions сообщения — выделена; упомянули меня (или «@Все») — пузырь подсвечен и значок «@».
import { memo, type ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { motion } from "motion/react";
import { DUR, EASE } from "@/lib/motion";
import { AlertCircle, AtSign, Check, Clock, Copy, ListPlus, MoreHorizontal, Pencil, Pin, PinOff, Reply, RotateCw, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { canEditOwn, fullTime, hm, preview, splitMentions, type Msg } from "./logic";
import { Thumb } from "./Photo";

export interface MsgCtx {
  admin: boolean; owner: boolean; canWrite: boolean; showAuthor: boolean; q: string; flash: number | null;
  onReply(m: Msg): void; onEdit(m: Msg): void; onDelete(m: Msg): void; onPin(m: Msg, on: boolean): void; onTask(m: Msg): void;
  onCopy(m: Msg): void; onQuote(id: number): void; onPhoto(path: string): void; onRetry(m: Msg): void; onCancel(m: Msg): void;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function mark(text: string, q: string): ReactNode {
  const t = q.trim(); if (!t) return text;
  const parts = text.split(new RegExp(`(${esc(t)})`, "ig"));
  return parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-warn-soft px-0.5 text-inherit">{p}</mark> : p));
}

/** текст с выделенными «@Подписями» и найденным при поиске */
function Body({ m, q }: { m: Msg; q: string }) {
  const parts = splitMentions(m.body, m.mentions);
  return <>{parts.map((p, i) => typeof p === "string" ? <span key={i}>{mark(p, q)}</span>
    : <span key={i} className={cn("font-semibold", m.mine ? "underline decoration-primary-foreground/50 underline-offset-2" : "text-primary")}>{mark(p.at, q)}</span>)}</>;
}

const ITEM = "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13.5px] outline-none select-none data-[highlighted]:bg-accent data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

function Menu({ m, c }: { m: Msg; c: MsgCtx }) {
  const edit = c.canWrite && canEditOwn(m), del = m.mine || c.admin, task = c.admin && !!m.body.trim();
  const any = c.canWrite || !!m.body.trim() || c.admin || edit || del;
  if (!any) return null;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" aria-label="Действия с сообщением" className="grid size-8 place-items-center rounded-full text-current opacity-70 outline-none hover:bg-black/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/50 max-sm:size-9 sm:opacity-0 sm:group-hover/m:opacity-70 sm:data-[state=open]:opacity-100 dark:hover:bg-white/10">
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={m.mine ? "end" : "start"} sideOffset={4} collisionPadding={8} className="z-[80] min-w-48 rounded-xl bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
          {c.canWrite && <DropdownMenu.Item className={ITEM} onSelect={() => c.onReply(m)}><Reply />Ответить</DropdownMenu.Item>}
          {!!m.body.trim() && <DropdownMenu.Item className={ITEM} onSelect={() => c.onCopy(m)}><Copy />Копировать текст</DropdownMenu.Item>}
          {c.admin && <DropdownMenu.Item className={ITEM} onSelect={() => c.onPin(m, !m.pinned)}>{m.pinned ? <><PinOff />Открепить</> : <><Pin />Закрепить</>}</DropdownMenu.Item>}
          {task && <DropdownMenu.Item className={ITEM} onSelect={() => c.onTask(m)}><ListPlus />Сделать заданием</DropdownMenu.Item>}
          {edit && <DropdownMenu.Item className={ITEM} onSelect={() => c.onEdit(m)}><Pencil />Править</DropdownMenu.Item>}
          {del && <DropdownMenu.Item className={cn(ITEM, "text-minus [&_svg]:text-minus")} onSelect={() => c.onDelete(m)}><Trash2 />Удалить</DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MessageView({ m, first, last, c, enter }: { m: Msg; first: boolean; last: boolean; c: MsgCtx; enter?: boolean }) {
  const mine = m.mine, del = !!m.deleted_at, hit = c.flash === m.id, me = !!m.mentions_me && !mine && !del;
  return (
    <motion.div data-mid={m.id} initial={enter ? { opacity: 0, y: 10 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: enter ? DUR.fast : 0, ease: EASE.out }} className={cn("group/m flex w-full min-w-0", mine ? "justify-end" : "justify-start", first ? "mt-2.5" : "mt-0.5")}>
      <div className={cn("relative min-w-0 max-w-[88%] sm:max-w-[72%]")}>
        {!mine && first && c.showAuthor && <div className="mb-0.5 truncate px-1 text-[12px] font-semibold text-muted-foreground">{m.author_label}</div>}
        <div className={cn("min-w-0 rounded-2xl px-3 py-2 text-[14.5px] leading-snug transition-shadow duration-(--dur-base)",
          mine ? "bg-primary text-primary-foreground" : me ? "bg-primary/12 text-foreground ring-1 ring-primary/35" : "bg-muted text-foreground", mine ? (last ? "rounded-br-md" : "") : (last ? "rounded-bl-md" : ""),
          hit && "ring-2 ring-warn", m.failed && "ring-1 ring-minus", m.pending && !m.failed && "opacity-70")}>
          {m.reply && !del && (
            <button type="button" onClick={() => m.reply && !m.reply.deleted && c.onQuote(m.reply.id)} aria-label="Перейти к исходному сообщению"
              className={cn("mb-1.5 block w-full min-w-0 rounded-lg border-l-[3px] px-2 py-1 text-left text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-primary/50", mine ? "border-primary-foreground/70 bg-black/12" : "border-primary bg-background/60")}>
              <b className="block truncate text-[12px]">{m.reply.author_label}</b>
              <span className={cn("line-clamp-2 break-words", m.reply.deleted && "italic opacity-80")}>{m.reply.deleted ? "Сообщение удалено" : preview(m.reply.body, m.reply.has_photo, 120)}</span>
            </button>)}
          {del ? (
            <div className="italic opacity-75">Сообщение удалено{c.owner && m.deleted_body ? <span className="mt-1 block text-[12px] not-italic opacity-90" title="Видно только владельцу">Было: {preview(m.deleted_body, false, 160)}</span> : null}</div>
          ) : (
            <>
              {m.photo_path && <div className={cn(m.body && "mb-1.5")}><Thumb path={m.photo_path} onOpen={c.onPhoto} /></div>}
              {m.body && <div className="break-words whitespace-pre-wrap [overflow-wrap:anywhere]">{m.mentions?.length ? <Body m={m} q={c.q} /> : mark(m.body, c.q)}</div>}
            </>
          )}
          <div className={cn("mt-0.5 flex items-center justify-end gap-1.5 text-[11px] leading-none", mine ? "text-primary-foreground/75" : "text-muted-foreground")}>
            {me && <AtSign className="size-3 text-primary" aria-label="вас упомянули" />}
            {m.pinned && <Pin className="size-3" aria-label="закреплено" />}
            {m.edited_at && !del && <span>изм.</span>}
            <time dateTime={m.created_at} title={fullTime(m.created_at)} className="num">{hm(m.created_at)}</time>
            {m.pending && !m.failed && <Clock className="size-3" aria-label="отправляется" />}
            {m.failed && <AlertCircle className="size-3 text-minus" aria-label="не отправлено" />}
            {mine && !m.pending && !del && <Check className="size-3" aria-hidden="true" />}
            {!del && !m.pending && <span className="-mr-1.5 -my-2"><Menu m={m} c={c} /></span>}
          </div>
          {m.failed && (
            <div className="mt-1.5 flex items-center gap-2 text-[12.5px]">
              <span className="font-semibold">Не отправлено</span>
              <button type="button" onClick={() => c.onRetry(m)} className="inline-flex h-7 items-center gap-1 rounded-full bg-background/90 px-2.5 font-semibold text-foreground"><RotateCw className="size-3.5" />Повторить</button>
              <button type="button" onClick={() => c.onCancel(m)} aria-label="Отменить отправку" className="grid size-7 place-items-center rounded-full bg-background/90 text-foreground"><X className="size-3.5" /></button>
            </div>)}
        </div>
      </div>
    </motion.div>
  );
}
export const MessageRow = memo(MessageView, (a, b) => a.m === b.m && a.first === b.first && a.last === b.last && a.c === b.c && a.enter === b.enter);
