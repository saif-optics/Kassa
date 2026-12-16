// Чат: ВСЕ вызовы базы и хранилища — в этом файле (контракт RPC сверять здесь).
// RPC: chat_threads, chat_poll, chat_messages, chat_send, chat_edit, chat_delete, chat_pin, chat_read, chat_unread, chat_people,
//      chat_members (участники для «@», миграция 20261216_02), chat_trash_list, chat_trash_done, chat_orphans. Хранилище: bucket chat-files, путь chat/<беседа>/<метка>.jpg.
// В демо (?demo) база не нужна: те же вызовы выполняет features/chat/demo.ts.
import { client, isDemo } from "@/lib/source";
import type { Access } from "@/lib/access";
import type { Member, Msg, Person, PollOut, Thread } from "./logic";

export const BUCKET = "chat-files";
type Obj = Record<string, unknown>;

async function rpc<T>(name: string, args?: Obj): Promise<T> {
  const r = await client().rpc(name, args);
  if (r.error) throw r.error;
  return r.data as T;
}
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const normMention = (v: unknown): Member[] => arr<Member>(v).filter((x) => !!x && typeof x.key === "string" && typeof x.label === "string" && !!x.label.trim());
const normMsg = (m: Msg): Msg => ({ ...m, body: m.body || "", photo_path: m.photo_path || null, reply: m.reply || null, pinned: !!m.pinned, edited_at: m.edited_at || null, deleted_at: m.deleted_at || null, mentions: m.deleted_at ? [] : normMention(m.mentions), mentions_me: !m.deleted_at && m.mentions_me === true });
const normThread = (t: Thread): Thread => ({ ...t, unread: Number(t.unread) || 0, last: t.last || null, mentions_unread: Number(t.mentions_unread) || 0, first_mention_id: t.first_mention_id == null ? null : Number(t.first_mention_id) || null });
export interface Unread { total: number; mentions: number }

export interface ChatApi {
  threads(): Promise<Thread[]>;
  unread(): Promise<Unread>;
  poll(p: { thread: string | null; after: number | null; rev: number | null }): Promise<PollOut>;
  messages(p: { thread: string; before?: number | null; around?: number | null; limit?: number }): Promise<Msg[]>;
  /** mentions — ключи из members(); пустой список не передаётся (сайт раньше базы: старый chat_send) */
  send(p: { thread: string | null; body: string; photo?: string | null; reply?: number | null; peer?: string | null; clientId: string; mentions?: string[] | null }): Promise<{ id: number; thread_id: string }>;
  /** участники беседы для «@» (без себя; «Все» — только owner/admin и не в личной) */
  members(thread: string): Promise<Member[]>;
  edit(id: number, body: string): Promise<unknown>;
  del(id: number): Promise<{ photo_path?: string | null }>;
  openDm(peer: string | null): Promise<{ id: string }>;
  pin(id: number, on: boolean): Promise<unknown>;
  read(thread: string, last: number): Promise<unknown>;
  people(): Promise<Person[]>;
  trash(): Promise<{ paths: string[]; orphans: string[] }>;
  trashDone(paths: string[]): Promise<unknown>;
}

const real: ChatApi = {
  threads: async () => arr<Thread>(await rpc("chat_threads")).map(normThread),
  unread: async () => { const d = await rpc<{ total?: number; mentions?: number } | null>("chat_unread"); return { total: Number(d?.total) || 0, mentions: Number(d?.mentions) || 0 }; },
  poll: async (p) => {
    const d = await rpc<Partial<PollOut> | null>("chat_poll", { p_thread: p.thread, p_after: p.after, p_rev: p.rev });
    return { threads: arr<Thread>(d?.threads).map(normThread), unread: Number(d?.unread) || 0, mentions: Number(d?.mentions) || 0, messages: arr<Msg>(d?.messages).map(normMsg), changed: arr<Msg>(d?.changed).map(normMsg), rev: d?.rev == null ? null : Number(d.rev), pins: arr<Msg>(d?.pins).map(normMsg), gone: d?.gone === true };
  },
  messages: async (p) => arr<Msg>(await rpc("chat_messages", { p_thread: p.thread, p_before: p.before ?? null, p_limit: p.limit ?? 50, ...(p.around != null ? { p_around: p.around } : {}) })).map(normMsg),
  send: (p) => rpc("chat_send", { p_thread: p.thread, p_body: p.body, p_photo: p.photo ?? null, p_reply: p.reply ?? null, p_peer: p.peer ?? null, p_client_id: p.clientId, ...(p.mentions?.length ? { p_mentions: p.mentions.slice(0, 20) } : {}) }),
  members: async (thread) => normMention(await rpc("chat_members", { p_thread: thread })),
  edit: (id, body) => rpc("chat_edit", { p_id: id, p_body: body }),
  del: async (id) => (await rpc<{ photo_path?: string | null } | null>("chat_delete", { p_id: id })) || {},
  openDm: (peer) => rpc("chat_open_dm", { p_peer: peer }),
  pin: (id, on) => rpc("chat_pin", { p_id: id, p_on: on }),
  read: (thread, last) => rpc("chat_read", { p_thread: thread, p_last: last }),
  people: async () => arr<Person>(await rpc("chat_people")).filter((p) => p.chat !== false),
  trash: async () => {
    const paths = (v: unknown): string[] => (Array.isArray(v) ? v : arr<string>((v as { paths?: unknown } | null)?.paths)).filter((x): x is string => typeof x === "string" && !!x);
    const t = paths(await rpc("chat_trash_list"));
    let o: string[] = [];
    try { o = paths(await rpc("chat_orphans")); } catch { /* сирот нет или функции нет */ }
    return { paths: t, orphans: o };
  },
  trashDone: (paths) => rpc("chat_trash_done", { p_paths: paths }),
};

let demo: Record<string, ChatApi> = {};
/** набор вызовов: в демо — из памяти (на каждую роль и почту свой), иначе — база */
export async function chatApi(a: Access): Promise<ChatApi> {
  if (!isDemo) return real;
  const k = a.role + "|" + a.point + "|" + a.email;
  if (!demo[k]) { const { demoApi } = await import("./demo"); demo = { ...demo, [k]: demoApi(a) as unknown as ChatApi }; }
  return demo[k];
}
export const apiSync = (a: Access): ChatApi => (isDemo ? demo[a.role + "|" + a.point + "|" + a.email] : real);

// ---------- фото: загрузка и ссылки ----------
/** загрузить сжатое фото в беседу; путь chat/<беседа>/<метка>-<случайное>.jpg */
export async function uploadPhoto(threadId: string, f: File): Promise<string> {
  if (isDemo) return `demo/${Date.now().toString(36)}.jpg`;
  const path = `chat/${threadId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const r = await client().storage.from(BUCKET).upload(path, f, { upsert: false, contentType: "image/jpeg" });
  if (r.error) throw new Error(/row-level security|unauthorized|403|exceeded|too large/i.test(r.error.message) ? "Фото не принято: нет прав, слишком большое или дневной лимит фото" : `Фото не загрузилось: ${r.error.message}`);
  return path;
}
/** убрать объекты из хранилища (не отправленное фото, старые фото); возвращает, сколько удалено; ошибки не бросает */
export async function removePhotos(paths: string[]): Promise<number> {
  if (!paths.length) return 0;
  if (isDemo) return paths.length;
  try { const r = await client().storage.from(BUCKET).remove(paths); return r.error ? 0 : (r.data || []).length; } catch { return 0; } // не удалилось — останется сиротой, чистит владелец
}

// кэш подписанных ссылок: 8 минут (ссылка живёт 10)
const TTL = 8 * 60_000, SIGN = 600;
const urlCache = new Map<string, { url: string; at: number }>();
const inflight = new Map<string, Promise<void>>();
export const cachedUrl = (p: string) => { const c = urlCache.get(p); return c && Date.now() - c.at < TTL ? c.url : null; };
/** подписанные ссылки пачкой; результат кладётся в кэш; возвращает те, что получилось */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  const need = [...new Set(paths)].filter((p) => !cachedUrl(p)), res: Record<string, string> = {};
  if (need.length) {
    if (isDemo) { const { demoPhoto } = await import("./demo"); need.forEach((p) => urlCache.set(p, { url: demoPhoto(p), at: Date.now() })); }
    else {
      const wait = need.map((p) => inflight.get(p)).filter((x): x is Promise<void> => !!x), fresh = need.filter((p) => !inflight.has(p));
      if (fresh.length) {
        const job = (async () => {
          const r = await client().storage.from(BUCKET).createSignedUrls(fresh, SIGN);
          if (!r.error) for (const x of r.data || []) if (x.path && x.signedUrl) urlCache.set(x.path, { url: x.signedUrl, at: Date.now() });
        })().catch(() => {}).finally(() => fresh.forEach((p) => inflight.delete(p)));
        fresh.forEach((p) => inflight.set(p, job)); wait.push(job);
      }
      await Promise.all(wait);
    }
  }
  for (const p of paths) { const u = cachedUrl(p); if (u) res[p] = u; }
  return res;
}
