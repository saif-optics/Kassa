// Опрос чата одним вызовом chat_poll (без Realtime): открытая беседа — раз в 10 с, список бесед — раз в 20 с, только при видимой вкладке и связи;
// сразу при возвращении на вкладку и после своих действий; без наложения запросов, при ошибках пауза растёт (до 2 мин).
// Отказ 42501 — опрос останавливается («Доступ отключён»). В демо сеть не нужна: опроса по таймеру нет, обновляет refresh() после действий.
import { useCallback, useEffect, useRef, useState } from "react";
import { isDemo } from "@/lib/source";
import type { Access } from "@/lib/access";
import { chatApi, type ChatApi } from "./api";
import { isDenied, isGone, mergeMsgs, noChatDb, type Msg, type Thread } from "./logic";
import { setChatUnread } from "./unread";

const PAGE = 50, OPEN_MS = 10_000, LIST_MS = 20_000, MAX_BACK = 120_000;

export function useChatData(a: Access, tid: string | null) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pins, setPins] = useState<Msg[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [detached, setDetached] = useState(false);
  const [fresh, setFresh] = useState(0); // сообщений пришло, пока лента «отцеплена» от конца
  const [denied, setDenied] = useState(false), [gone, setGone] = useState(false), [noDb, setNoDb] = useState(false), [bad, setBad] = useState(false);
  const [gen, setGen] = useState(0);
  const api = useRef<ChatApi | null>(null), thr = useRef<Thread[] | null>(null);
  thr.current = threads;
  const S = useRef({ tid: tid as string | null, after: null as number | null, rev: null as number | null, detached: false, epoch: 0, fails: 0, stop: false, loaded: new Set<number>(), oldest: null as number | null });
  const tick = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    const s = S.current;
    s.epoch++;
    s.tid = tid; s.after = null; s.rev = tid ? thr.current?.find((x) => x.id === tid)?.rev ?? null : null; // стартовая правка — из списка бесед, чтобы не терять изменения между страницей и первым опросом
    s.detached = false; s.stop = false; s.fails = 0; s.oldest = null; s.loaded = new Set();
    setMsgs([]); setPins([]); setHasOlder(false); setDetached(false); setFresh(0); setDenied(false); setGone(false); setBad(false);
    let dead = false, timer = 0;
    const fail = (e: unknown) => {
      if (isGone(e)) { setGone(true); s.tid = null; return; } // недоступна только эта беседа: список продолжает обновляться
      if (isDenied(e)) { setDenied(true); s.stop = true; setChatUnread(0); return; }
      if (noChatDb(e)) { setNoDb(true); s.stop = true; return; }
      s.fails++; setBad(s.fails >= 2);
    };
    let more = 0;
    const poll = async () => {
      const api0 = api.current; if (!api0 || dead) return;
      const r = await api0.poll({ thread: s.tid, after: s.after, rev: s.rev });
      if (dead) return;
      s.fails = 0; setBad(false);
      setThreads(r.threads); setChatUnread(r.unread);
      if (r.gone) { setGone(true); s.tid = null; return; }
      if (!s.tid) return;
      if (r.rev != null) s.rev = r.rev;
      setPins(r.pins);
      const top = r.messages.reduce((m, x) => Math.max(m, x.id), s.after ?? 0);
      if (r.messages.length) {
        if (s.detached) setFresh((n) => n + r.messages.length);
        else setMsgs((l) => mergeMsgs(l, r.messages));
        r.messages.forEach((m) => s.loaded.add(m.id));
      }
      if (top) s.after = top;
      if (r.messages.length >= 100 && !s.detached && more++ < 5) await poll();
      if (r.changed.length) setMsgs((l) => { const ids = new Set(l.map((m) => m.id)), up = r.changed.filter((m) => ids.has(m.id)); return up.length ? mergeMsgs(l, up) : l; });
    };
    // опрос не накладывается: если идёт, просим повторить сразу после него (своё сообщение после отправки появится без ожидания 10 с)
    let busy: Promise<void> | null = null, again = false;
    const run = (): Promise<void> => {
      if (busy) { again = true; return busy; }
      const p = (async () => {
        do { again = false; more = 0; try { await poll(); } catch (e) { fail(e); } } while (again && !dead && !s.stop);
      })().finally(() => { busy = null; });
      busy = p; return p;
    };
    tick.current = run;
    const loop = () => {
      clearTimeout(timer);
      if (dead || s.stop || isDemo) return;
      const wait = Math.min((s.tid ? OPEN_MS : LIST_MS) * 2 ** Math.min(s.fails, 4), MAX_BACK);
      timer = window.setTimeout(async () => {
        if (document.visibilityState === "visible" && navigator.onLine !== false) await run();
        loop();
      }, wait);
    };
    const vis = () => { if (document.visibilityState === "visible" && !s.stop) void run().then(loop); };
    const online = () => { if (!s.stop) { s.fails = 0; void run().then(loop); } };
    (async () => {
      try {
        api.current = await chatApi(a); if (dead) return;
        if (s.tid) {
          setLoading(true);
          const page = await api.current.messages({ thread: s.tid, limit: PAGE }); if (dead) return;
          page.forEach((m) => s.loaded.add(m.id));
          s.after = page.reduce((m, x) => Math.max(m, x.id), 0) || null; s.oldest = page.length ? page[0].id : null;
          setMsgs(page); setHasOlder(page.length >= PAGE); setLoading(false);
        }
        await run();
      } catch (e) { if (!dead) { setLoading(false); fail(e); } }
      loop();
    })();
    document.addEventListener("visibilitychange", vis); window.addEventListener("online", online);
    return () => { dead = true; clearTimeout(timer); document.removeEventListener("visibilitychange", vis); window.removeEventListener("online", online); };
  }, [a, tid, gen]);

  /** обновить сейчас (после отправки, правки, удаления) */
  const refresh = useCallback(() => tick.current(), []);
  /** подгрузить страницу старых сообщений; возвращает, сколько пришло */
  const loadOlder = useCallback(async (): Promise<number> => {
    const s = S.current; if (!api.current || !s.tid || s.oldest == null) return 0;
    const t = s.tid, ep = s.epoch;
    const page = await api.current.messages({ thread: t, before: s.oldest, limit: PAGE });
    if (s.tid !== t || s.epoch !== ep) return 0; // беседу сменили, пока шёл запрос
    if (!page.length) { setHasOlder(false); return 0; }
    page.forEach((m) => s.loaded.add(m.id)); s.oldest = Math.min(s.oldest, page[0].id);
    setMsgs((l) => mergeMsgs(l, page)); setHasOlder(page.length >= PAGE); return page.length;
  }, []);
  /** показать сообщение, которого нет в памяти (клик по цитате): страница вокруг него, лента «отцеплена» от конца */
  const jumpTo = useCallback(async (id: number): Promise<boolean> => {
    const s = S.current; if (!api.current || !s.tid) return false;
    if (s.loaded.has(id)) return true;
    const t = s.tid, ep = s.epoch;
    const page = await api.current.messages({ thread: t, around: id, limit: PAGE });
    if (s.tid !== t || s.epoch !== ep) return false;
    if (!page.some((m) => m.id === id)) return false;
    s.loaded = new Set(page.map((m) => m.id)); s.detached = true; s.oldest = page[0].id;
    setMsgs(page); setDetached(true); setHasOlder(true); setFresh(0); return true;
  }, []);
  const backToLatest = useCallback(() => setGen((g) => g + 1), []);
  /** отметить прочитанным до id (локально число в списке сразу обнуляется) */
  const markRead = useCallback((last: number) => {
    const s = S.current, t = s.tid; if (!api.current || !t || s.detached) return;
    const l = thr.current;
    if (l) { const n = l.map((x) => (x.id === t ? { ...x, unread: 0 } : x)); thr.current = n; setThreads(n); setChatUnread(n.reduce((c, x) => c + x.unread, 0)); }
    api.current.read(t, last).catch((e) => { if (isDenied(e)) setDenied(true); });
  }, []);
  const patch = useCallback((id: number, f: (m: Msg) => Msg) => setMsgs((l) => l.map((m) => (m.id === id ? f(m) : m))), []);
  return { threads, msgs, pins, hasOlder, loading, detached, fresh, denied, gone, noDb, bad, refresh, loadOlder, jumpTo, backToLatest, markRead, patch, api };
}
