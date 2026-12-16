// Раздел «Чат»: слева беседы (общая, точки, личные), справа лента и поле ввода. Телефон — список, беседа открывается во весь экран (#chat?t=<id>).
// Видят и пишут только те, у кого есть право «Чат»; сервер отдаёт каждому только его беседы (RPC chat_*), владелец и админ видят все.
// Обновление — опрос раз в 10 с (useChat.ts), без Realtime. Все вызовы базы — в api.ts, расчёты и тексты — в logic.ts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowLeft, ChevronRight, Lock, MessageCircle, MessageSquarePlus, Pin, Search, ShieldOff, Trash2, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHead } from "@/components/PageHead";
import { useAccess } from "@/lib/access";
import { go, hashOf, useHashParams } from "@/lib/go";
import { DUR, EASE, collapse, pop, useReducedMotion } from "@/lib/motion";
import type { Data } from "@/lib/types";
import { useIsPhone, useNarrowMain } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { pointColor } from "@/features/sales/logic";
import { chatApi, removePhotos, uploadPhoto } from "./api";
import { Composer, type SendIn } from "./Composer";
import { MessageRow, type MsgCtx } from "./Message";
import { Lightbox } from "./Photo";
import { CleanupSheet, ConfirmSheet, NewDmSheet } from "./Sheets";
import { ThreadIcon, ThreadList } from "./ThreadList";
import { TASK_STASH, buildFeed, errMsg, preview, seedFromMsg, tkey, type Msg, type Person, type Thread } from "./logic";
import { useChatData, useChatMembers } from "./useChat";
import { useVisualViewport } from "./useViewport";

interface Out { key: string; tk: string; msg: Msg; photo: File | null; reply: Msg | null; peer: string | null; thread: string | null; mentions: string[] }
const NEAR = 90; // насколько близко к низу считается «внизу», px
const virtual = (k: string | null) => !k || k === "new" || k.startsWith("dm:");

function Empty({ icon: I, title, text }: { icon: typeof MessageCircle; title: string; text?: string }) {
  return <div className="grid h-full min-h-48 place-items-center p-6 text-center"><div className="flex max-w-xs flex-col items-center gap-2"><span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground"><I className="size-6" /></span><b className="text-[15px]">{title}</b>{text && <p className="text-[13.5px] text-muted-foreground">{text}</p>}</div></div>;
}

const subOf = (t: Thread, admin: boolean) => t.kind === "all" ? "Все сотрудники сети" : t.kind === "point" ? `Беседа точки «${t.point || ""}»` : admin ? "Личная беседа" : "Личная беседа с владельцем";

export function ChatPage({ d }: { d: Data }) {
  const a = useAccess(), phone = useIsPhone(), narrow = useNarrowMain(), single = phone || narrow, reduce = !!useReducedMotion();
  const hp = useHashParams(), selKey = hp.get("t"), nav = useRef({ push: false });
  const color = useCallback((p: string | null) => (p ? pointColor(p, d.points) : "var(--chart-5)"), [d.points]);

  // ---------- выбор беседы: из адреса; на компьютере без выбора — первая в списке ----------
  const [dflt, setDflt] = useState<string | null>(null), [pendingDm, setPendingDm] = useState<Thread | null>(null);
  const curKey = selKey ?? (single ? null : dflt);
  const data = useChatData(a, virtual(curKey) ? null : curKey);
  const list = useMemo(() => {
    if (!data.threads) return null;
    const l = [...data.threads];
    if (pendingDm && !l.some((t) => t.kind === "dm" && t.peer_email && t.peer_email === pendingDm.peer_email)) l.unshift(pendingDm);
    return l;
  }, [data.threads, pendingDm]);
  useEffect(() => { if (!selKey && !single && !dflt && list?.length) setDflt(tkey(list[0])); }, [selKey, single, dflt, list]);
  const active = useMemo(() => (list && curKey ? list.find((t) => tkey(t) === curKey) || null : null), [list, curKey]);
  const tk = active ? tkey(active) : curKey || "";
  const tid = active?.id ?? null;
  const admin = a.isAdmin, owner = a.isOwner;

  const pick = (t: Thread) => { nav.current.push = true; location.hash = hashOf("chat", { t: tkey(t) }); };
  const back = () => { if (nav.current.push) history.back(); else location.hash = "chat"; };
  const swapKey = (id: string) => { history.replaceState(null, "", `${location.pathname}${location.search}#${hashOf("chat", { t: id })}`); window.dispatchEvent(new HashChangeEvent("hashchange")); };

  // ---------- состояние беседы ----------
  const [reply, setReply] = useState<Msg | null>(null), [edit, setEdit] = useState<Msg | null>(null), [focusTick, setFocusTick] = useState(0);
  const [q, setQ] = useState(""), [searching, setSearching] = useState(false), [light, setLight] = useState<string | null>(null);
  const [flash, setFlash] = useState<number | null>(null), [target, setTarget] = useState<number | null>(null), [pinI, setPinI] = useState(0);
  const [out, setOut] = useState<Out[]>([]);
  const [del, setDel] = useState<Msg | null>(null), [delBusy, setDelBusy] = useState(false), [dmSheet, setDmSheet] = useState(false), [clean, setClean] = useState(false);
  useEffect(() => { setReply(null); setEdit(null); setQ(""); setSearching(false); setPinI(0); setNewFrom(null); setUnseen(0); }, [tk]); // eslint-disable-line react-hooks/exhaustive-deps

  // неотправленные сообщения (без фото) переживают уход со страницы: хранятся в localStorage по беседе, при открытии возвращаются с кнопкой «Повторить»
  const OK = (k: string) => "kassa-web.chat.outbox." + k, saved = useRef(new Set<string>());
  useEffect(() => {
    const by = new Map<string, Out[]>(); out.forEach((o) => { if (!o.photo) by.set(o.tk, [...(by.get(o.tk) || []), o]); });
    try {
      by.forEach((l, k) => { localStorage.setItem(OK(k), JSON.stringify(l.map((o) => ({ key: o.key, thread: o.thread, peer: o.peer, reply: o.reply, msg: o.msg, mentions: o.mentions })))); saved.current.add(k); });
      [...saved.current].forEach((k) => { if (!by.has(k)) { localStorage.removeItem(OK(k)); saved.current.delete(k); } });
    } catch { /* нет хранилища */ }
  }, [out]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tk) return;
    try {
      const raw = localStorage.getItem(OK(tk)); if (!raw) return;
      const arr = JSON.parse(raw) as Partial<Out>[];
      const back = arr.filter((x): x is Out => !!x && typeof x.key === "string" && !!x.msg && typeof x.msg.body === "string").map((x) => ({ key: x.key, tk, thread: x.thread ?? null, peer: x.peer ?? null, reply: x.reply ?? null, photo: null, mentions: Array.isArray(x.mentions) ? x.mentions.filter((k): k is string => typeof k === "string").slice(0, 20) : [], msg: { ...x.msg, pending: true, failed: true } }));
      if (back.length) setOut((l) => [...l, ...back.filter((b) => !l.some((o) => o.key === b.key))]);
    } catch { /* битая запись — игнорируем */ }
  }, [tk]); // eslint-disable-line react-hooks/exhaustive-deps

  const canWrite = !!active && !active.archived && !data.denied && active.can_write !== false; // остальное решает сервер (can_write)
  const members = useChatMembers(a, tid, canWrite && !!tid); // участники для «@» (в новой личной беседе без id — нет)
  useEffect(() => { if (data.denied) toast.error("Доступ отключён", { id: "chat-denied" }); }, [data.denied]);
  useEffect(() => { if (data.gone) { toast.error("Беседа недоступна"); setDflt(null); location.hash = "chat"; } }, [data.gone]);
  const readOnlyWhy = !active ? "" : active.archived ? "Беседа в архиве" : !canWrite && active.kind === "point" ? `Точка «${active.point}» — только чтение (точка просмотра)` : "";

  // ---------- сообщения на экране ----------
  const mine = useMemo(() => out.filter((o) => o.tk === tk).map((o) => o.msg), [out, tk]);
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return t ? data.msgs.filter((m) => !m.deleted_at && m.body.toLowerCase().includes(t)) : data.msgs; }, [data.msgs, q]);
  const [newFrom, setNewFrom] = useState<number | null>(null), captured = useRef(""), [capT, setCapT] = useState(""); // capT — для какой беседы плашка «Новые» уже посчитана (в этой отрисовке)
  const feed = useMemo(() => buildFeed(q.trim() ? shown : [...shown, ...mine], q.trim() ? null : newFrom), [shown, mine, newFrom, q]);
  const last = data.msgs.at(-1)?.id ?? 0;
  // анимация появления — только у сообщений, пришедших после открытия беседы (первая страница и старые — без каскада)
  const base = useRef<{ tk: string; max: number } | null>(null), animated = useRef(new Set<string>());
  // «К последним»/переход к цитате подгружают целую страницу: пока лента отделена или грузится — точка отсчёта сбрасывается и пересчитывается по свежей странице (без каскада)
  if (data.detached || data.loading) base.current = null;
  if (!data.detached && !data.loading && data.msgs.length && data.loadedFor === tid && base.current?.tk !== tk) { base.current = { tk, max: data.msgs.at(-1)!.id }; animated.current = new Set(); }
  // ключ pending→настоящий id перемонтирует строку уже с enter=false (client_id в animated) — так задумано, второй анимации нет
  const isFresh = (m: Msg) => {
    if (!base.current || base.current.tk !== tk) return false;
    if (m.id !== -1 && m.id <= base.current.max) return false;
    if (m.client_id) { if (m.id === -1) animated.current.add(m.client_id); else if (animated.current.has(m.client_id)) return false; }
    return !reduce;
  };
  const days = useMemo(() => {
    const g: { key: string; title: string; items: Exclude<(typeof feed)[number], { type: "day" }>[] }[] = [];
    for (const it of feed) { if (it.type === "day") g.push({ key: it.key, title: it.title, items: [] }); else { if (!g.length) g.push({ key: "d0", title: "", items: [] }); g[g.length - 1].items.push(it); } }
    return g;
  }, [feed]);

  // «Новые»: перед первым непрочитанным, считаем один раз при открытии беседы
  useLayoutEffect(() => {
    if (!tid || data.loading || !list || captured.current === tid || data.loadedFor !== tid) return; // msgs ещё от прежней беседы — ждём
    captured.current = tid; setCapT(tid);
    const n = active?.unread || 0;
    if (n > 0 && data.msgs.length) { const others = data.msgs.filter((m) => !m.mine && !m.deleted_at); setNewFrom(others.length >= n ? others[others.length - n].id : others[0]?.id ?? null); }
  }, [tid, data.loading, data.msgs, data.loadedFor, list, active]);
  useEffect(() => { if (!tid) captured.current = ""; }, [tid]);
  useEffect(() => { captured.current = ""; setCapT(""); }, [tk]);

  // ---------- прокрутка ----------
  const sc = useRef<HTMLDivElement>(null), stick = useRef(true), opened = useRef(""), anchor = useRef<{ h: number; top: number } | null>(null), seen = useRef(0);
  const [atBottom, setAtBottom] = useState(true), [unseen, setUnseen] = useState(0), [vis, setVis] = useState(0);
  const toBottom = (smooth = false) => { const el = sc.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduce ? "smooth" : "auto" }); };
  const navLock = useRef(0); // пока лента едет к сообщению (цитата, закреп, упоминание), «внизу» не считается: не прилипнуть к низу и не отметить всё прочитанным
  const onScroll = () => { const el = sc.current; if (!el) return; const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR && performance.now() > navLock.current; stick.current = near; setAtBottom((v) => (v === near ? v : near)); if (near) setUnseen(0); };
  useLayoutEffect(() => {
    const el = sc.current; if (!el || data.loading) return;
    if (anchor.current) { el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.h); anchor.current = null; return; }
    if (opened.current !== tk) {
      // ждём первую страницу этой беседы (не прежней) и плашку «Новые» (её ставит эффект ниже), иначе прокрутка уедет вниз и всё отметится прочитанным
      if (data.loadedFor !== tid || (!!tid && !!active?.unread && capT !== tid)) return;
      opened.current = tk; seen.current = last;
      const nd = el.querySelector<HTMLElement>("[data-newdiv]");
      if (nd) el.scrollTop = Math.max(0, nd.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 56); else toBottom();
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR; setAtBottom(stick.current); return;
    }
    const lastOut = mine.at(-1);
    if (stick.current || (lastOut && lastOut.pending && !lastOut.failed)) { toBottom(); seen.current = last; return; }
    const fresh = data.msgs.filter((m) => m.id > seen.current && !m.mine && !m.deleted_at).length;
    if (fresh) { seen.current = last; setUnseen((n) => n + fresh); }
  }); // после каждой отрисовки: условия внутри
  // страница старых сообщений: держим место, чтобы лента не прыгала
  const olderBusy = useRef(false);
  const older = useCallback(async () => {
    const el = sc.current; if (!el || olderBusy.current) return; olderBusy.current = true;
    anchor.current = { h: el.scrollHeight, top: el.scrollTop };
    try { if (!(await data.loadOlder())) anchor.current = null; } catch (e) { anchor.current = null; toast.error(errMsg(e)); }
    olderBusy.current = false;
  }, [data.loadOlder]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = top.current, root = sc.current; if (!el || !root || !data.hasOlder || data.loading) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) void older(); }, { root, rootMargin: "120px" });
    io.observe(el); return () => io.disconnect();
  }, [data.hasOlder, data.loading, tk, older]);
  // поиск: пока найдено мало, подгружаем историю (до 20 страниц)
  const pages = useRef(0);
  useEffect(() => { pages.current = 0; }, [q, tk]);
  useEffect(() => { if (q.trim() && data.hasOlder && !data.loading && shown.length < 15 && pages.current < 20 && !olderBusy.current) { pages.current++; void older(); } }, [q, data.hasOlder, data.loading, shown.length, older]);

  // прочитано: вкладка видима, лента внизу, есть новое
  useEffect(() => { const f = () => setVis((n) => n + 1); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  const readTo = useRef<Record<string, number>>({});
  useEffect(() => {
    // не по ленте прежней беседы; низ — по stick (atBottom в первом проходе после смены беседы ещё от прежней)
    if (!tid || data.loading || data.detached || data.loadedFor !== tid || opened.current !== tk || !atBottom || !stick.current || document.visibilityState !== "visible" || !last) return;
    if ((readTo.current[tid] || 0) >= last) return;
    readTo.current[tid] = last; data.markRead(last);
  }, [tid, last, atBottom, data.loading, data.detached, data.loadedFor, capT, vis]); // eslint-disable-line react-hooks/exhaustive-deps

  // переход к сообщению (цитата, закреп)
  const goTo = useCallback(async (id: number): Promise<boolean> => {
    setQ(""); setSearching(false);
    if (!sc.current?.querySelector(`[data-mid="${id}"]`)) { try { if (!(await data.jumpTo(id))) { toast.message("Сообщение не найдено"); return false; } } catch (e) { toast.error(errMsg(e)); return false; } }
    stick.current = false; setTarget(id); return true; // лента не «прилипает» к низу, пока едет к сообщению
  }, [data]);
  // «@N» в списке бесед: открыть беседу на первом непрочитанном упоминании; после показа — прочитано до него (следующий тап — к следующему)
  const [jump, setJump] = useState<{ tk: string; id: number } | null>(null);
  const onMention = (t: Thread) => { const k = tkey(t); if (t.first_mention_id) setJump({ tk: k, id: t.first_mention_id }); if (k !== tk || (single && !selKey)) pick(t); };
  useEffect(() => {
    if (!jump || jump.tk !== tk || !tid || data.loading || data.loadedFor !== tid || !data.msgs.length || opened.current !== tk) return;
    const id = jump.id; setJump(null);
    seen.current = Math.max(seen.current, data.msgs.at(-1)?.id ?? 0); setUnseen(0); // страница вокруг упоминания — не «новые»
    void goTo(id).then((ok) => { if (ok) data.markRead(id, true); });
  }, [jump, tk, tid, data.loading, data.loadedFor, data.msgs.length, capT]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (target == null) return; const el = sc.current?.querySelector<HTMLElement>(`[data-mid="${target}"]`); if (!el) return;
    stick.current = false; navLock.current = performance.now() + (reduce ? 120 : 900);
    el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" }); setFlash(target); setTarget(null);
  }, [target, data.msgs, reduce]);
  useEffect(() => { if (flash == null) return; const t = window.setTimeout(() => setFlash(null), 1800); return () => clearTimeout(t); }, [flash]);

  // ---------- отправка ----------
  const sendOne = async (o: { thread: string | null; body: string; photo: File | null; reply: Msg | null; peer: string | null; clientId: string; mentions: string[] }): Promise<boolean> => {
    let path: string | null = null;
    try {
      const api = await chatApi(a);
      let th = o.thread;
      if (o.photo) { if (!th) th = (await api.openDm(o.peer)).id; path = await uploadPhoto(th, o.photo); } // фото в новую личную беседу: сначала создаём её
      const r = await api.send({ thread: th, body: o.body, photo: path, reply: o.reply?.id ?? null, peer: th ? null : o.peer, clientId: o.clientId, mentions: o.mentions });
      if (!o.thread) { setPendingDm(null); await data.refresh(); swapKey(r.thread_id); } else await data.refresh();
      return true;
    } catch (e) { if (path) void removePhotos([path]); toast.error(errMsg(e)); return false; }
  };
  const onSend = async (x: SendIn): Promise<boolean | "queued"> => {
    if (!active) return false;
    const base = { thread: tid, body: x.text.trim(), photo: x.photo, reply: x.reply, peer: active.peer_email || null, clientId: x.clientId, mentions: x.mentions };
    const entry = (failed: boolean): Out => ({ key: x.clientId, tk, thread: tid, peer: base.peer, photo: x.photo, reply: x.reply, mentions: x.mentions, msg: { id: -1, client_id: x.clientId, author_label: "Вы", mine: true, body: base.body, photo_path: null, mentions: (members || []).filter((m) => x.mentions.includes(m.key)), reply: x.reply ? { id: x.reply.id, author_label: x.reply.author_label, body: preview(x.reply.body, !!x.reply.photo_path, 120), has_photo: !!x.reply.photo_path } : null, pinned: false, edited_at: null, deleted_at: null, created_at: new Date().toISOString(), pending: true, failed } });
    if (navigator.onLine === false) { setOut((l) => [...l, entry(true)]); return "queued"; }
    return await sendOne(base);
  };
  const retry = async (m: Msg) => {
    const o = out.find((x) => x.key === m.client_id); if (!o) return;
    setOut((l) => l.map((x) => (x.key === o.key ? { ...x, msg: { ...x.msg, failed: false } } : x)));
    const ok = await sendOne({ thread: o.thread, body: o.msg.body, photo: o.photo, reply: o.reply, peer: o.peer, clientId: o.key, mentions: o.mentions || [] });
    setOut((l) => (ok ? l.filter((x) => x.key !== o.key) : l.map((x) => (x.key === o.key ? { ...x, msg: { ...x.msg, failed: true } } : x))));
  };
  const onEdit = async (m: Msg, text: string) => {
    try { const api = await chatApi(a); await api.edit(m.id, text.trim()); data.patch(m.id, (x) => ({ ...x, body: text.trim(), edited_at: new Date().toISOString() })); void data.refresh(); return true; }
    catch (e) { toast.error(errMsg(e)); return false; }
  };
  const doDelete = async () => {
    if (!del) return; setDelBusy(true);
    try { const api = await chatApi(a); const r = await api.del(del.id); if (r?.photo_path) void removePhotos([r.photo_path]); data.patch(del.id, (x) => ({ ...x, deleted_at: new Date().toISOString(), body: "", photo_path: null, pinned: false })); void data.refresh(); setDel(null); if (edit?.id === del.id) setEdit(null); if (reply?.id === del.id) setReply(null); }
    catch (e) { toast.error(errMsg(e)); }
    setDelBusy(false);
  };
  const doPin = async (m: Msg, on: boolean) => { try { const api = await chatApi(a); await api.pin(m.id, on); data.patch(m.id, (x) => ({ ...x, pinned: on })); void data.refresh(); toast.success(on ? "Закреплено" : "Откреплено"); } catch (e) { toast.error(errMsg(e)); } };
  const doTask = (m: Msg) => {
    if (!active) return;
    try { sessionStorage.setItem(TASK_STASH, JSON.stringify(seedFromMsg(m, active, a.isOwner ? "Владелец" : "Админ"))); } catch { toast.error("Не удалось передать текст в задание"); return; }
    go("tasks", { new: "chat" });
  };
  const copy = async (m: Msg) => { try { await navigator.clipboard.writeText(m.body); toast.success("Скопировано"); } catch { toast.error("Не удалось скопировать"); } };

  const H = useRef({ doDelete, retry, doPin, doTask, copy, goTo }); H.current = { doDelete, retry, doPin, doTask, copy, goTo };
  const ctx = useMemo<MsgCtx>(() => ({
    admin, owner, canWrite, showAuthor: active?.kind !== "dm", q, flash,
    onReply: (m) => { setEdit(null); setReply(m); setFocusTick((n) => n + 1); }, onEdit: (m) => { setReply(null); setEdit(m); setFocusTick((n) => n + 1); },
    onDelete: (m) => setDel(m), onPin: (m, on) => void H.current.doPin(m, on), onTask: (m) => H.current.doTask(m), onCopy: (m) => void H.current.copy(m),
    onQuote: (id) => void H.current.goTo(id), onPhoto: setLight, onRetry: (m) => void H.current.retry(m), onCancel: (m) => setOut((l) => l.filter((x) => x.key !== m.client_id)),
  }), [admin, owner, canWrite, active?.kind, q, flash]);

  // ---------- новая личная беседа ----------
  const startDm = (p: Person) => {
    const ex = (data.threads || []).find((t) => (p.dm_id && t.id === p.dm_id) || (t.kind === "dm" && t.peer_email?.toLowerCase() === p.email.toLowerCase()));
    if (ex) { pick(ex); return; }
    const t: Thread = { id: null, kind: "dm", point: null, peer_email: p.email, title: p.label || "Сотрудник", last: null, unread: 0 };
    setPendingDm(t); pick(t);
  };

  // ---------- вид ----------
  const vv = useVisualViewport(phone && !!active && !!selKey);
  const full = phone && !!active && !!selKey;
  // клавиатура сменила высоту: контейнер плавно подстраивается (CSS), лента остаётся внизу
  useEffect(() => {
    if (!full || !stick.current) return;
    toBottom(); const t = window.setTimeout(() => { if (stick.current) toBottom(); }, DUR.fast * 1000 + 40); return () => clearTimeout(t);
  }, [vv.h, vv.top, full]); // eslint-disable-line react-hooks/exhaustive-deps
  const actions = <>
    {admin && (phone ? <Button size="icon-lg" className="size-10 rounded-full" aria-label="Новая личная беседа" onClick={() => setDmSheet(true)}><MessageSquarePlus /></Button>
      : <Button size="lg" className="h-10 rounded-full px-4" onClick={() => setDmSheet(true)}><MessageSquarePlus />Личная беседа</Button>)}
    {owner && (phone ? <Button variant="secondary" size="icon-lg" className="size-10 rounded-full" aria-label="Очистить старые фото" onClick={() => setClean(true)}><Trash2 /></Button>
      : <Button variant="secondary" size="lg" className="h-10 rounded-full px-4" onClick={() => setClean(true)}><Trash2 />Очистить старые фото</Button>)}
  </>;
  const pins = data.pins.filter((p) => !p.deleted_at), pin = pins.length ? pins[Math.min(pinI, pins.length - 1)] : null;

  const header = active && (
    <div className="flex min-h-14 items-center gap-2 border-b border-border px-2.5 py-1.5">
      {single && <Button variant="ghost" size="icon-lg" className="size-10 shrink-0 rounded-full" aria-label="Назад к беседам" onClick={back}><ArrowLeft /></Button>}
      {searching ? (
        <><Search className="ml-1 size-4 shrink-0 text-muted-foreground" />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по беседе" aria-label="Поиск по беседе" className="h-10 min-w-0 flex-1 border-0 bg-transparent text-[16px] shadow-none focus-visible:ring-0 sm:text-[14px]" />
          <Button variant="ghost" size="icon-lg" className="size-10 shrink-0 rounded-full" aria-label="Закрыть поиск" onClick={() => { setQ(""); setSearching(false); }}><X /></Button></>
      ) : (
        <><ThreadIcon t={active} color={color(active.point)} size={38} />
          <div className="min-w-0 flex-1"><h2 className="flex items-center gap-1.5 truncate text-[15.5px] font-bold">{active.kind === "dm" && <Lock className="size-3.5 shrink-0 text-muted-foreground" />}<span className="truncate">{active.title}</span></h2>
            <p className="truncate text-[12.5px] text-muted-foreground">{subOf(active, admin)}</p></div>
          <Button variant="ghost" size="icon-lg" className="size-10 shrink-0 rounded-full" aria-label="Поиск по беседе" title="Поиск" onClick={() => setSearching(true)}><Search /></Button></>
      )}
    </div>);
  const pinBar = pin && !q.trim() && (
    <button type="button" onClick={() => { void goTo(pin.id); setPinI((i) => (i + 1) % pins.length); }} aria-label="Перейти к закреплённому сообщению"
      className="flex w-full min-w-0 items-center gap-2.5 border-b border-border bg-card/50 px-3.5 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-inset">
      <Pin className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1"><b className="block text-[11.5px] text-primary">Закреплено{pins.length > 1 ? ` · ${Math.min(pinI, pins.length - 1) + 1} из ${pins.length}` : ""}</b>
        <span className="block truncate text-[13px]">{preview(pin.body, !!pin.photo_path, 120)}</span></span>
      {pins.length > 1 && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
    </button>);

  const body = data.denied ? <Empty icon={ShieldOff} title="Доступ отключён" text="Обратитесь к владельцу" /> : !active ? (
    data.noDb ? <Empty icon={MessageCircle} title="Чат появится после обновления базы" />
      : <Empty icon={MessageCircle} title={list ? (single ? "Выберите беседу" : "Бесед пока нет") : "Загрузка…"} />
  ) : (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}{pinBar}
      <div className="relative min-h-0 flex-1">
        <div ref={sc} onScroll={onScroll} role="log" aria-label="Сообщения" className="relative size-full overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-2 sm:px-4">
          {data.loading && !data.msgs.length ? <div className="grid gap-2 py-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className={cn("h-12 w-2/3 rounded-2xl", i % 2 && "ml-auto")} />)}</div> : (
            <>
              <div ref={top} aria-hidden="true" className="h-px" />
              {data.hasOlder && <div className="flex justify-center py-1"><Button variant="secondary" size="sm" className="rounded-full" onClick={() => void older()}>Показать более ранние</Button></div>}
              <AnimatePresence initial={false}>{data.detached && <motion.div key="latest" {...pop(reduce)} className="flex justify-center py-1"><Button variant="secondary" size="sm" className="rounded-full" onClick={data.backToLatest}><ArrowDown />К последним сообщениям{data.fresh ? ` (+${data.fresh})` : ""}</Button></motion.div>}</AnimatePresence>
              {!feed.length && (q.trim() ? <p className="py-10 text-center text-[13.5px] text-muted-foreground">Ничего не найдено{data.hasOlder ? " в загруженных сообщениях" : ""}</p>
                : <Empty icon={MessageCircle} title="Сообщений пока нет" text={canWrite ? "Напишите первым" : undefined} />)}
              {days.map((g) => (
                <section key={g.key} className="relative">
                  {g.title && <div className="sticky top-1 z-[1] my-2 flex justify-center"><span className="rounded-full border border-border bg-popover px-3 py-0.5 text-[12px] font-semibold text-muted-foreground shadow-sm">{g.title}</span></div>}
                  {g.items.map((it) => it.type === "new" ? <div key={it.key} data-newdiv="" className="my-2 flex items-center gap-3 text-[12px] font-semibold text-primary"><i className="h-px flex-1 bg-primary/40" />Новые сообщения<i className="h-px flex-1 bg-primary/40" /></div>
                    : <MessageRow key={it.key} m={it.m} first={it.first} last={it.last} c={ctx} enter={isFresh(it.m)} />)}
                </section>))}
            </>)}
        </div>
        <AnimatePresence initial={false}>{!atBottom && !data.loading && (
          <motion.button key="down" {...pop(reduce)} type="button" onClick={() => { toBottom(true); setUnseen(0); }} aria-label={unseen ? `Новые сообщения: ${unseen}. К последним` : "К последним сообщениям"}
            className="glass absolute right-3 bottom-3 grid h-11 min-w-11 place-items-center rounded-full px-3 text-[13px] font-bold shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            {unseen ? <span className="flex items-center gap-1.5"><ArrowDown className="size-4" />Новые {unseen}</span> : <ArrowDown className="size-5" />}
          </motion.button>)}</AnimatePresence>
      </div>
      <AnimatePresence initial={false}>{data.bad && <motion.div key="bad" {...collapse(reduce)} className="overflow-hidden"><p role="status" className="flex items-center gap-2 border-t border-border bg-warn-soft px-3.5 py-1.5 text-[12.5px] text-warn"><WifiOff className="size-4 shrink-0" />Нет связи. Пробуем снова…</p></motion.div>}</AnimatePresence>
      {canWrite ? (
        <Composer tkey={tk} reply={reply} edit={edit} canPhoto focusTick={focusTick} members={tid ? members : null}
          onCancelReply={() => setReply(null)} onCancelEdit={() => setEdit(null)} onSend={onSend} onEdit={onEdit} />
      ) : <p className="border-t border-border bg-card/60 px-4 py-3 text-center text-[13px] text-muted-foreground">{readOnlyWhy || "Писать в эту беседу нельзя"}</p>}
    </div>);

  const listPane = <ThreadList threads={list} active={tk || null} onPick={pick} onMention={onMention} color={color} loading={!list} />;
  const card = "glass flex min-h-0 min-w-0 flex-col overflow-hidden rounded-3xl";
  return (
    <div className="flex flex-col gap-3.5">
      {!full && <PageHead compact title="Чат" sub={admin ? "общая беседа, точки и личные сообщения" : "общая беседа, ваша точка и личные сообщения"} actions={actions} />}
      {single ? (
        <>
          {active && selKey && !full ? <div className={cn(card, "h-[calc(100dvh/var(--ui-z)-13rem)] min-h-[420px]")}>{body}</div>
            : <div className={card}>{data.denied ? body : listPane}</div>}
          <AnimatePresence initial={false}>{full && <motion.div key="conv" role="region" aria-label="Беседа" className="fixed inset-x-0 z-40 flex flex-col bg-background transition-[top,height] duration-(--dur-fast) ease-out" style={{ top: vv.top, height: vv.h }}
            initial={reduce ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }} transition={{ duration: reduce ? 0 : DUR.base, ease: EASE.out }}>{body}</motion.div>}</AnimatePresence>
        </>
      ) : (
        <div className="grid h-[calc(100dvh/var(--ui-z)-14rem)] min-h-[440px] grid-cols-[minmax(260px,340px)_minmax(0,1fr)] gap-3.5">
          <div className={cn(card, "overflow-y-auto")}>{listPane}</div>
          <div className={card}>{body}</div>
        </div>
      )}
      {light && <Lightbox path={light} onClose={() => setLight(null)} />}
      <ConfirmSheet open={!!del} title="Удалить сообщение?" hint="Для всех участников беседы; вернуть его нельзя" ok="Удалить" busy={delBusy} onOk={() => void doDelete()} onClose={() => setDel(null)} />
      {admin && <NewDmSheet a={a} open={dmSheet} onClose={() => setDmSheet(false)} onPick={startDm} color={color} />}
      {owner && <CleanupSheet a={a} open={clean} onClose={() => setClean(false)} />}
    </div>
  );
}
