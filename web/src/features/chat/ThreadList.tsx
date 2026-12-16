// Список бесед: название, последнее сообщение, время, счётчик непрочитанных. Общая, точки и личные.
// Непрочитанные упоминания меня — значок «@N» справа (отдельная кнопка: открыть беседу на первом упоминании).
import { Archive, AtSign, Globe, Lock, Store } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar } from "@/features/users/common";
import { cn } from "@/lib/utils";
import { initials } from "@/features/users/logic";
import { lastText, listTime, tkey, type Thread } from "./logic";

export function ThreadIcon({ t, color, size = 44 }: { t: Thread; color: string; size?: number }) {
  if (t.kind === "dm") return <Avatar text={initials(t.title)} color="var(--chart-2)" size={size} dim={t.archived} />;
  const I = t.kind === "all" ? Globe : Store, c = t.kind === "all" ? "var(--primary)" : color;
  return (
    <span aria-hidden="true" className="grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size, background: `color-mix(in srgb, ${c} 16%, transparent)`, color: c, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 26%, transparent)`, opacity: t.archived ? 0.6 : 1 }}>
      <I className="size-[20px]" strokeWidth={1.9} />
    </span>
  );
}

export function ThreadList({ threads, active, onPick, onMention, color, loading }: { threads: Thread[] | null; active: string | null; onPick(t: Thread): void; onMention?(t: Thread): void; color(p: string | null): string; loading: boolean }) {
  if (!threads) return <div className="grid gap-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[68px] rounded-2xl" />)}{loading && <span className="sr-only">Загрузка</span>}</div>;
  if (!threads.length) return <p className="p-6 text-center text-[13.5px] text-muted-foreground">Бесед пока нет</p>;
  const list = [...threads].sort((a, b) => +!!a.archived - +!!b.archived);
  return (
    <ul className="flex flex-col gap-1.5 p-2.5" aria-label="Беседы">
      {list.map((t) => {
        const k = tkey(t), on = k === active, last = t.last, men = (onMention && t.mentions_unread) || 0;
        return (
          <li key={k} className="relative">
            <button type="button" onClick={() => onPick(t)} aria-current={on ? "true" : undefined}
              className={cn("flex w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50", on ? "bg-primary/12" : "hover:bg-accent", t.archived && "opacity-70", men > 0 && "pr-14")}>
              <ThreadIcon t={t} color={color(t.point)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <b className="flex min-w-0 items-center gap-1.5 truncate text-[14.5px] font-semibold">
                    {t.kind === "dm" && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="личная беседа" />}
                    <span className="truncate">{t.title}</span>
                    {t.archived && <Archive className="size-3.5 shrink-0 text-muted-foreground" aria-label="архив" />}
                  </b>
                  <small className="num shrink-0 text-[11.5px] text-muted-foreground">{listTime(last?.created_at)}</small>
                </span>
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className={cn("truncate text-[13px]", t.unread ? "text-foreground" : "text-muted-foreground")}>{lastText(t)}</span>
                  {t.unread > 0 && <span aria-label={`Непрочитанных: ${t.unread}`} className="num grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11.5px] leading-none font-bold text-primary-foreground">{t.unread > 99 ? "99+" : t.unread}</span>}
                </span>
              </span>
            </button>
            {men > 0 && (
              <button type="button" onClick={() => onMention!(t)} aria-label={`Упоминаний вас: ${men}. Открыть первое`} title="К упоминанию"
                className="absolute right-1 bottom-0 grid h-11 min-w-11 place-items-center rounded-full px-1 outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                <span className="num flex h-5 min-w-5 items-center justify-center gap-px rounded-full bg-primary px-1.5 text-[11.5px] leading-none font-bold text-primary-foreground ring-2 ring-background"><AtSign className="size-3" strokeWidth={2.6} />{men > 99 ? "99+" : men}</span>
              </button>)}
          </li>);
      })}
    </ul>
  );
}
