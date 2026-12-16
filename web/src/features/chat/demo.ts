// Тестовые беседы и сообщения для ?demo (выдуманные люди, почты *@example.invalid). Хранятся в памяти: правки видны до перезагрузки.
// Понимает ту же форму ответов, что RPC чата (см. api.ts); база и сеть не нужны. Фото в демо — картинка-заливка из data:-адреса.
import type { Access } from "@/lib/access";
import { myPoints } from "@/lib/access";
import { ALL_KEY, findMentions, preview, type Member, type Msg, type Person, type PollOut, type Thread } from "./logic";

const POINTS = ["Премиум", "Яшнабад", "Сергели", "C1"];
type DM = { id: string; owner: boolean; peer: string; label: string; point: string };
interface SMsg extends Msg { thread: string; who: string; touched: number; client?: string; ment?: string[]; mall?: boolean }
// участники для «@» (вымышленные): id, подпись, точки ("*" — владелец, во всех беседах); одинаковые подписи нумеруются « 2»
const PEOPLE: { id: string; label: string; pts: string[] | "*" }[] = [
  { id: "owner", label: "Владелец", pts: "*" },
  { id: "me", label: "Продавец Премиум", pts: ["Премиум"] },
  { id: "madina", label: "Мадина", pts: ["Премиум"] },
  { id: "farruh", label: "Фаррух", pts: ["Премиум"] },
  { id: "lola", label: "Лола", pts: ["Яшнабад"] },
  { id: "y1", label: "Продавец Яшнабад", pts: ["Яшнабад"] },
  { id: "y2", label: "Продавец Яшнабад", pts: ["Яшнабад"] },
  { id: "gul", label: "Гульнора-Ойниса Абдурахмонова-Тошпулатова, старший продавец-консультант", pts: ["Яшнабад"] },
  { id: "behzod", label: "Бехзод", pts: ["C1", "Сергели"] },
  { id: "kamila", label: "Камила", pts: ["Сергели", "C1"] },
];
/** непрозрачный ключ (32 hex), как md5 на сервере */
const hk = (s: string) => [7, 131, 977, 4099].map((seed) => { let h = 2166136261 ^ seed; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, "0"); }).join("");
interface Store { msgs: SMsg[]; seq: number; rev: number; reads: Record<"admin" | "staff", Record<string, number>>; threads: { id: string; kind: "all" | "point" | "dm"; point: string | null; dm?: DM }[] }
let st: Store | null = null;
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const LONG = "Сверхдлинноеслововроденазваниякоторогонетничегоподобноговрусскомязыкеибезпробеловкоторыедолжнопереноситьсянаэкране0123456789";
const BIG = "Проверка очень длинного сообщения: сюда помещается до четырёх тысяч знаков. ".repeat(60).slice(0, 4000);

function seed(): Store {
  const T = [
    { id: "d-all", kind: "all" as const, point: null },
    ...POINTS.map((p, i) => ({ id: "d-p" + i, kind: "point" as const, point: p })),
    { id: "d-dm-me", kind: "dm" as const, point: null, dm: { id: "d-dm-me", owner: true, peer: "me", label: "Продавец Премиум", point: "Премиум" } },
    { id: "d-dm-1", kind: "dm" as const, point: null, dm: { id: "d-dm-1", owner: true, peer: "lola@example.invalid", label: "Лола Алиева", point: "Яшнабад" } },
  ];
  const s: Store = { msgs: [], seq: 0, rev: 1, reads: { admin: {}, staff: {} }, threads: T };
  seeding = s;
  const add = (thread: string, who: string, body: string, min: number, o: Partial<SMsg> = {}) => {
    if (o.ment || o.mall) o = { ...o, mentions: [...(o.mall ? [{ key: ALL_KEY, label: "Все" }] : []), ...(o.ment || []).map((id) => ({ key: hk(id + "|" + thread), label: plabel(thread, id) }))] };
    const label = who === "owner" ? "Владелец" : who === "me" ? "Продавец Премиум" : who;
    s.msgs.push({ id: ++s.seq, thread, who, author_label: label, mine: false, body, photo_path: null, reply: null, pinned: false, edited_at: null, deleted_at: null, created_at: ago(min), touched: 0, ...o });
    return s.seq;
  };
  const quote = (id: number): Msg["reply"] => { const m = s.msgs.find((x) => x.id === id)!; return { id, author_label: m.author_label, body: preview(m.body, !!m.photo_path, 120), has_photo: !!m.photo_path }; };
  // общая
  const a1 = add("d-all", "owner", "Коллеги, с понедельника меняем график инвентаризации: каждая точка пересчитывает витрину по субботам. Подробности — в заданиях.", 60 * 52, { pinned: true });
  add("d-all", "Мадина", "Поняла, спасибо!", 60 * 51, { reply: quote(a1) });
  add("d-all", "Фаррух", "У нас в субботу короткий день, успеем до закрытия?", 60 * 28);
  add("d-all", "owner", "Успеете, начинайте с оправ.", 60 * 27);
  const g = add("d-all", "Бехзод", "Сегодня привезли новую коллекцию солнцезащитных, фото ниже.", 190, { photo_path: "demo/new-collection.jpg" });
  add("d-all", "Камила", "Красивые!", 140, { reply: quote(g) });
  add("d-all", "Бехзод", "Это сообщение удалено автором.", 130, { deleted_at: ago(125), body: "" });
  add("d-all", "Лола", "Кто сегодня на кассе в Яшнабаде до шести?", 22);
  const m1 = add("d-all", "owner", "@Все завтра в 10:00 короткая планёрка, без опозданий.", 15, { mall: true });
  add("d-all", "owner", "@Продавец Премиум, вас тоже касается — возьмите ключи от витрины.", 13, { ment: ["me"] });
  add("d-all", "Мадина", "@Лола, я могу подменить до шести, если нужно.", 8, { ment: ["lola"] });
  // Премиум
  add("d-p0", "owner", "Витрину у входа протираем каждое утро, пожалуйста не забывайте.", 60 * 30, { pinned: true });
  add("d-p0", "me", "Хорошо, сегодня уже сделали.", 60 * 29);
  const q = add("d-p0", "Фаррух", "Покупатель спрашивает про ремонт оправы, сколько ждать?", 300);
  add("d-p0", "owner", "Обычно три дня, мастер приходит по вторникам и пятницам.", 280, { reply: quote(q), edited_at: ago(270) });
  add("d-p0", "me", LONG, 95);
  add("d-p0", "Мадина", "Поставила ценники на всю новую витрину.", 41, { photo_path: "demo/shelf.jpg" });
  add("d-p0", "owner", "Отлично. Фото полки пришлите после обеда.", 12);
  // Яшнабад
  add("d-p1", "Лола", BIG, 60 * 40);
  add("d-p1", "owner", "Лола, это слишком длинное сообщение, давайте короче.", 60 * 39);
  add("d-p1", "Лола", "Хорошо, дальше буду коротко.", 60 * 38);
  add("d-p1", "owner", "@Гульнора-Ойниса Абдурахмонова-Тошпулатова, старший продавец-консультант, примите поставку оправ после обеда.", 60 * 6, { ment: ["gul"] });
  add("d-p1", "owner", "@Продавец Яшнабад 2 и @Продавец Яшнабад — график на неделю в заданиях.", 60 * 5, { ment: ["y2", "y1"] });
  // Сергели: упоминание владельца старше 50 сообщений и ещё одно свежее (переход к первому — через страницу вокруг него)
  const s0 = add("d-p2", "Камила", "@Владелец, в Сергели закончились салфетки для линз — заказать?", 60 * 20, { ment: ["owner"] });
  for (let i = 0; i < 56; i++) add("d-p2", i % 2 ? "Бехзод" : "Камила", `Чек ${101 + i}: оправа и линзы, оплата ${i % 3 ? "наличными" : "картой"}.`, 60 * 20 - 5 - i * 15);
  add("d-p2", "Бехзод", "@Владелец, касса за день сошлась.", 30, { ment: ["owner"] });
  // C1
  add("d-p3", "Бехзод", "Нет ключа от шкафа с линзами, оставили на прошлой смене.", 400);
  add("d-p3", "owner", "Ключ у Камилы, она будет в 14:00.", 380);
  // личные
  add("d-dm-me", "owner", "Проверьте, пожалуйста, остаток линз и напишите мне.", 200);
  add("d-dm-me", "me", "Хорошо, посмотрю сегодня до обеда.", 180);
  add("d-dm-1", "owner", "Лола, как прошла смена?", 600);
  add("d-dm-1", "Лола Алиева", "Всё спокойно, выручка средняя.", 590);
  // прочитано: у сотрудника в общей — два непрочитанных, у владельца — одно в Премиуме
  const last = (t: string) => Math.max(0, ...s.msgs.filter((m) => m.thread === t).map((m) => m.id));
  s.threads.forEach((t) => { s.reads.staff[t.id] = last(t.id); s.reads.admin[t.id] = last(t.id); });
  s.reads.staff["d-all"] = m1 - 1;
  s.reads.admin["d-p2"] = s0 - 1;
  s.reads.staff["d-dm-me"] = last("d-dm-me") - 1;
  s.reads.admin["d-p0"] = last("d-p0") - 1;
  s.reads.admin["d-all"] = last("d-all") - 1;
  seeding = null;
  return s;
}
const S = () => (st ||= seed());

const inThread = (t: Store["threads"][number], p: (typeof PEOPLE)[number]) =>
  t.kind === "all" ? true : t.kind === "point" ? p.pts === "*" || p.pts.includes(t.point || "") : p.id === "owner" || p.id === t.dm?.peer || (p.id === "lola" && t.dm?.peer === "lola@example.invalid");
/** подписи участников беседы с номерами для одинаковых (нумерация до исключения себя, как на сервере) */
function roster(tid: string): { id: string; label: string }[] {
  const t = threadsAll().find((x) => x.id === tid); if (!t) return [];
  const seen = new Map<string, number>();
  return PEOPLE.filter((p) => inThread(t, p)).map((p) => {
    const base = t.kind === "dm" && p.id !== "owner" && t.dm?.label ? t.dm.label : p.label, n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return { id: p.id, label: n > 1 ? `${base} ${n}` : base };
  });
}
let seeding: Store | null = null;
function threadsAll() { return (seeding || S()).threads; }
function plabel(tid: string, id: string) { return roster(tid).find((x) => x.id === id)?.label || id; }
const meId = (a: Access) => (a.isAdmin ? "owner" : "me");

const who = (a: Access) => (a.isAdmin ? "admin" : "staff") as "admin" | "staff";
const isMine = (m: SMsg, a: Access) => (m.who === "owner" ? a.isAdmin : m.who === "me" ? !a.isAdmin : false);
const readPts = (a: Access) => myPoints(a, POINTS);
const visible = (t: Store["threads"][number], a: Access) => {
  if (a.isAdmin) return true;
  if (t.kind === "all") return true;
  if (t.kind === "point") return readPts(a).includes(t.point || "");
  return t.dm?.peer === "me";
};
const writable = (t: Store["threads"][number], a: Access) => a.isAdmin || t.kind === "all" || t.kind === "dm" || (t.kind === "point" && t.point === a.point);
const out = (m: SMsg, a: Access): Msg => {
  const mine = isMine(m, a), del = !!m.deleted_at;
  const { thread: _t, who: _w, touched: _x, client: _c, ...rest } = m; void _t; void _w; void _x; void _c;
  const { ment: _m, mall: _a, ...rest2 } = rest as SMsg; void _m; void _a;
  return { ...rest2, mentions: del ? [] : m.mentions || [], mentions_me: !del && !mine && (!!m.mall || !!m.ment?.includes(meId(a))), mine, author_label: mine ? "Вы" : m.author_label, body: del ? "" : m.body, photo_path: del ? null : m.photo_path, deleted_body: del && a.role === "owner" ? m.body : undefined,
    reply: m.reply ? (S().msgs.find((x) => x.id === m.reply!.id)?.deleted_at ? { ...m.reply, body: "", has_photo: false, deleted: true } : m.reply) : null };
};
const threadOut = (t: Store["threads"][number], a: Access): Thread => {
  const s = S(), ms = s.msgs.filter((m) => m.thread === t.id), l = ms.filter((m) => !m.deleted_at).at(-1), rd = s.reads[who(a)][t.id] ?? 0;
  const title = t.kind === "all" ? "Общая" : t.kind === "point" ? t.point || "Точка" : a.isAdmin ? t.dm?.label || "Сотрудник" : "Владелец";
  return { id: t.id, kind: t.kind, point: t.point, can_write: writable(t, a), peer_email: a.isAdmin && t.dm ? t.dm.peer : null, title, rev: s.rev,
    last: l ? { id: l.id, body: l.body, author_label: isMine(l, a) ? "Вы" : l.author_label, created_at: l.created_at, has_photo: !!l.photo_path } : null,
    unread: ms.filter((m) => m.id > rd && !isMine(m, a) && !m.deleted_at).length,
    ...(() => { const mm = ms.filter((m) => m.id > rd && !isMine(m, a) && !m.deleted_at && (m.mall || m.ment?.includes(meId(a)))); return { mentions_unread: mm.length, first_mention_id: mm[0]?.id ?? null }; })() };
};
const threadsOf = (a: Access): Thread[] => S().threads.filter((t) => visible(t, a)).map((t) => threadOut(t, a)).sort((x, y) => (y.last?.created_at || "").localeCompare(x.last?.created_at || ""));
const unread = (a: Access) => threadsOf(a).reduce((n, t) => n + t.unread, 0);
const mentions = (a: Access) => threadsOf(a).reduce((n, t) => n + (t.mentions_unread || 0), 0);
const wait = <T,>(v: T) => Promise.resolve(v);
const need = (t: Store["threads"][number] | null | undefined, a: Access, write = false) => { if (!t || !visible(t, a) || (write && !writable(t, a))) throw Object.assign(new Error("Нет доступа к этой беседе"), { code: "42501" }); return t; };

export const demoApi = (a: Access) => ({
  threads: () => wait(threadsOf(a)),
  unread: () => wait({ total: unread(a), mentions: mentions(a) }),
  members: (thread: string): Promise<Member[]> => {
    const t = need(S().threads.find((x) => x.id === thread), a, true);
    const l = roster(t.id).filter((p) => p.id !== meId(a)).map((p) => ({ key: hk(p.id + "|" + t.id), label: p.label, o: p.id === "owner" ? 0 : 1 }))
      .sort((x, y) => x.o - y.o || x.label.localeCompare(y.label, "ru")).map(({ key, label }) => ({ key, label }));
    return wait(a.isAdmin && t.kind !== "dm" ? [{ key: ALL_KEY, label: "Все" }, ...l] : l);
  },
  poll: (p: { thread: string | null; after: number | null; rev: number | null }): Promise<PollOut> => {
    const s = S(), t = p.thread ? s.threads.find((x) => x.id === p.thread) : null;
    if (p.thread) need(t, a);
    const ms = t ? s.msgs.filter((m) => m.thread === t.id) : [];
    return wait({ threads: threadsOf(a), unread: unread(a), mentions: mentions(a), rev: t ? s.rev : null,
      messages: ms.filter((m) => p.after != null && m.id > p.after).map((m) => out(m, a)), changed: ms.filter((m) => p.rev != null && m.touched > p.rev).map((m) => out(m, a)),
      pins: ms.filter((m) => m.pinned && !m.deleted_at).slice(-10).map((m) => out(m, a)) });
  },
  messages: (p: { thread: string; before?: number | null; around?: number | null; limit?: number }): Promise<Msg[]> => {
    const s = S(), t = need(s.threads.find((x) => x.id === p.thread), a), all = s.msgs.filter((m) => m.thread === t.id), lim = Math.min(100, p.limit || 50);
    let page: SMsg[];
    if (p.around != null) { const i = Math.max(0, all.findIndex((m) => m.id === p.around)); page = all.slice(Math.max(0, i - Math.floor(lim / 2)), i + Math.ceil(lim / 2)); }
    else { const base = p.before != null ? all.filter((m) => m.id < p.before!) : all; page = base.slice(-lim); }
    return wait(page.map((m) => out(m, a)));
  },
  send: (p: { thread: string | null; body: string; photo?: string | null; reply?: number | null; peer?: string | null; clientId: string; mentions?: string[] | null }) => {
    const s = S(); let t = p.thread ? s.threads.find((x) => x.id === p.thread) : undefined;
    if (!t && p.thread == null) {
      if (a.isAdmin) { const pe = p.peer || "x"; t = s.threads.find((x) => x.dm?.peer === pe) || (s.threads.push({ id: "d-dm-" + pe, kind: "dm", point: null, dm: { id: "d-dm-" + pe, owner: true, peer: pe, label: pe.split("@")[0], point: "" } }), s.threads.at(-1)); }
      else t = s.threads.find((x) => x.id === "d-dm-me");
    }
    need(t, a, true);
    const dup = s.msgs.find((m) => m.thread === t!.id && m.client === p.clientId && isMine(m, a)); if (dup) return wait({ id: dup.id, thread_id: t!.id });
    if (!p.body.trim() && !p.photo) throw new Error("Пустое сообщение");
    if (p.body.length > 4000) throw new Error("Не больше 4000 знаков");
    const reply = p.reply ? s.msgs.find((m) => m.id === p.reply && m.thread === t!.id && !m.deleted_at) : null;
    if (p.reply && !reply) throw new Error("Нельзя ответить на удалённое сообщение");
    const me = a.isAdmin ? "owner" : "me", want = [...new Set(p.mentions || [])];
    if (want.length > 20) throw new Error("Не больше 20 упоминаний в сообщении");
    let mall = false;
    if (want.includes(ALL_KEY)) {
      if (!a.isAdmin) throw Object.assign(new Error("Упомянуть всех может только владелец или админ"), { code: "42501" });
      if (t!.kind === "dm") throw new Error("В личной беседе нельзя упомянуть всех");
      mall = findMentions(p.body, [{ key: ALL_KEY, label: "Все" }]).length > 0;
    }
    const cand = roster(t!.id).filter((x) => x.id !== me).map((x) => ({ key: hk(x.id + "|" + t!.id), label: x.label, id: x.id })).filter((x) => want.includes(x.key));
    const hit = new Set(findMentions(p.body, cand)), ment = cand.filter((x) => hit.has(x.key));
    s.msgs.push({ id: ++s.seq, thread: t!.id, who: me, client: p.clientId, ment: ment.map((x) => x.id), mall,
      mentions: [...(mall ? [{ key: ALL_KEY, label: "Все" }] : []), ...ment.map(({ key, label }) => ({ key, label }))], author_label: me === "owner" ? "Владелец" : "Продавец " + (a.point || ""), mine: true, body: p.body.trim(), photo_path: p.photo || null,
      reply: reply ? { id: reply.id, author_label: reply.author_label, body: preview(reply.body, !!reply.photo_path, 120), has_photo: !!reply.photo_path } : null, pinned: false, edited_at: null, deleted_at: null, created_at: new Date().toISOString(), touched: 0 });
    return wait({ id: s.seq, thread_id: t!.id });
  },
  edit: (id: number, body: string) => {
    const m = S().msgs.find((x) => x.id === id);
    if (!m || !isMine(m, a) || m.deleted_at) throw new Error("Нет доступа к этой беседе");
    if (Date.now() - +new Date(m.created_at) > 15 * 60_000) throw new Error("Можно править только 15 минут");
    m.body = body.trim(); m.edited_at = new Date().toISOString(); m.touched = ++S().rev; return wait(true);
  },
  del: (id: number) => {
    const m = S().msgs.find((x) => x.id === id);
    if (!m || !(a.isAdmin || isMine(m, a))) throw new Error("Нет доступа к этой беседе");
    const pp = m.photo_path; m.deleted_at = new Date().toISOString(); m.pinned = false; m.touched = ++S().rev; return wait({ photo_path: pp });
  },
  pin: (id: number, on: boolean) => {
    const s = S(), m = s.msgs.find((x) => x.id === id);
    if (!a.isAdmin || !m) throw new Error("Закреплять может только владелец");
    if (on && s.msgs.filter((x) => x.thread === m.thread && x.pinned).length >= 10) throw new Error("Не больше 10 закреплённых");
    m.pinned = on; m.touched = ++s.rev; return wait(true);
  },
  read: (thread: string, last: number) => { const s = S(), mx = Math.max(0, ...s.msgs.filter((m) => m.thread === thread).map((m) => m.id)); s.reads[who(a)][thread] = Math.max(s.reads[who(a)][thread] || 0, Math.min(last, mx)); return wait(true); },
  people: (): Promise<Person[]> => wait([
    { email: "madina@example.invalid", label: "Мадина Саидова", point: "Премиум", role: "seller", active: true },
    { email: "lola@example.invalid", label: "Лола Алиева", point: "Яшнабад", role: "seller", active: true },
    { email: "behzod@example.invalid", label: "Бехзод Мирзаев", point: "Сергели", role: "cashier", active: true },
  ]),
  openDm: (peer: string | null) => { const s = S(); let t = a.isAdmin ? s.threads.find((x) => x.dm?.peer === peer) : s.threads.find((x) => x.id === "d-dm-me"); if (!t) { const pe = peer || "x"; s.threads.push({ id: "d-dm-" + pe, kind: "dm", point: null, dm: { id: "d-dm-" + pe, owner: true, peer: pe, label: pe.split("@")[0], point: "" } }); t = s.threads.at(-1)!; } return wait({ id: t.id }); },
  trash: () => wait({ paths: ["chat/old/1.jpg", "chat/old/2.jpg"], orphans: [] as string[] }),
  trashDone: () => wait(true),
});
/** картинка-заливка вместо фото в демо */
export const demoPhoto = (path: string) => {
  const h = [...path].reduce((x, c) => (x * 31 + c.charCodeAt(0)) % 360, 7);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},55%,62%)"/><stop offset="1" stop-color="hsl(${(h + 60) % 360},60%,40%)"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><circle cx="220" cy="240" r="70" fill="none" stroke="#fff" stroke-width="12" opacity=".85"/><circle cx="420" cy="240" r="70" fill="none" stroke="#fff" stroke-width="12" opacity=".85"/><path d="M290 240h60" stroke="#fff" stroke-width="12" opacity=".85"/></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
};
