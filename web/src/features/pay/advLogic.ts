// «Выдать аванс» в блоке «Зарплаты»: чистые функции — название расхода, проверка слов поиска, точки, даты, сама запись.
// Расчёт «Выдано» не меняется: аванс — обычный расход Кассы, его находит hitsOf по словам match платежа.
import type { CashRec, Data, Entry, PayItem } from "../../lib/types";
import { activePoints, isClosed } from "../../lib/closed";
import { KASSA_POINTS, manualEntry } from "../kassa/logic";
import { addM, dim, dueOf, isOn, list, matcher, words } from "./logic";

export const ADV_MAX = 50_000_000;
/** аванс выдаётся за текущий и прошлый месяц (по Ташкенту) */
export const advMonthOk = (M: string, T: string) => M === T.slice(0, 7) || M === addM(T.slice(0, 7), -1);
/** допустимые даты: весь показанный месяц, но не позже сегодня */
export const advRange = (M: string, T: string) => ({ min: M + "-01", max: M === T.slice(0, 7) ? T : M + "-" + String(dim(M)).padStart(2, "0") });
/** дата по умолчанию: текущий месяц — сегодня, прошлый — его последний день */
export const advDate = (M: string, T: string) => advRange(M, T).max;
/** аванс — только у платежей, которые ищут оплату в расходах Кассы (касса и учредитель); у р/с аванс из кассы не засчитается */
export const advFromCash = (it: PayItem) => it.src !== "bank";

/** кто засчитает расход с таким названием в месяце M: действующие платежи, которые ищут оплату в расходах Кассы (как hitsOf и debtOf) */
export function advClaimers(d: Data, name: string, M: string): PayItem[] {
  return list(d).filter((it) => {
    if (!isOn(it) || it.src === "bank") return false;
    if (!dueOf(it, M) && !(it.kind === "debt" && (it.from || "2026-01") <= M)) return false;
    const m = matcher(it); return !!m && m(name);
  });
}

export interface AdvName { name: string; ok: boolean; noMatch: boolean; others: PayItem[] }
/** название расхода «Аванс — <платёж>»: должно подходить словам платежа (иначе дописываем слово поиска) и не подходить другим платежам */
export function advName(d: Data, it: PayItem, M: string): AdvName {
  const base = "Аванс — " + String(it.name || "").trim(), m = matcher(it);
  const others = (n: string) => advClaimers(d, n, M).filter((x) => x.id !== it.id);
  if (!m) return { name: base, ok: !others(base).length, noMatch: true, others: others(base) };
  const pos = words(it).filter((w) => w[0] !== "-");
  const cand = [base, ...pos.map((w) => base + " · " + w)].filter((n) => m(n));
  const good = cand.find((n) => !others(n).length);
  if (good) return { name: good, ok: true, noMatch: false, others: [] };
  const n = cand[0] || base;
  return { name: n, ok: false, noMatch: false, others: m(n) ? others(n) : [] };
}

/** точки, из чьей кассы выдано: как в форме расхода Кассы (без закрытых на дату) и «Общее»; точка платежа вне Кассы (Сергели) — тоже, отдельно */
export function advPoints(d: Data, it: PayItem, date: string): string[] {
  const out = [...activePoints(d.points.filter((p) => KASSA_POINTS.includes(p)), d.closed, date), "Общее"];
  const p = it.point || "";
  if (p && !out.includes(p) && d.points.includes(p) && !isClosed(d.closed, p, date)) out.push(p);
  return out;
}
/** расход идёт в кассу сайта: точки Кассы и «Общее» (как форма Кассы); точка вне Кассы — только в «Выдано» */
export const advInKassa = (branch: string) => KASSA_POINTS.includes(branch) || branch === "Общее";
export const advDefPoint = (d: Data, it: PayItem, date: string) => { const L = advPoints(d, it, date); return it.point && L.includes(it.point) ? it.point : "Общее"; };

const tashDay = (ms: number) => new Date(ms + 5 * 3600e3).toISOString().slice(0, 10);
/** день последнего пересчёта кассы (по Ташкенту) или "" */
export function lastRecDay(d: Data): string {
  const all: CashRec[] = [...d.cashlog];
  if (d.cash && typeof d.cash.amount === "number") all.push({ amount: d.cash.amount, at: +d.cash.updatedAt || 0 });
  const at = Math.max(0, ...all.map((r) => +r.at || 0));
  return at ? tashDay(at) : "";
}

/** запись расхода: точка Кассы и «Общее» — как форма Кассы (manual); точка вне Кассы — расход дня этой точки (в кассу сайта не входит) */
export function advEntry(v: { name: string; amount: number; branch: string; date: string; note?: string }): Omit<Entry, "id"> {
  const e = { type: "exp" as const, name: v.name, amount: Math.round(v.amount), cat: "op", branch: v.branch, date: v.date, fund: "", tag: "", ...(v.note ? { note: v.note } : {}) };
  return advInKassa(v.branch) ? manualEntry(e) : { ...e, source: "day", createdAt: Date.now() };
}
