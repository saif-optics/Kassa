// Расходы дня Сергели и C1 из Billz: помощники для блока в «Сверке» и для блокировки ручного ввода.
import type { Data, Entry } from "@/lib/types";
import { todayTash } from "../sales/logic";

/** точки, чьи расходы дня приходят из Billz */
export const BILLZ_EXP_PTS = ["Сергели", "C1"];

export const isBillzExp = (e: Pick<Entry, "id" | "by">) => e.by === "billz" || String(e.id || "").startsWith("bzx_");

const isDayExp = (e: Entry) => e.source === "day" && e.type === "exp";

/** дата перехода точки: самая ранняя запись из Billz (саму дату хранит сервер); null — переход не включён */
export function billzExpFrom(d: Data, pt: string): string | null {
  let m: string | null = null;
  for (const e of d.entries) if (isDayExp(e) && e.branch === pt && isBillzExp(e) && e.date && (m === null || e.date < m)) m = e.date;
  return m;
}

const val = (e: Entry) => (typeof e.fact === "number" ? e.fact : +(e.amount as number) || 0);
const addDay = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export interface BillzExpDay { d: string; billz: number; manual: number; rows: number }
/** последние n дней (с сегодняшнего по Ташкенту назад): суммы из Billz и внесённые вручную */
export function billzExpDays(d: Data, pt: string, n = 7): BillzExpDay[] {
  const t = todayTash(), out: BillzExpDay[] = [], ix: Record<string, BillzExpDay> = {};
  for (let i = 0; i < n; i++) { const x = { d: addDay(t, -i), billz: 0, manual: 0, rows: 0 }; out.push(x); ix[x.d] = x; }
  for (const e of d.entries) {
    if (!isDayExp(e) || e.branch !== pt) continue;
    const x = ix[e.date]; if (!x) continue;
    if (isBillzExp(e)) { x.billz += val(e); x.rows++; } else x.manual += val(e);
  }
  return out;
}

/** категория Кассы для подстатьи Billz — та же логика, что на сервере: по карте, иначе «ПРОЧИЕ…» → oth, остальное → op */
export function expCatOf(name: string, top: string | undefined, map: Record<string, string> | undefined): "op" | "oth" {
  const v = map && (map[name] || (top ? map[top] : undefined));
  if (v === "op" || v === "oth") return v;
  return /ПРОЧИЕ/i.test(top || "") ? "oth" : "op";
}

export interface BillzExpCat { name: string; top: string; cat: "op" | "oth"; n: number; sum: number }
/** текущая карта «подстатья → категория» из settings/billzExpCat */
export const billzExpMap = (d: Data): Record<string, string> => {
  const m = d.rows.settings?.billzExpCat;
  return m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, string>) : {};
};
/** подстатьи по всем записям Billz — для редактора карты */
export function billzExpCats(d: Data): BillzExpCat[] {
  const map = billzExpMap(d), by: Record<string, BillzExpCat> = {};
  for (const e of d.entries) {
    if (!isDayExp(e) || !isBillzExp(e)) continue;
    const name = e.bz?.sub || e.name, top = e.bz?.top || "";
    const x = by[name] || (by[name] = { name, top, cat: expCatOf(name, top, map), n: 0, sum: 0 });
    x.n++; x.sum += val(e);
  }
  return Object.values(by).sort((a, b) => b.sum - a.sum);
}
