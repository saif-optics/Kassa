// Чат: типы, чистые помощники (время в Ташкенте, группировка по дням, ошибки по-русски, черновики, сжатие фото). Без react и базы.

export type Kind = "all" | "point" | "dm";
export interface LastMsg { id: number; body: string; author_label: string; created_at: string; has_photo: boolean }
export interface Thread {
  id: string | null; kind: Kind; point: string | null; peer_email?: string | null; title: string; archived?: boolean;
  last: LastMsg | null; unread: number; rev?: number; can_write?: boolean; virtual?: boolean;
  /** непрочитанные упоминания меня (или «@Все») и id первого из них */
  mentions_unread?: number; first_mention_id?: number | null;
}
/** участник беседы для «@»: key — непрозрачный ключ сервера (или 'all'), label — подпись как в ленте */
export interface Member { key: string; label: string }
export interface Quote { id: number; author_label: string; body: string; has_photo: boolean; deleted?: boolean }
export interface Msg {
  id: number; author_label: string; mine: boolean; body: string; photo_path: string | null; reply: Quote | null; pinned: boolean;
  edited_at: string | null; deleted_at: string | null; created_at: string; deleted_body?: string | null; pending?: boolean; failed?: boolean; client_id?: string;
  /** снимок упоминаний на момент отправки (для подсветки) и «упомянули меня» */
  mentions?: Member[]; mentions_me?: boolean;
}
export interface Person { email: string; label: string | null; point: string | null; role: string; active: boolean; chat?: boolean; dm_id?: string | null }
export interface PollOut { threads: Thread[]; unread: number; mentions?: number; messages: Msg[]; changed: Msg[]; rev: number | null; pins: Msg[]; gone?: boolean }

export const MAXLEN = 4000, COUNT_FROM = 3500, EDIT_MIN = 15, PHOTO_BYTES = 1.5 * 1024 * 1024;
export const tkey = (t: Pick<Thread, "id" | "kind" | "peer_email">) => t.id || (t.kind === "dm" ? "dm:" + (t.peer_email || "owner") : "new");

// ---------- время (Ташкент) ----------
const TZ = "Asia/Tashkent";
const fmtDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const fmtHm = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const fmtDm = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "numeric", month: "long" });
const fmtDmy = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const fmtShort = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit" });
export const dayOf = (v: string | number | Date) => fmtDay.format(new Date(v));
export const hm = (v: string) => { const d = new Date(v); return isNaN(+d) ? "" : fmtHm.format(d); };
/** разделитель дня: «Сегодня», «Вчера», «12 декабря», с годом — если не этот */
export function dayTitle(v: string, now = Date.now()): string {
  const d = new Date(v), k = dayOf(d);
  if (k === dayOf(now)) return "Сегодня";
  if (k === dayOf(now - 86400_000)) return "Вчера";
  return k.slice(0, 4) === dayOf(now).slice(0, 4) ? fmtDm.format(d) : fmtDmy.format(d);
}
/** время в списке бесед: сегодня — «14:05», вчера — «вчера», иначе «12.12» */
export function listTime(v: string | undefined | null, now = Date.now()): string {
  if (!v) return "";
  const d = new Date(v); if (isNaN(+d)) return "";
  const k = dayOf(d);
  return k === dayOf(now) ? fmtHm.format(d) : k === dayOf(now - 86400_000) ? "вчера" : fmtShort.format(d);
}
export const fullTime = (v: string) => { const d = new Date(v); return isNaN(+d) ? "" : `${fmtDmy.format(d)} ${fmtHm.format(d)}`; };

export type FeedItem = { type: "day"; key: string; title: string } | { type: "new"; key: string } | { type: "msg"; key: string; m: Msg; first: boolean; last: boolean };
/** сообщения → лента: разделители дней, плашка «Новые» перед первым непрочитанным, склейка подряд идущих одного автора */
export function buildFeed(list: Msg[], newFrom: number | null, now = Date.now()): FeedItem[] {
  const out: FeedItem[] = []; let day = "", prev: Msg | null = null;
  for (const m of list) {
    const k = dayOf(m.created_at);
    if (k !== day) { day = k; prev = null; out.push({ type: "day", key: "d" + k, title: dayTitle(m.created_at, now) }); }
    if (newFrom != null && m.id === newFrom) { out.push({ type: "new", key: "new" }); prev = null; }
    const same = !!prev && prev.mine === m.mine && prev.author_label === m.author_label && !prev.deleted_at && !m.deleted_at && +new Date(m.created_at) - +new Date(prev.created_at) < 5 * 60_000;
    out.push({ type: "msg", key: "m" + (m.client_id && m.pending ? m.client_id : m.id), m, first: !same, last: true });
    if (same) { const p = out[out.length - 2]; if (p.type === "msg") p.last = false; }
    prev = m;
  }
  return out;
}

/** слияние страницы сообщений в список по id (новые заменяют старые), по возрастанию id */
export function mergeMsgs(list: Msg[], add: Msg[]): Msg[] {
  if (!add.length) return list;
  const map = new Map<number, Msg>(); for (const m of list) map.set(m.id, m); for (const m of add) map.set(m.id, { ...map.get(m.id), ...m });
  return [...map.values()].sort((a, b) => a.id - b.id);
}

/** можно ли править своё сообщение: не удалено, не позже 15 минут (сервер проверяет сам) */
export const canEditOwn = (m: Msg, now = Date.now()) => m.mine && !m.deleted_at && !m.pending && now - +new Date(m.created_at) <= EDIT_MIN * 60_000;

/** короткий текст для списка и цитат */
export const preview = (body: string, photo: boolean, max = 90) => { const t = body.replace(/\s+/g, " ").trim(); return t ? (t.length > max ? t.slice(0, max - 1) + "…" : t) : photo ? "Фото" : ""; };
export const lastText = (t: Thread) => { const l = t.last; if (!l) return "Сообщений пока нет"; const p = preview(l.body, l.has_photo, 70); return (l.author_label ? l.author_label + ": " : "") + (l.has_photo && l.body ? "📷 " : "") + p; };
export const plural = (n: number, a: string, b: string, c: string) => { const m = Math.abs(n) % 100, k = m % 10; return m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c; };

// ---------- упоминания «@Подпись» ----------
export const ALL_KEY = "all";
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** «@Подпись»: от начала строки или после пробела, до конца или не-буквы (как на сервере); длинные подписи первыми */
export function mentionRe(labels: string[]): RegExp | null {
  const l = [...new Set(labels.filter((x) => !!x && x.trim()))].sort((a, b) => b.length - a.length);
  return l.length ? new RegExp(`(^|\\s)@(${l.map(reEsc).join("|")})(?=$|[^\\p{L}\\p{N}_])`, "giu") : null;
}
/** ключи участников, чьи «@Подпись» есть в тексте (ключ уходит, только пока упоминание осталось в тексте) */
export function findMentions(text: string, members: Member[]): string[] {
  const re = mentionRe(members.map((m) => m.label)); if (!re || !text.includes("@")) return [];
  const by = new Map(members.map((m) => [m.label.toLowerCase(), m.key])), out = new Set<string>();
  for (const x of text.matchAll(re)) { const k = by.get(x[2].toLowerCase()); if (k) out.add(k); }
  return [...out].slice(0, 20);
}
export type Piece = string | { at: string; label: string };
/** текст сообщения → куски: обычный текст и «@Подпись» (по снимку mentions самого сообщения) */
export function splitMentions(text: string, mentions: Member[] | undefined): Piece[] {
  const re = mentions?.length ? mentionRe(mentions.map((m) => m.label)) : null; if (!re) return [text];
  const out: Piece[] = []; let i = 0;
  for (const x of text.matchAll(re)) {
    const s = (x.index ?? 0) + x[1].length; if (s > i) out.push(text.slice(i, s));
    out.push({ at: text.slice(s, s + 1 + x[2].length), label: x[2] }); i = s + 1 + x[2].length;
  }
  if (i < text.length) out.push(text.slice(i));
  return out;
}
/** набирается упоминание: «@» в начале или после пробела/перевода строки перед кареткой; q — что набрано после «@» */
export function mentionAt(text: string, caret: number): { start: number; q: string } | null {
  const head = text.slice(0, caret), at = head.lastIndexOf("@");
  if (at < 0 || (at > 0 && !/\s/.test(head[at - 1]))) return null;
  const q = head.slice(at + 1);
  if (q.length > 40 || /[\n@]/.test(q) || /^\s/.test(q)) return null;
  return { start: at, q };
}
/** участники под набранный текст: по вхождению без учёта регистра; начало подписи или слова — выше */
export function filterMembers(list: Member[], q: string): Member[] {
  const t = q.trim().toLowerCase(); if (!t) return list;
  const hit = list.filter((m) => m.label.toLowerCase().includes(t));
  const rank = (m: Member) => { const l = m.label.toLowerCase(); return l.startsWith(t) ? 0 : l.split(/\s+/).some((w) => w.startsWith(t)) ? 1 : 2; };
  return hit.map((m, i) => [m, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

// ---------- ошибки ----------
/** доступ к чату закрыт совсем (не вошёл, нет права, член выключен): опрос останавливается, экран «Доступ отключён» */
export const isDenied = (e: unknown) => { const x = e as { code?: string; message?: string } | null; return x?.code === "42501" && String(x?.message || "").trim() === "Нет доступа к чату"; };
/** беседа стала недоступна (чужая, архив, удалена) — не весь чат */
export const isGone = (e: unknown) => { const x = e as { code?: string; message?: string } | null; return x?.code === "42501" && /этой беседе/i.test(String(x?.message || "")); };
/** сообщение сервера по-русски (сервер часто уже пишет по-русски — тогда как есть) */
export function errMsg(e: unknown): string {
  const x = e as { message?: string; code?: string; status?: number } | null, m = String(x?.message || ""), c = x?.code;
  if (/Failed to fetch|NetworkError|network|offline/i.test(m)) return "Нет связи. Проверьте интернет";
  if (/[А-Яа-я]/.test(m)) return m;
  if (/chat_edit_time|15 min/i.test(m)) return "Можно править только 15 минут";
  if (/limit|too many|лимит/i.test(m)) return "Дневной лимит сообщений исчерпан";
  if (c === "42501" || /row-level security|permission denied|not allowed/i.test(m)) return "Нет доступа к этой беседе";
  if (c === "23514" || /violates check constraint/i.test(m)) return "Слишком длинный текст или неверное значение";
  if (c === "PGRST202" || c === "42883" || /schema cache|could not find the function/i.test(m)) return "Чат появится после обновления базы";
  return m || "Не получилось, попробуйте ещё раз";
}
export const noChatDb = (e: unknown) => { const x = e as { code?: string; message?: string; status?: number } | null; return /^(PGRST202|PGRST204|PGRST205|42883|42P01)$/.test(String(x?.code || "")) || /schema cache|could not find the function|does not exist/i.test(String(x?.message || "")) || x?.status === 404; };

// ---------- черновики ----------
const DK = (t: string) => "kassa-web.chat.draft." + t;
export const readDraft = (t: string) => { try { return localStorage.getItem(DK(t)) || ""; } catch { return ""; } };
export const saveDraft = (t: string, v: string) => { try { if (v) localStorage.setItem(DK(t), v); else localStorage.removeItem(DK(t)); } catch { /* нет хранилища */ } };

// ---------- «Сделать заданием» ----------
export const TASK_STASH = "kassa-web.chat.taskDraft";
export interface TaskSeed { title: string; body: string; point: string | null; notice?: string }
/** заготовка задания из сообщения: название — первая строка, текст — «Из чата (дата, автор): …» до 4000 знаков */
export function seedFromMsg(m: Msg, t: Thread, me = "Владелец"): TaskSeed {
  const head = `Из чата (${fmtShort.format(new Date(m.created_at))}, ${m.mine ? me : m.author_label}): `, text = m.body.trim();
  const first = text.split(/\n/)[0].trim(); const title = (first.length > 80 ? first.slice(0, 79) + "…" : first) || "Задание из чата";
  return { title: title.slice(0, 200), body: (head + text).slice(0, 4000), point: t.kind === "point" ? t.point : null, notice: t.kind === "dm" ? "Личная беседа: текст станет виден точке" : undefined };
}

// ---------- фото ----------
export const PHOTO_ACCEPT = "image/*";
async function toJpeg(bmp: ImageBitmap, side: number, q: number): Promise<Blob | null> {
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = cv.getContext("2d"); if (!ctx) return null;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((r) => cv.toBlob(r, "image/jpeg", q));
}
/** фото → JPEG через canvas (EXIF исчезает): сторона 1600, качество .85; больше 1,5 МБ — качество .6, потом сторона 1200 */
export async function shrinkPhoto(f: File): Promise<File> {
  if (!f.type.startsWith("image/")) throw new Error("В чат можно отправить только фото или скриншот");
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f); } catch { throw new Error(`Не удалось прочитать «${f.name}». Сделайте скриншот или фото ещё раз`); }
  try {
    for (const [side, q] of [[1600, 0.85], [1600, 0.6], [1200, 0.6], [1000, 0.5]] as const) {
      const b = await toJpeg(bmp, side, q);
      if (b && b.size <= PHOTO_BYTES) return new File([b], "photo.jpg", { type: "image/jpeg" });
    }
  } finally { bmp.close(); }
  throw new Error("Фото слишком большое даже после сжатия");
}
