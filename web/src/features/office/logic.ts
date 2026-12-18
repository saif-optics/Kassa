// «Офис»: чистые помощники без react и базы — приведение строк office к типам, сборка данных раздела с лимитами,
// отчёт дня (без ссылок), «Fable: работает / проверит / спит».
import { isModel, KINDS, type ChatAsset, type ChatMsg, type Helper, type Kind, type Lesson, type Links, type Memo, type OfficeData, type OfficeError, type OfficeEvent, type OfficeRow, type OfficeState, type Person, type Run, type Step } from "./types";

/** лимиты загрузки и показа (как в задании): runs 80, steps 300, helpers 100, events 200, chat 100, lessons 50 */
export const LIM = { runs: 80, steps: 300, helpers: 100, events: 200, chat: 100, lessons: 50 } as const;
/** helper со статусом work дольше этого — «завис» */
export const STALE_MS = 2 * 3600_000;
export const MAXLEN = 4000, MAX_PHOTOS = 4;
export const BUCKET = "office-files";

// ---------- приведение значений из базы ----------
const str = (v: unknown, max = 300) => (v == null ? "" : String(v)).slice(0, max);
const num = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? n : 0; };
const strs = (v: unknown, max = 300, n = 50) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, max)).filter(Boolean) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** время из data (мс) или запасное; будущее обрезается до «сейчас» */
export const clampAt = (v: unknown, fallback: number, now = Date.now()) => { const t = num(v) || fallback; return Math.min(t > 0 ? t : fallback, now); };
const isoMs = (s: string | null | undefined) => { const t = s ? Date.parse(s) : NaN; return Number.isFinite(t) ? t : 0; };

/** строка из базы или Realtime → OfficeRow; мусор (нет id или чужой kind) — null */
export function toRow(x: unknown): OfficeRow | null {
  const r = obj(x), id = typeof r.id === "string" ? r.id : "", kind = r.kind as Kind;
  if (!id || !(KINDS as readonly string[]).includes(kind)) return null;
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  return { id, kind, run_id: s(r.run_id), from_who: s(r.from_who), status: s(r.status), data: obj(r.data), created_at: s(r.created_at) || "", updated_at: s(r.updated_at) || s(r.created_at) || "" };
}

export function toRun(r: OfficeRow, now = Date.now()): Run {
  const d = r.data, c = isoMs(r.created_at) || now, u = isoMs(r.updated_at) || c;
  const ck = (v: unknown) => (v === "ok" || v === "fail" || v === "run" ? v : null);
  const b = obj(d.build), cr = obj(d.critic), co = obj(d.council), rv = obj(d.review), cm = obj(d.commit);
  return {
    id: r.id, title: str(d.title, 200) || "Без названия", kind: str(d.kind, 20), stage: str(d.stage, 30) || "inbox",
    status: r.status || str(d.status, 30) || "active",
    createdAt: clampAt(d.createdAt, c, now), updatedAt: clampAt(d.updatedAt, u, now), stageAt: clampAt(d.stageAt, u, now),
    loops: num(d.loops) || undefined, files: strs(d.files, 200, 30),
    critic: d.critic ? { found: num(cr.found), note: str(cr.note, 300) || undefined } : undefined,
    council: d.council ? { verdict: str(co.verdict, 300) || undefined } : undefined,
    build: d.build ? { tsc: ck(b.tsc), build: ck(b.build), parity: ck(b.parity), checks: ck(b.checks), shots: ck(b.shots) } : undefined,
    review: d.review ? { rounds: num(rv.rounds), remarks: num(rv.remarks), verdict: str(rv.verdict, 100) || undefined } : undefined,
    commit: d.commit ? { sha: str(cm.sha, 40) || undefined, branch: str(cm.branch, 80) || undefined, main: cm.main === true, pages: str(cm.pages, 40) || undefined } : undefined,
  };
}
export function toStep(r: OfficeRow, now = Date.now()): Step {
  const d = r.data;
  return { id: r.id, runId: r.run_id, n: num(d.n), stage: str(d.stage, 30), at: clampAt(d.at, isoMs(r.created_at) || now, now), by: str(d.by, 60), ok: d.ok !== false };
}
export function toHelper(r: OfficeRow, now = Date.now()): Helper {
  const d = r.data, startedAt = clampAt(d.startedAt, isoMs(r.created_at) || now, now), status = r.status || str(d.status, 20) || "work";
  const endedAt = d.endedAt != null && num(d.endedAt) ? clampAt(d.endedAt, now, now) : null;
  return {
    id: r.id, runId: r.run_id, agent: str(d.agent, 60), model: isModel(d.model) ? d.model : null, effort: str(d.effort, 20),
    startedAt, endedAt, status, note: str(d.note, 300), stale: status === "work" && !endedAt && now - startedAt > STALE_MS,
  };
}
export function toEvent(r: OfficeRow, now = Date.now()): OfficeEvent {
  const d = r.data;
  return { id: r.id, runId: r.run_id, at: clampAt(d.at, isoMs(r.created_at) || now, now), stage: str(d.stage, 30), agent: str(d.agent, 60), text: str(d.text, 500) };
}
export function toChat(r: OfficeRow, now = Date.now()): ChatMsg {
  const d = r.data, st = r.status || str(d.status, 20);
  const assets: ChatAsset[] = Array.isArray(d.assets)
    ? d.assets.slice(0, MAX_PHOTOS).map((a) => ({ path: str(obj(a).path, 300), name: str(obj(a).name, 120) })).filter((a) => a.path.startsWith("office/"))
    : [];
  return {
    id: r.id, cid: str(d.cid, 120) || r.id, from: (r.from_who || d.from) === "fable" ? "fable" : "owner", text: str(d.text, MAXLEN),
    at: clampAt(d.at, isoMs(r.created_at) || now, now), runId: r.run_id,
    status: st === "queued" || st === "ack" || st === "answered" ? st : null, assets,
    pending: d._pending === true || undefined,
  };
}
export function toLesson(r: OfficeRow): Lesson {
  const d = r.data;
  return { id: r.id, date: str(d.date, 10) || r.created_at.slice(0, 10), kind: str(d.kind, 30), trigger: str(d.trigger, 300), rule: str(d.rule, 600), example: str(d.example, 600), source: str(d.source, 200), uses: num(d.uses) };
}
function toState(rows: OfficeRow[]): OfficeState {
  const out: OfficeState = { memo: null, people: null, links: null, meta: null, other: {} };
  for (const r of rows) {
    const d = r.data;
    if (r.id === "memo") out.memo = { first3: strs(d.first3), questions: strs(d.questions), dontForget: strs(d.dontForget), doneToday: strs(d.doneToday), journalDate: str(d.journalDate, 10), at: num(d.at) } satisfies Memo;
    else if (r.id === "people") {
      const list = Array.isArray(d.list) ? d.list.slice(0, 60).map((x) => obj(x)).filter((x) => x.id && x.name) : [];
      out.people = list.length ? list.map((x): Person => ({ id: str(x.id, 60), name: str(x.name, 60), role: str(x.role, 80) || undefined, room: str(x.room, 30) || undefined, model: isModel(x.model) ? x.model : null, agent: str(x.agent, 60) || undefined, vacancy: x.vacancy === true })) : null;
    } else if (r.id === "links") {
      // только https-ссылки; минуты часа проверки очереди 0–59
      const url = (v: unknown) => { const s = str(v, 2000); return /^https:\/\//i.test(s) ? s : undefined; };
      const sch = Array.isArray(d.schedule) ? d.schedule.map(num).filter((m) => Number.isInteger(m) && m >= 0 && m < 60) : [];
      out.links = { bridge: url(d.bridge), session: url(d.session), schedule: sch.length ? sch : undefined } satisfies Links;
    } else if (r.id === "meta") out.meta = { schema: num(d.schema) || undefined };
    else out.other[r.id] = d;
  }
  return out;
}

const byTimeDesc = <T extends { at: number }>(a: T, b: T) => b.at - a.at;
/** все строки → данные раздела; лимиты как при загрузке, steps/helpers — только загруженных run */
export function build(rows: Iterable<OfficeRow>, now = Date.now()): OfficeData {
  const by: Record<Kind, OfficeRow[]> = { run: [], step: [], helper: [], event: [], chat: [], state: [], lesson: [] };
  for (const r of rows) by[r.kind].push(r);
  const runs = by.run.map((r) => toRun(r, now)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LIM.runs);
  const ids = new Set(runs.map((r) => r.id));
  const steps = by.step.map((r) => toStep(r, now)).filter((s) => s.runId && ids.has(s.runId)).sort(byTimeDesc).slice(0, LIM.steps).sort((a, b) => a.at - b.at || a.n - b.n);
  const helpers = by.helper.map((r) => toHelper(r, now)).filter((h) => h.runId && ids.has(h.runId)).sort((a, b) => b.startedAt - a.startedAt).slice(0, LIM.helpers);
  const events = by.event.map((r) => toEvent(r, now)).sort(byTimeDesc).slice(0, LIM.events);
  const chat = by.chat.map((r) => toChat(r, now)).sort(byTimeDesc).slice(0, LIM.chat).reverse();
  const lessons = by.lesson.map(toLesson).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, LIM.lessons);
  return { runs, steps, helpers, events, chat, state: toState(by.state), lessons };
}

/** время последней активности Fable: событие, шаг, помощник, ответ в чате */
export function lastActivity(d: OfficeData): number {
  let t = 0;
  for (const e of d.events) t = Math.max(t, e.at);
  for (const h of d.helpers) t = Math.max(t, h.endedAt || h.startedAt);
  for (const m of d.chat) if (m.from === "fable") t = Math.max(t, m.at);
  for (const r of d.runs) t = Math.max(t, r.updatedAt);
  return t;
}

const fHM = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false });
/** «Fable: работает» (событие < 15 мин), «проверит в HH:MM» (по минутам расписания), «спит» (> 2 ч, расписания нет) */
export function fableMood(d: OfficeData, now = Date.now()): { mode: "work" | "next" | "sleep"; label: string } {
  const last = lastActivity(d);
  if (last && now - last < 15 * 60_000) return { mode: "work", label: "Fable: работает" };
  const sch = d.state.links?.schedule;
  if (sch?.length) {
    // ближайшая минута часа из расписания (по Ташкенту минуты совпадают с UTC: сдвиг +5 ч ровный)
    const base = new Date(now); base.setUTCSeconds(0, 0);
    let best = Infinity;
    for (const m of sch) { const t = new Date(base); t.setUTCMinutes(m); if (t.getTime() <= now) t.setUTCHours(t.getUTCHours() + 1); best = Math.min(best, t.getTime()); }
    return { mode: "next", label: `Fable проверит в ${fHM.format(best)}` };
  }
  if (last && now - last < 2 * 3600_000) return { mode: "next", label: "Fable проверит в течение часа" };
  return { mode: "sleep", label: "Fable: спит" };
}

/** отчёт дня (JSON для «Скопировать отчёт»): без ссылок state/links и без путей фото */
export function report(d: OfficeData, now = Date.now()): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(now), dayOf = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(t);
  const out = {
    day, at: now,
    runs: d.runs.filter((r) => r.status !== "done" || dayOf(r.updatedAt) === day).map((r) => ({ id: r.id, title: r.title, kind: r.kind, stage: r.stage, status: r.status, loops: r.loops ?? 0, commit: r.commit?.sha ?? null })),
    helpers: d.helpers.filter((h) => dayOf(h.startedAt) === day).map((h) => ({ runId: h.runId, agent: h.agent, model: h.model, status: h.stale ? "stale" : h.status, note: h.note })),
    events: d.events.filter((e) => dayOf(e.at) === day).map((e) => ({ at: e.at, runId: e.runId, stage: e.stage, agent: e.agent, text: e.text })),
    memo: d.state.memo, lessons: d.lessons.slice(0, 20).map((l) => ({ date: l.date, kind: l.kind, rule: l.rule, uses: l.uses })),
    chat: d.chat.filter((m) => dayOf(m.at) === day).map((m) => ({ from: m.from, at: m.at, status: m.status, text: m.text, photos: m.assets.length })),
  };
  return JSON.stringify(out, null, 2);
}

/** непрозрачный id строки: o_<kind>_<мс>_<случайное> */
export const newId = (kind: Kind, now = Date.now()) => `o_${kind}_${now}_${Math.random().toString(36).slice(2, 8)}`;

/** ошибка PostgREST / сети → вид ошибки раздела */
export function errKind(e: unknown): Exclude<OfficeError, null> {
  const o = obj(e), code = str(o.code, 20), msg = str(o.message ?? e, 300);
  if (code === "42P01" || code === "PGRST205" || /relation .*office.* does not exist|could not find the table/i.test(msg)) return "no_table";
  if (code === "42501" || /permission denied|row-level security/i.test(msg)) return "denied";
  if (/failed to fetch|networkerror|network request failed|load failed|timeout|offline/i.test(msg) || (typeof navigator !== "undefined" && navigator.onLine === false)) return "offline";
  return "error";
}
