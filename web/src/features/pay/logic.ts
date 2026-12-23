// Расчёты раздела «Платежи» — перенос один в один из dev/pay/pay.js рабочего сайта.
// Чистые функции: на вход данные и «сегодня», на выход строки месяца и долги.
import type { Data, PayItem, PayMark } from "../../lib/types";
import { kpiRow, type KpiRowInfo } from "./kpiLogic";
import { masterRow, type MasterRowInfo } from "./masterLogic";

export const MN = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
export const MNg = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
export const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
export const CATS: Record<string, string> = { credit: "Кредит", rent: "Аренда", tax: "Налоги", salary: "Зарплаты", service: "Сервисы", utility: "Коммунальные", debt: "Долги", other: "Прочее" };
export const SRC: Record<string, string> = { bank: "Р/с", cash: "Касса", founder: "Учредитель" };
export const KINDS: [PayItem["kind"], string][] = [["fixed", "Постоянный"], ["plan", "Разовый"], ["debt", "Долг"]];

export const todayTash = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
export const addM = (m: string, n: number) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
export const dim = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
export const dDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
export const wd = (d: string) => WD[new Date(d + "T12:00:00Z").getUTCDay()];
export const dLong = (d: string) => +d.slice(8) + " " + MNg[+d.slice(5, 7) - 1];
export const mName = (m: string) => MN[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
export const fmt = (n: number) => (n < 0 ? "−" : "") + Math.round(Math.abs(+n || 0)).toLocaleString("ru-RU").replace(/[\s  ,]/g, " ");
/** та же сумма, но разряды не отрываются при переносе строки («760 000» не делится на «760» и «000») */
export const fmtNb = (n: number) => fmt(n).replace(/ /g, "\u00a0");
export const num = (v: unknown): number | null => { if (v == null) return null; const t = String(v).replace(/[\s  ]/g, "").replace(/[−–]/g, "-").replace(/,/g, ".").replace(/[^\d.-]/g, ""); if (!t || t === "-") return null; const x = parseFloat(t); return isFinite(x) ? x : null; };
export const pl = (n: number, a: string, b: string, c: string) => { n = Math.abs(n) % 100; const d = n % 10; return n > 10 && n < 20 ? c : d === 1 ? a : d >= 2 && d <= 4 ? b : c; };

export type Status = "ok" | "part" | "late" | "today" | "soon";
/** adj — сумма надбавок (+) и штрафов (−) месяца; есть только если они заданы */
/** noKpi — сумма месяца без KPI и работы мастера (только у строк с такими слоями): её показывает и сохраняет поле «Сумма на месяц» */
export interface Amount { a: number; est?: boolean; base?: number; usd?: number; own?: boolean; adj?: number; noKpi?: number }
export interface Hit { d: string; n: string; a: number; f: string }
/** kpi — слой KPI продавца (только у строк зарплаты с привязанным продавцом или зафиксированным KPI месяца): am.a уже включает lens + planBonus.
 *  master — слой «работа мастера» (строка получателя из settings/master или с фиксацией): am.a включает и его sum.
 *  notDue — часть остатка, срок которой ещё не наступил: работа мастера идущего месяца копится до его конца и просрочкой не считается */
export interface MonthRow { it: PayItem; due: string; am: Amount; hits: Hit[]; mk: PayMark | null; auto: number; man: number; paid: number; left: number; st: Status; kpi?: KpiRowInfo; master?: MasterRowInfo; notDue?: number }

export const isOn = (it: PayItem) => it.on !== false;
export const inRange = (it: PayItem, M: string) => (!it.from || M >= it.from) && (!it.to || M <= it.to);
export const list = (d: Data) => Object.values(d.items).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
export const markOf = (d: Data, it: PayItem, M: string) => d.marks[it.id + "_" + M] || null;

/** безнал месяца по Кассе — база налога с оборота (наличные не облагаются) */
export function cashless(d: Data, M: string) {
  let t = 0;
  for (const s of d.sales) {
    if (!s.date || !s.date.startsWith(M)) continue;
    if (s.pay === "Смешанная" && s.pays && typeof s.pays === "object") Object.entries(s.pays).forEach(([k, v]) => { if (k !== "Наличные") t += +v || 0; });
    else if (s.pay && s.pay !== "Наличные") t += +s.sum || 0;
  }
  return t;
}
const rateOf = (it: PayItem) => +(it.rate || 0);
export function baseAmount(d: Data, it: PayItem, M: string): Amount {
  if (it.auto === "tax") { const base = cashless(d, addM(M, -1)); return { a: Math.round(base * (+(it.pct || 0)) / 100), est: true, base }; }
  if (+(it.usd || 0) > 0) return { a: Math.round(+(it.usd || 0) * rateOf(it)), usd: +(it.usd || 0) };
  return { a: Math.round(+(it.amount || 0)) };
}
/** сумма надбавок и штрафов месяца (штраф — со знаком минус) */
export const adjSum = (mk: PayMark | null | undefined) => Math.round((mk?.adj || []).reduce((s, x) => s + (+x.a || 0), 0));
/** сумма за месяц: своя сумма на месяц важнее общей; иначе базовая + надбавки − штрафы, не ниже 0 */
export function amountOf(d: Data, it: PayItem, M: string): Amount {
  const b = baseAmount(d, it, M), mk = markOf(d, it, M);
  if (mk && mk.plan != null) return { ...b, a: Math.round(+mk.plan || 0), own: true, est: false };
  if (mk && mk.adj && mk.adj.length) { const adj = adjSum(mk); return { ...b, a: Math.max(0, b.a + adj), adj }; }
  return b;
}
export function dueOf(it: PayItem, M: string): string | null {
  if (!isOn(it)) return null;
  if (it.kind === "plan") return it.date && it.date.startsWith(M) ? it.date : null;
  if (!inRange(it, M)) return null;
  if (it.kind === "debt" && !(+(it.amount || 0) > 0 || +(it.usd || 0) > 0)) return null;
  if (it.freq === "year" && +(it.mon || 0) !== +M.slice(5, 7)) return null;
  const day = Math.min(Math.max(1, +(it.day || 1)), dim(M));
  return M + "-" + String(day).padStart(2, "0");
}
export const words = (it: PayItem) => String(it.match || "").split(/[,;|]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
/** подходит ли название под слова поиска платежа (слово с минусом исключает); null — слов для поиска нет */
export function matcher(it: PayItem): ((name: string) => boolean) | null {
  const all = words(it), w = all.filter((x) => x[0] !== "-"), no = all.filter((x) => x[0] === "-").map((x) => x.slice(1).trim()).filter(Boolean);
  if (!w.length) return null;
  return (n: string) => { n = String(n || "").toLowerCase(); return w.some((x) => n.includes(x)) && !no.some((x) => n.includes(x)); };
}
/** где нашлась оплата: выписка р/с и расходы Кассы месяца (слово с минусом исключает) */
export function hitsOf(d: Data, it: PayItem, M: string): Hit[] {
  const has = matcher(it); if (!has) return [];
  const out: Hit[] = [];
  if (it.src !== "cash") Object.keys(d.report).forEach((day) => { if (!day.startsWith(M)) return; (d.report[day].bank || []).forEach((b) => { if (has(b.n)) out.push({ d: day, n: b.n, a: +b.a || 0, f: "р/с" }); }); });
  if (it.src !== "bank") d.entries.forEach((e) => {
    if (e.type !== "exp" || e.kind === "bc" || !e.date || !e.date.startsWith(M)) return; if (!has(e.name)) return;
    out.push({ d: e.date, n: e.name, a: typeof e.fact === "number" ? e.fact : +(e.amount || 0), f: e.fund === "reserve" ? "резерв" : "касса" });
  });
  return out.sort((a, b) => a.d.localeCompare(b.d));
}
export function row(d: Data, it: PayItem, M: string, T = todayTash()): MonthRow | null {
  const due = dueOf(it, M); if (!due) return null;
  const am0 = amountOf(d, it, M), hits = hitsOf(d, it, M), mk = markOf(d, it, M);
  // KPI продавца — отдельный слой поверх суммы месяца (amountOf не меняется): начислено = прежняя сумма + линзы + надбавка за план
  const kpi = it.cat === "salary" ? kpiRow(d, it.id, M, mk, T) : null;
  // работа мастера — такой же слой (masterLogic.ts); оба складываются один раз, noKpi — сумма без обоих.
  // Ниже нуля строка не опускается (возвратов больше, чем оклад), а в P&L минус остаётся как есть — см. masterByPoint
  const master = it.cat === "salary" ? masterRow(d, it.id, M, mk, T) : null;
  const am = kpi || master ? { ...am0, a: Math.max(0, am0.a + (kpi ? kpi.lens + kpi.planBonus : 0) + (master ? master.sum : 0)), noKpi: am0.a } : am0;
  const auto = hits.reduce((s, h) => s + h.a, 0), man = mk && mk.amount != null ? +mk.amount || 0 : 0, paid = auto + man;
  const left = Math.max(0, am.a - paid), notDue = master && M === T.slice(0, 7) ? Math.min(left, Math.max(0, master.sum)) : 0;
  let st: Status;
  // допуск 2 % (курс, округление) — не для строк с работой мастера: иначе долг мастеру 50 000 спрятался бы под «Оплачено»
  if ((am.a > 0 && (master && master.sum ? left <= 0 : paid >= am.a * 0.98)) || (!am.a && paid > 0)) st = "ok"; else if (paid > 0) st = "part"; else if (due < T) st = notDue > 0 && left <= notDue ? "soon" : "late"; else if (due === T) st = "today"; else st = "soon";
  const r: MonthRow = { it, due, am, hits, mk, auto, man, paid, left, st };
  if (kpi) r.kpi = kpi;
  if (master) r.master = master;
  if (notDue > 0) r.notDue = notDue;
  return r;
}
/** сумма месяца для правки «Сумма на месяц»: без KPI и работы мастера (иначе они попали бы в свою сумму месяца и посчитались дважды) */
export const planVal = (r: MonthRow) => r.am.noKpi ?? r.am.a;
/** подпись к planVal: без чего сумма; "" — слоёв нет */
export const withoutTxt = (r: MonthRow) => (r.kpi && r.master ? "без KPI и работы мастера" : r.kpi ? "без KPI" : r.master ? "без работы мастера" : "");
/** остаток, срок которого уже наступил (для просрочки): без работы мастера, которая ещё копится в идущем месяце */
export const dueLeft = (r: MonthRow) => r.left - (r.notDue || 0);
/** у строки есть незафиксированное начисление месяца (KPI или работа мастера) */
export const canFreeze = (r: MonthRow) => !!((r.kpi?.live && !r.kpi.frozen) || (r.master?.live && !r.master.frozen));
/** фиксация месяца одной записью отметки: живые KPI и работа мастера. Уже зафиксированный слой не трогаем.
 *  only — «Обновить» в своём блоке: переписать живым расчётом один слой (KPI или работу мастера), второй не менять; null — фиксировать нечего */
export type FreezeLayer = "kpi" | "master";
export function freezePatch(r: MonthRow, at: number, only?: FreezeLayer): Pick<PayMark, "kpi" | "master"> | null {
  const k = r.kpi?.live, m = r.master?.live, p: Pick<PayMark, "kpi" | "master"> = {};
  if (k && (only ? only === "kpi" : !r.kpi!.frozen)) p.kpi = { lens: k.lens, planBonus: k.planBonus, pending: k.pending, at };
  if (m && (only ? only === "master" : !r.master!.frozen)) p.master = { sum: m.sum, pending: m.pending, by: m.by, items: m.items, at };
  return p.kpi || p.master ? p : null;
}
export const monthRows = (d: Data, M: string, T = todayTash()) => list(d).map((it) => row(d, it, M, T)).filter((r): r is MonthRow => !!r).sort((a, b) => a.due.localeCompare(b.due) || b.am.a - a.am.a);
/** сколько месяцев начислено по долгу, который копится: от from до min(текущий месяц по Ташкенту, to) включительно; from позже — 0 */
export function accrueMonths(it: PayItem, T = todayTash()) {
  if (!(+(it.accrue || 0) > 0) || !it.from) return 0;
  const cm = T.slice(0, 7), end = it.to && it.to < cm ? it.to : cm;
  if (it.from > end) return 0;
  return (+end.slice(0, 4) - +it.from.slice(0, 4)) * 12 + (+end.slice(5, 7) - +it.from.slice(5, 7)) + 1;
}
export function debtOf(d: Data, it: PayItem, T = todayTash()) {
  const acc = Math.round(+(it.accrue || 0)) > 0 ? Math.round(+(it.accrue || 0)) : 0;
  const base = +(it.totalUsd || 0) > 0 ? Math.round(+(it.totalUsd || 0) * (rateOf(it) || 0)) : +(it.total || 0);
  const total = acc ? base + acc * accrueMonths(it, T) : base;
  let paid = +(it.paid0 || 0); (it.pays || []).forEach((p) => (paid += +p.amount || 0));
  const first = it.from || "2026-01", last = T.slice(0, 7);
  for (let M = first; M <= last; M = addM(M, 1)) { hitsOf(d, it, M).forEach((h) => (paid += h.a)); const mk = markOf(d, it, M); if (mk && mk.amount != null) paid += +mk.amount || 0; }
  // долг с начислением — всегда с суммой (даже если пока 0), без начисления — как раньше
  return { total, paid, left: total || acc ? Math.max(0, total - paid) : null, pct: total ? Math.min(1, paid / total) : null };
}

/** имена групп кредиторов */
export const GROUPS: Record<string, string> = { founder: "Учредителю" };
export const groupName = (g: string) => GROUPS[g] || g;
export interface DebtLine { key: string; name: string; left: number; n: number; rate?: number }
/** «Должны всего»: остатки действующих долгов (kind debt) по кредиторам — группа одной строкой, без группы — по названию; долг без суммы не складывается */
/** of — свой расчёт остатка долга (по умолчанию debtOf; «Финансы» №67 подставляет остаток кредита по телу в долларах) */
export function debtTotals(d: Data, T = todayTash(), of: (it: PayItem) => ReturnType<typeof debtOf> = (it) => debtOf(d, it, T)) {
  let sum = 0, noSum = 0;
  const by = new Map<string, DebtLine>();
  for (const it of list(d)) {
    if (it.kind !== "debt" || !isOn(it)) continue;
    const x = of(it);
    if (x.left == null) { noSum++; continue; }
    sum += x.left;
    const key = it.group ? "g:" + it.group : "i:" + it.id, o = by.get(key) || { key, name: it.group ? groupName(it.group) : it.name, left: 0, n: 0 };
    o.left += x.left; o.n++;
    if (+(it.totalUsd || 0) > 0 && rateOf(it) > 0 && o.rate == null) o.rate = rateOf(it);
    by.set(key, o);
  }
  return { sum, noSum, lines: [...by.values()].filter((l) => l.left > 0).sort((a, b) => b.left - a.left) };
}

/** «Нужно до конца месяца» — только текущий месяц по Ташкенту: остаток неоплаченных строк (и просроченных в этом месяце) со счёта и из общей кассы.
 *  Не входят: источник «учредитель», платежи из наличных точки (local), долги без платежа в месяц (их нет в строках месяца).
 *  Просрочка прошлых месяцев — отдельно: до пяти месяцев назад (как переключатель месяцев) и не раньше первой выписки. */
export function needMonth(d: Data, T = todayTash()) {
  const cm = T.slice(0, 7), take = (rows: MonthRow[]) => {
    let bank = 0, cash = 0;
    for (const r of rows) { if (r.left <= 0 || r.it.src === "founder" || r.it.local) continue; if (r.it.src === "bank") bank += r.left; else if (r.it.src === "cash") cash += r.left; }
    return { bank, cash };
  };
  const cur = take(monthRows(d, cm, T));
  const days = Object.keys(d.report).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x)).sort(), firstRep = days.length ? days[0].slice(0, 7) : "";
  let lateBank = 0, lateCash = 0;
  for (let m = addM(cm, -2); m < cm; m = addM(m, 1)) { if (firstRep && m < firstRep) continue; const x = take(monthRows(d, m, T)); lateBank += x.bank; lateCash += x.cash; }
  return { bank: cur.bank, cash: cur.cash, lateBank, lateCash };
}
/** итоги месяца для плиток */
export function totals(rows: MonthRow[]) {
  const tot = rows.reduce((s, r) => s + r.am.a, 0), paid = rows.reduce((s, r) => s + Math.min(r.paid, r.am.a || r.paid), 0), left = rows.reduce((s, r) => s + r.left, 0);
  return { tot, paid, left, okN: rows.filter((r) => r.st === "ok").length, late: rows.filter((r) => r.st === "late").length };
}
