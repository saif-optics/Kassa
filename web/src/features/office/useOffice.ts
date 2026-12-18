// «Офис»: один хук данных раздела. Начальная загрузка с лимитами, Realtime-подписка на таблицу office (патч на месте),
// при переподключении канала — полная перезагрузка, запасной дельта-опрос по updated_at раз в 20 с, пока Realtime недоступен.
// Демо (?demo) — строки из demo.ts, без обращений к базе. Ошибки — в поле error, раздел не падает.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel, RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { client, isDemo } from "@/lib/source";
import { shrinkPhoto } from "@/features/chat/logic";
import { demoPhoto, demoRows, demoSend, demoSubscribe } from "./demo";
import { BUCKET, build, errKind, LIM, MAX_PHOTOS, MAXLEN, newId, report, toRow } from "./logic";
import type { ChatAsset, OfficeData, OfficeError, OfficeLive, OfficeRow } from "./types";

const COLS = "id,kind,run_id,from_who,status,data,created_at,updated_at";
const POLL_MS = 20_000, FLUSH_MS = 120, OVERLAP_MS = 60_000, MAX_ROWS = 3000, DELTA_MAX = 500;
let chSeq = 0; // своё имя канала у каждой подписки: StrictMode подписывает дважды, removeChannel не мгновенный

export interface UseOffice {
  /** данные раздела (лимиты: runs 80, steps 300, helpers 100, events 200, chat 100, lessons 50) */
  data: OfficeData;
  /** первая загрузка ещё идёт */
  loading: boolean;
  /** no_table — база не обновлена («Офис появится после обновления базы»); offline — нет связи; denied — нет доступа */
  error: OfficeError;
  /** как приходят обновления: realtime / poll (запасной опрос) / demo / connecting */
  live: OfficeLive;
  demo: boolean;
  /** время последнего изменения строк (мс) — для подписи «обновлено» */
  syncedAt: number;
  reload: () => Promise<void>;
  /** отправить сообщение Fable (до 4000 знаков, до 4 фото); ошибка — Error с текстом по-русски */
  sendChat: (text: string, files?: File[]) => Promise<void>;
  /** подписанная ссылка на фото (кэш 8 минут); null — не получилось */
  signedUrl: (path: string) => Promise<string | null>;
  /** ссылка из кэша без запроса */
  cachedUrl: (path: string) => string | null;
  /** отчёт дня JSON (без ссылок и путей фото) */
  reportJson: () => string;
  /** скопировать отчёт в буфер (вызывать только из клика); false — не вышло, показать reportJson() в <pre> */
  copyReport: () => Promise<boolean>;
}

// ---------- подписанные ссылки: 8 минут кэш (ссылка живёт 10) ----------
const TTL = 8 * 60_000, SIGN = 600;
const urlCache = new Map<string, { url: string; at: number }>();
const inflight = new Map<string, Promise<string | null>>();
const cachedUrl = (p: string) => { const c = urlCache.get(p); return c && Date.now() - c.at < TTL ? c.url : null; };
async function signedUrl(path: string): Promise<string | null> {
  if (!path.startsWith("office/")) return null;
  const hit = cachedUrl(path); if (hit) return hit;
  if (isDemo) { const u = demoPhoto(path); urlCache.set(path, { url: u, at: Date.now() }); return u; }
  const w = inflight.get(path); if (w) return w;
  const job = (async () => {
    try {
      const r = await client().storage.from(BUCKET).createSignedUrl(path, SIGN);
      if (r.error || !r.data?.signedUrl) return null;
      urlCache.set(path, { url: r.data.signedUrl, at: Date.now() }); return r.data.signedUrl;
    } catch { return null; }
  })().finally(() => inflight.delete(path));
  inflight.set(path, job); return job;
}

// ---------- чтение из базы ----------
async function loadAll(): Promise<OfficeRow[]> {
  const c = client(), q = () => c.from("office").select(COLS);
  const ok = <T,>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return (r.data || []) as T; };
  const [runs, events, chat, state, lessons] = await Promise.all([
    q().eq("kind", "run").order("updated_at", { ascending: false }).limit(LIM.runs),
    q().eq("kind", "event").order("created_at", { ascending: false }).limit(LIM.events),
    q().eq("kind", "chat").order("created_at", { ascending: false }).limit(LIM.chat),
    q().eq("kind", "state"),
    q().eq("kind", "lesson").order("created_at", { ascending: false }).limit(LIM.lessons),
  ]);
  const runRows = ok<unknown[]>(runs), ids = runRows.map((r) => (r as { id?: string }).id).filter((x): x is string => typeof x === "string");
  const [steps, helpers] = ids.length
    ? await Promise.all([
      q().eq("kind", "step").in("run_id", ids).order("created_at", { ascending: false }).limit(LIM.steps),
      q().eq("kind", "helper").in("run_id", ids).order("created_at", { ascending: false }).limit(LIM.helpers),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  return [runRows, ok<unknown[]>(events), ok<unknown[]>(chat), ok<unknown[]>(state), ok<unknown[]>(lessons), ok<unknown[]>(steps), ok<unknown[]>(helpers)]
    .flat().map(toRow).filter((r): r is OfficeRow => !!r);
}
/** строки, изменённые после since (с запасом в минуту: транзакция могла записаться позже своего времени) */
/** null — пачка упёрлась в предел (DELTA_MAX строк): изменений больше, чем помещается, нужна полная перезагрузка */
async function loadDelta(since: string): Promise<OfficeRow[] | null> {
  const from = new Date(Date.parse(since) - OVERLAP_MS).toISOString();
  const r = await client().from("office").select(COLS).gt("updated_at", from).order("updated_at", { ascending: true }).limit(DELTA_MAX);
  if (r.error) throw r.error;
  if ((r.data || []).length >= DELTA_MAX) return null;
  return (r.data || []).map(toRow).filter((x): x is OfficeRow => !!x);
}

type Op = { up: OfficeRow } | { del: string };
const maxUpd = (rows: Iterable<OfficeRow>, cur = "") => { let m = cur; for (const r of rows) if (r.updated_at > m) m = r.updated_at; return m; };

export function useOffice(): UseOffice {
  const [rows, setRows] = useState<Map<string, OfficeRow>>(() => new Map(isDemo ? demoRows().map((r) => [r.id, r]) : []));
  const [loading, setLoading] = useState(!isDemo);
  const [error, setError] = useState<OfficeError>(null);
  const [live, setLive] = useState<OfficeLive>(isDemo ? "demo" : "connecting");
  const [syncedAt, setSyncedAt] = useState(() => Date.now());
  const last = useRef(""), liveRef = useRef(live), errRef = useRef<OfficeError>(null), fullRef = useRef<() => Promise<void>>(async () => {});
  liveRef.current = live; errRef.current = error;

  /** применить пачку изменений; без изменений — тот же объект (лишней отрисовки нет) */
  const apply = useCallback((ops: Op[], replace?: OfficeRow[]) => {
    setRows((prev) => {
      const m = replace ? new Map(replace.map((r) => [r.id, r])) : new Map(prev);
      // свои неотправленные сообщения переживают полную перезагрузку
      if (replace) for (const r of prev.values()) if (r.data._pending === true && !m.has(r.id)) m.set(r.id, r);
      let changed = !!replace;
      for (const o of ops) {
        if ("del" in o) { if (m.delete(o.del)) changed = true; continue; }
        const cur = m.get(o.up.id);
        if (cur && cur.updated_at > o.up.updated_at && cur.data._pending !== true) continue; // старая версия пришла позже новой
        m.set(o.up.id, o.up); changed = true;
      }
      if (!changed) return prev;
      if (m.size > MAX_ROWS) { // долгий сеанс: держим только то, что показывается
        const keep = new Set<string>(), d = build(m.values());
        for (const x of [...d.runs, ...d.steps, ...d.helpers, ...d.events, ...d.chat, ...d.lessons]) keep.add(x.id);
        for (const r of m.values()) if (r.kind === "state" || r.data._pending === true) keep.add(r.id);
        for (const id of [...m.keys()]) if (!keep.has(id)) m.delete(id);
      }
      return m;
    });
    const all = [...(replace || []), ...ops.flatMap((o) => ("up" in o && o.up.data._pending !== true ? [o.up] : []))];
    last.current = maxUpd(all, last.current);
    setSyncedAt(Date.now());
  }, []);

  useEffect(() => {
    if (isDemo) return demoSubscribe((r) => apply([{ up: r }]));
    let alive = true, loaded = false, wasDown = false, busy = false, hiddenAt = 0, want = 0; // want: 1 — дельта, 2 — полная
    let flushT: ReturnType<typeof setTimeout> | undefined;
    const queue: Op[] = [];
    const c = client();

    /** одна загрузка за раз; просьбы во время загрузки копятся (полная важнее дельты) */
    const run = async (kind: 1 | 2) => {
      want = Math.max(want, kind);
      if (busy) return;
      busy = true;
      try {
        while (alive && want) {
          const k = want; want = 0;
          try {
            if (k === 2 || !loaded || !last.current) {
              const rs = await loadAll(); if (!alive) return;
              last.current = ""; apply([], rs); loaded = true;
            } else {
              const rs = await loadDelta(last.current); if (!alive) return;
              if (rs === null) want = 2; // дельта не влезла в одну пачку — следующим кругом полная перезагрузка
              else if (rs.length) apply(rs.map((r) => ({ up: r })));
            }
            setError(null);
          } catch (e) { if (alive) setError(errKind(e)); }
        }
      } finally { busy = false; if (alive) setLoading(false); }
    };
    const full = () => run(2), delta = () => run(1);
    fullRef.current = full;

    const flush = () => { flushT = undefined; if (!alive || !queue.length) return; apply(queue.splice(0)); };
    const onChange = (p: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
      if (p.eventType === "DELETE") { const id = (p.old as { id?: unknown })?.id; if (typeof id === "string") queue.push({ del: id }); }
      else {
        // строка без data (обрезанное или неполное событие Realtime) — не патчим, а догоняем дельтой из базы
        const n = p.new as Record<string, unknown> | undefined, d = n?.data;
        if (!d || typeof d !== "object" || Array.isArray(d)) { void delta(); return; }
        const r = toRow(n); if (r) queue.push({ up: r });
      }
      flushT ??= setTimeout(flush, FLUSH_MS);
    };
    const ch: RealtimeChannel = c.channel("office-live-" + ++chSeq)
      .on("postgres_changes", { event: "*", schema: "public", table: "office" }, onChange)
      .subscribe((status) => {
        if (!alive) return;
        if (status === "SUBSCRIBED") {
          setLive("realtime");
          // переподключение — всё заново; первое подключение — догнать то, что пришло между загрузкой и подпиской
          if (wasDown) { wasDown = false; void full(); } else void delta();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") { wasDown = true; setLive("poll"); }
      });

    void full();
    const tick = setInterval(() => {
      if (!alive || document.hidden || errRef.current === "no_table") return;
      if (liveRef.current !== "realtime") void delta();
    }, POLL_MS);
    const onVis = () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 60_000 && errRef.current !== "no_table") void delta();
      hiddenAt = 0;
    };
    const onOnline = () => { if (errRef.current) void full(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    return () => {
      alive = false;
      clearInterval(tick); if (flushT) clearTimeout(flushT);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
      void c.removeChannel(ch);
      fullRef.current = async () => {};
    };
  }, [apply]);

  const data = useMemo(() => build(rows.values()), [rows]);

  const sendChat = useCallback(async (text: string, files: File[] = []) => {
    const t = text.trim();
    if (!t && !files.length) throw new Error("Напишите сообщение или добавьте фото");
    if (t.length > MAXLEN) throw new Error(`Сообщение длиннее ${MAXLEN} знаков — сократите его`);
    if (files.length > MAX_PHOTOS) throw new Error(`Не больше ${MAX_PHOTOS} фото в одном сообщении`);
    const id = newId("chat"), assets: ChatAsset[] = [];
    // фото: сжатие (canvas, JPEG до 1,5 МБ, EXIF убирается) и загрузка office/<cid>/<n>.jpg
    for (let i = 0; i < files.length; i++) {
      const small = await shrinkPhoto(files[i]), path = `office/${id}/${i + 1}.jpg`;
      if (!isDemo) {
        const r = await client().storage.from(BUCKET).upload(path, small, { upsert: false, contentType: "image/jpeg" });
        if (r.error) throw new Error(/row-level security|unauthorized|403|exceeded|too large/i.test(r.error.message) ? "Фото не принято: нет прав или слишком большое" : `Фото не загрузилось: ${r.error.message}`);
      }
      assets.push({ path, name: (files[i].name || "фото").slice(0, 120) });
    }
    const body: Record<string, unknown> = { cid: id, from: "owner", text: t, at: Date.now(), status: "queued" };
    if (assets.length) body.assets = assets;
    if (isDemo) { apply([{ up: demoSend(id, body) }]); return; }
    // своё сообщение видно сразу; придёт из базы — заменится настоящей строкой
    const iso = new Date().toISOString();
    apply([{ up: { id, kind: "chat", run_id: null, from_who: "owner", status: "queued", data: { ...body, _pending: true }, created_at: iso, updated_at: iso } }]);
    try {
      const r = await client().from("office").insert({ id, kind: "chat", data: body }).select(COLS).single();
      if (r.error) throw r.error;
      const row = toRow(r.data);
      apply(row ? [{ up: row }] : []);
    } catch (e) {
      apply([{ del: id }]);
      const k = errKind(e);
      throw new Error(k === "offline" ? "Нет связи — сообщение не отправлено" : k === "no_table" ? "Офис появится после обновления базы" : k === "denied" ? "Нет доступа: писать Fable может только владелец" : "Сообщение не отправлено, попробуйте ещё раз");
    }
  }, [apply]);

  const reportJson = useCallback(() => report(data), [data]);
  const copyReport = useCallback(async () => {
    try { await navigator.clipboard.writeText(report(data)); return true; } catch { return false; }
  }, [data]);
  const reload = useCallback(() => (isDemo ? Promise.resolve() : fullRef.current()), []);

  return { data, loading, error, live, demo: isDemo, syncedAt, reload, sendChat, signedUrl, cachedUrl, reportJson, copyReport };
}
