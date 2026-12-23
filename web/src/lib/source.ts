// Источник данных: настоящая база Supabase или демо в памяти (адрес с ?demo).
// Пишем в те же документы docs, что и рабочий сайт, — обе версии видят одни данные.
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import type { BankDay, BcDoc, CashRec, Data, Entry, PayItem, PayMark, Sale, Template } from "./types";
import { readClosed } from "./closed";

const URL = "https://qvblxhyftwivkzxucfak.supabase.co";
const KEY = "sb_publishable_-ceoJkpmAZ7Y8osbPHaOlg_3nqUsdB7"; // публичный ключ, доступ даёт только вход

export type Row = { col: string; id: string; data: Record<string, unknown> };
export const isDemo = typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");

// демо с ограниченной ролью: ?demo&role=seller&point=C1 (без role — владелец); точки просмотра — &view=Премиум,Яшнабад
const qs = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
export const demoRole = isDemo ? qs?.get("role") || null : null;
export const demoPoint = isDemo ? qs?.get("point") || null : null;
/** демо продавца с KPI: &email=seller2@example.com — чья связка «me»; без него — первый продавец основной точки */
export const demoEmail = isDemo ? qs?.get("email") || null : null;
export const demoView = isDemo ? (qs?.get("view") || "").split(",").map((x) => x.trim()).filter(Boolean) : [];
// ограниченная роль (не владелец и не админ): документы читаем одним вызовом role_docs_all, realtime не подписываем
let limited = false;
/** кто вошёл (для демо ограниченной роли: точка, точки просмотра и права — как их видит сервер в role_docs) */
export type LimWho = { point: string | null; view: string[]; perms: Record<string, boolean> };
let limWho: LimWho = { point: null, view: [], perms: {} };
export const setLimited = (v: boolean, who?: LimWho) => { limited = v; if (who) limWho = who; };

let sb: SupabaseClient | null = null;
const AUTH_KEY = "kassa-web-auth";
/** переход с прежнего сайта (тот же адрес): вход сотрудника переезжает под новый ключ, пароль заново вводить не нужно.
 *  Именно переезд, а не копия: иначе после «Выйти» прежняя запись вернула бы вход при следующем открытии.
 *  Если есть обе записи — остаётся более свежая (по сроку токена); битая прежняя запись просто убирается. */
function carrySession() {
  try {
    if (isDemo) return;
    const old = `sb-${URL.replace(/^https?:\/\//, "").split(".")[0]}-auth-token`, v = localStorage.getItem(old);
    if (!v) return;
    const exp = (s: string | null) => { try { return Number(JSON.parse(s || "null")?.expires_at) || 0; } catch { return 0; } };
    if (exp(v) > exp(localStorage.getItem(AUTH_KEY))) localStorage.setItem(AUTH_KEY, v);
    localStorage.removeItem(old);
  } catch { /* нет хранилища */ }
}
export const client = () => (sb ??= (carrySession(), createClient(URL, KEY, { auth: { persistSession: true, storageKey: AUTH_KEY } })));


/** демо: одна точка закрыта 10 дней назад (выдуманная дата от «сегодня»), чтобы ?demo показывал закрытие.
 *  Только здесь, не в demoRows(): сверки берут demoRows() и должны видеть данные без закрытия. */
function demoClosed(rows: Row[]): Row[] {
  const day = new Date(Date.now() + 5 * 3600e3 - 10 * 864e5).toISOString().slice(0, 10);
  return rows.map((r) => (r.col === "settings" && r.id === "sales" ? { ...r, data: { ...r.data, closed: { "Яшнабад": day } } } : r));
}

async function loadRows(): Promise<Row[]> {
  if (isDemo) { const all = demoClosed((await import("./demoAll")).demoAll()); return limited ? limitRows(all, limWho) : all; } // только в браузере (Vite)
  const c = client(), out: Row[] = [], N = 1000;
  if (limited) { const { data, error } = await c.rpc("role_docs_all"); if (error) throw error; return Array.isArray(data) ? (data as Row[]) : []; }
  for (let from = 0; ; from += N) {
    // все документы, как на рабочем сайте: каждый раздел берёт свои коллекции из Data.rows
    const { data, error } = await c.from("docs").select("col,id,data").order("col").order("id").range(from, from + N - 1);
    if (error) throw error; out.push(...(data as Row[])); if (data.length < N) break;
  }
  return out;
}

/** план точек роли (как role_docs): total = сумма планов точек, доли = план точки / сумма × 100 (каждая точка, и с нулём);
 *  без безубыточности (be), продавцов и бонусов. Тем же правилом сайт сужает план до выбранных точек (lib/points.ts).
 *  План точки округляется до сума: доля вида 1/3 даёт total × доля / 100 с хвостом ~1e-8, а для одной точки
 *  (доля 100) итог тогда ровно равен плану точки у владельца. */
export function planForPoints(data: Record<string, unknown>, pts: string[]) {
  const raw = data as { off?: number[]; months?: Record<string, { total?: number; shares?: Record<string, number> }> }, months: Record<string, unknown> = {};
  Object.entries(raw.months || {}).forEach(([m, v]) => {
    if (!v || typeof v !== "object") return;
    const per = pts.map((p) => Math.round(((+(v.total as number) || 0) * (+(v.shares?.[p] as number) || 0)) / 100)), t = per.reduce((a, b) => a + b, 0);
    months[m] = { total: t, shares: Object.fromEntries(pts.map((p, i) => [p, t ? (per[i] / t) * 100 : 0])) };
  });
  return raw.off !== undefined ? { off: raw.off, months } : { months };
}

/** KPI продавцов для роли (как role_docs): шкала, надбавка, режимы и графики только точек роли; me — своя связка
 *  (по почте входа, без почты, строки зарплаты и Face ID), peers — коллеги на точках роли (только sid и периоды на этих точках).
 *  Битый документ — пустые поля, без ошибки. email = null (демо) — me = первый продавец с основной точкой main. */
export function kpiForPoints(data: unknown, pts: string[], email: string | null, main?: string | null) {
  const o = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const j = o(data), arr = (v: unknown) => (Array.isArray(v) ? v : []), pick = (v: unknown) => Object.fromEntries(Object.entries(o(v)).filter(([k]) => pts.includes(k)));
  const sellers = arr(j.sellers).filter((v) => v && typeof v === "object" && !Array.isArray(v)) as Record<string, unknown>[];
  const em = (v: Record<string, unknown>) => String(v.email ?? "").trim().toLowerCase();
  const per = (e: Record<string, unknown>) => ({ point: e.point ?? null, from: e.from ?? null, to: e.to ?? null });
  const meRow = email ? sellers.find((v) => em(v) === email.trim().toLowerCase()) : sellers.find((v) => v.point === main);
  const extraOf = (v: Record<string, unknown>, only: boolean) => arr(v.extra).filter((e) => e && typeof e === "object" && !Array.isArray(e) && (!only || pts.includes((e as Record<string, unknown>).point as string))).map((e) => per(e as Record<string, unknown>));
  const peers = sellers.filter((v) => v !== meRow && (pts.includes(v.point as string) || extraOf(v, true).length))
    .map((v) => { const own = pts.includes(v.point as string); return { sid: v.sid ?? null, point: own ? v.point : null, from: own ? v.from ?? null : null, to: own ? v.to ?? null : null, extra: extraOf(v, true) }; });
  return {
    scale: Array.isArray(j.scale) ? j.scale : [], planBonus: j.planBonus ?? null, points: pick(j.points), shifts: pick(j.shifts),
    me: meRow ? { sid: meRow.sid ?? null, ...per(meRow), extra: extraOf(meRow, false) } : null, peers, updatedAt: j.updatedAt ?? null,
  };
}

// что видит ограниченная роль в демо — те же правила, что role_docs на сервере: продажи точек роли без себестоимости и фото
// (у точек просмотра ещё без автора by), расходы дня точек роли при exp_view (записи Billz bzx_* — только основной точки),
// шаблоны расхода основной точки, план суммой по точкам роли, настройки продаж без плана, памятка по проблемам (право tasks),
// KPI продавцов урезанный (право sales_view, kpiForPoints)
export function limitRows(rows: Row[], who: LimWho): Row[] {
  const main = who.point, pts = [main, ...who.view].filter((x, i, a): x is string => !!x && a.indexOf(x) === i), on = (k: string) => !!who.perms[k];
  const strip = (d: Record<string, unknown>, keys: string[]) => { const o = { ...d }; keys.forEach((k) => delete o[k]); return o; };
  const out: Row[] = [];
  for (const r of rows) {
    if (r.col === "settings" && r.id === "sales") out.push({ ...r, data: strip(r.data, ["plan"]) });
    else if (r.col === "sales" && on("sales_view") && pts.includes(r.data.point as string))
      out.push({ ...r, data: strip(r.data, r.data.point === main ? ["cost", "costEst", "costSrc", "photo"] : ["cost", "costEst", "costSrc", "photo", "by"]) });
    else if (r.col === "entries" && on("exp_view") && r.data.type === "exp" && r.data.source === "day" && !(r.id.startsWith("bzx") && r.data.branch !== main) && pts.includes(r.data.branch as string))
      out.push({ ...r, data: r.data.branch === main ? r.data : strip(r.data, ["by"]) });
    else if (r.col === "settings" && r.id === "sellerTpl" && on("exp_add") && main) out.push({ ...r, data: { [main]: (r.data as Record<string, unknown>)[main] || [] } });
    else if (r.col === "settings" && r.id === "plan" && on("plan_view") && pts.length) out.push({ ...r, data: planForPoints(r.data, pts) });
    else if (r.col === "settings" && r.id === "problem_types" && on("tasks")) out.push(r); // памятка по проблемам — всем с «Заданиями»
    else if (r.col === "settings" && r.id === "kpi" && on("sales_view") && pts.length) out.push({ ...r, data: kpiForPoints(r.data, pts, demoEmail, main) }); // KPI: только свои цифры
  }
  return out;
}

export function toData(rows: Row[]): Data {
  const d: Data = { rows: {}, cash: null, cashlog: [], templates: [], bc: [], items: {}, marks: {}, sales: [], entries: [], report: {}, points: ["Премиум", "Яшнабад", "Сергели", "C1"], closed: {} };
  // одна запись на col+id (последняя побеждает) — как в базе и на рабочем сайте
  const uniq = new Map<string, Row>(); rows.forEach((r) => uniq.set(r.col + "/" + r.id, r));
  for (const r of uniq.values()) {
    const x = r.data as never;
    (d.rows[r.col] ||= {})[r.id] = r.data;
    if (r.col === "payments") d.items[r.id] = { ...(x as PayItem), id: r.id };
    else if (r.col === "paymarks") d.marks[r.id] = x as PayMark;
    else if (r.col === "sales") d.sales.push({ ...(x as Sale), id: r.id });
    else if (r.col === "entries") d.entries.push({ ...(x as Entry), id: r.id });
    else if (r.col === "report" && /^\d{4}-\d\d-\d\d$/.test(r.id)) d.report[r.id] = { ...(x as BankDay), id: r.id };
    else if (r.col === "cash" && r.id === "current") d.cash = x as Data["cash"];
    else if (r.col === "cashlog") d.cashlog.push(x as CashRec);
    else if (r.col === "templates") d.templates.push({ ...(x as Template), id: r.id });
    else if (r.col === "bc") d.bc.push({ ...(x as BcDoc), id: r.id });
    else if (r.col === "settings" && r.id === "sales") { const p = (x as { points?: string[] }).points; if (Array.isArray(p) && p.length) d.points = p; d.closed = readClosed((x as { closed?: unknown }).closed); }
  }
  return d;
}

// демо: таблица в памяти
let mem: Row[] | null = null;
const listeners = new Set<() => void>();
const memRows = async () => (mem ??= await loadRows());

export async function loadData(): Promise<Data> { return toData(isDemo ? await memRows() : await loadRows()); }

/** один документ прямо из базы (не из памяти экрана): перед записью документа, который правят и другие, — чтобы не затереть их изменения */
export async function readDoc(col: string, id: string): Promise<unknown> {
  if (isDemo) return (await memRows()).find((r) => r.col === col && r.id === id)?.data ?? null;
  const { data, error } = await client().from("docs").select("data").eq("col", col).eq("id", id).limit(1);
  if (error) throw error;
  return data?.[0]?.data ?? null;
}

// ошибка серверной функции: текст сообщения (на русском) как есть, без кода и подсказок
async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw new Error(error.message || "Не удалось сохранить");
  return data;
}
const NO_WRITE = "Только просмотр: эту запись может менять владелец";

export async function setDoc(col: string, id: string, data: object) {
  const clean = JSON.parse(JSON.stringify(data));
  if (isDemo) { const m = await memRows(); const i = m.findIndex((r) => r.col === col && r.id === id); const row = { col, id, data: clean }; if (i >= 0) m[i] = row; else m.push(row); listeners.forEach((f) => f()); return; }
  // ограниченная роль: прямую запись в docs RLS запрещает — только серверные функции (как на рабочем сайте)
  if (limited) {
    if (col === "sales") { await rpc("cashier_put_sale", { p_id: id, p_data: clean }); return; }
    if (col === "entries") { await rpc("cashier_put_entry", { p_id: id, p_data: clean }); return; }
    throw new Error(NO_WRITE);
  }
  const { error } = await client().from("docs").upsert({ col, id, data: clean }); if (error) throw error;
}
export async function delDoc(col: string, id: string) {
  if (isDemo) { const m = await memRows(); const i = m.findIndex((r) => r.col === col && r.id === id); if (i >= 0) m.splice(i, 1); listeners.forEach((f) => f()); return; }
  if (limited) {
    if (col === "sales") { await rpc("cashier_del_sale", { p_id: id }); return; }
    if (col === "entries") { await rpc("cashier_del_entry", { p_id: id }); return; }
    throw new Error(NO_WRITE);
  }
  const { error } = await client().from("docs").delete().eq("col", col).eq("id", id); if (error) throw error;
}
/** продавец с правом exp_add без exp_edit: расход своей точки через seller_add_expense; возвращает id записи */
export async function addExpenseLimited(name: string, amount: number, date: string): Promise<string> {
  if (isDemo) {
    const pt = demoPoint || "Премиум", id = "e" + date.slice(5).replace("-", "") + "s" + Math.random().toString(36).slice(2, 10);
    await setDoc("entries", id, { type: "exp", cat: "op", branch: pt, name: `${pt} за ${name.charAt(0).toLowerCase()}${name.slice(1)}`, amount, date, source: "day", createdAt: Date.now() });
    return id;
  }
  return String(await rpc("seller_add_expense", { p_name: name, p_amount: amount, p_date: date }));
}
/** ограниченная ли роль (после входа) */
export const isLimited = () => limited;

let chSeq = 0; // у каждой подписки своё имя канала: StrictMode на localhost подписывает дважды, а removeChannel не мгновенный
/** живые обновления: изменения с рабочего сайта и других устройств */
export function subscribe(onChange: () => void): () => void {
  if (isDemo) { listeners.add(onChange); return () => listeners.delete(onChange); }
  if (limited) return () => {};
  const c = client();
  const ch = c.channel("kassa-web-live-" + ++chSeq).on("postgres_changes", { event: "*", schema: "public", table: "docs" }, (p) => {
    const col = ((p.new as Row)?.col || (p.old as Row)?.col) as string | undefined;
    if (col !== undefined) onChange();
  }).subscribe();
  return () => { c.removeChannel(ch); };
}

/** таблицы Billz (bz_check, bz_stock, bz_product, bz_transfer, billz_log): запрос с фильтрами; в демо — данные раздела или пусто */
const demoTables: Record<string, Record<string, unknown>[]> = {};
export function setDemoTable(table: string, rows: Record<string, unknown>[]) { demoTables[table] = rows; }
export async function bzSelect<T = Record<string, unknown>>(table: string, build?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (isDemo) return (demoTables[table] || []) as T[];
  const out: T[] = [], N = 1000;
  for (let from = 0; ; from += N) {
    let q = client().from(table).select("*"); if (build) q = build(q);
    const { data, error } = await q.range(from, from + N - 1); if (error) throw error; out.push(...(data as T[])); if (data.length < N) break;
  }
  return out;
}

// вход
export async function getSession(): Promise<Session | null> { if (isDemo) return { user: { email: "demo@saif-optics" } } as unknown as Session; return (await client().auth.getSession()).data.session; }
export async function signIn(email: string, password: string) { const { error } = await client().auth.signInWithPassword({ email, password }); if (error) throw error; }
/** личное на устройстве: черновик чата «Офиса» не должен пережить выход из аккаунта */
const wipeLocal = () => { try { localStorage.removeItem("kassa-web.office.draft"); } catch { /* нет хранилища */ } };
export async function signOut() { wipeLocal(); if (!isDemo) await client().auth.signOut(); }
/** выйти на всех устройствах, включая это (после — обычный выход на экран входа); в демо ничего не делает */
export async function signOutEverywhere() { wipeLocal(); if (isDemo) return; const { error } = await client().auth.signOut({ scope: "global" }); if (error) throw error; }
/** погасить все сеансы чужой учётной записи (RPC admin_kill_sessions, права проверяет сервер); возвращает число сеансов, в демо — 1 */
export async function killSessions(email: string): Promise<number> {
  if (isDemo) return 1;
  const { data, error } = await client().rpc("admin_kill_sessions", { p_email: email });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}
export function onAuth(cb: (s: Session | null) => void) { if (isDemo) return () => {}; const { data } = client().auth.onAuthStateChange((_e, s) => cb(s)); return () => data.subscription.unsubscribe(); }
