// Счётчик непрочитанных чата для вкладки и заголовка страницы. Пока открыт сам чат, числа приносит его опрос (setChatUnread);
// на других вкладках — chat_unread раз в 30 секунд, только при видимой вкладке и связи. Нет чата в базе или доступ закрыт — опрос прекращается.
// Упоминания меня («@Имя», «@Все») — отдельное число: значок «@» на пункте меню и «(3) @» в заголовке.
import { useEffect, useSyncExternalStore } from "react";
import { isDemo } from "@/lib/source";
import type { Access } from "@/lib/access";
import { apiSync, chatApi } from "./api";
import { isDenied, noChatDb } from "./logic";

let total = 0, ment = 0;
const subs = new Set<() => void>();
const clean = (n: number) => Math.max(0, Math.floor(n) || 0);
/** n — непрочитанных всего, m — из них упоминаний меня (не передано — прежнее, но не больше n) */
export const setChatUnread = (n: number, m?: number) => {
  n = clean(n); const mm = Math.min(n, m === undefined ? ment : clean(m));
  if (n !== total || mm !== ment) { total = n; ment = mm; subs.forEach((f) => f()); }
};
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const useTotal = () => useSyncExternalStore(sub, () => total);
const useMent = () => useSyncExternalStore(sub, () => ment);

const BASE = typeof document !== "undefined" ? document.title : "";
const EVERY = 30_000;

/** упоминаний меня среди непрочитанных (0, если чат не нужен) */
export function useChatMentions(enabled: boolean): number { const m = useMent(); return enabled ? m : 0; }

/** число непрочитанных (0, если чат не нужен). enabled — есть право «Чат»; open — чат сейчас открыт (его опрос ведёт счётчик сам) */
export function useChatBadge(a: Access, enabled: boolean, open: boolean): number {
  const n = useTotal(), m = useMent();
  useEffect(() => {
    if (!enabled || open) return;
    let stop = false, timer = 0, busy = false, fails = 0;
    const tick = async () => {
      clearTimeout(timer);
      if (stop) return;
      if (!busy && document.visibilityState === "visible" && navigator.onLine !== false) {
        busy = true;
        try { const api = apiSync(a) || (await chatApi(a)); const u = await api.unread(); setChatUnread(u.total, u.mentions); fails = 0; }
        catch (e) { if (isDenied(e) || noChatDb(e)) { setChatUnread(0, 0); stop = true; } else fails++; }
        busy = false;
      }
      if (!stop && !isDemo) timer = window.setTimeout(tick, Math.min(EVERY * 2 ** Math.min(fails, 4), 8 * 60_000));
    };
    const vis = () => { if (document.visibilityState === "visible") void tick(); };
    void tick(); document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", vis); };
  }, [a, enabled, open]);
  const shown = enabled ? n : 0, at = enabled && m > 0;
  useEffect(() => { document.title = shown > 0 ? `(${shown > 99 ? "99+" : shown})${at ? " @" : ""} ${BASE}` : BASE; return () => { document.title = BASE; }; }, [shown, at]);
  return shown;
}
