// «Выручка на сотрудника» (показатель 71 вкладки «Точки»): выручка выбранного периода ÷ сколько людей в среднем работало. Чистые функции без React.
// Считается отдельно от buildAnalytics (его список показателей сверяет parity) и только для владельца и админа: ограниченным ролям «Платежи» не приходят.
// Продавцы из settings/kpi — по дням: перешедший в середине месяца на другую точку посчитан на каждой ровно за свои дни. Остальные сотрудники — строки
// зарплаты «Платежей» с точкой (kind fixed, cat salary), действующие в месяце: у платежей даты — месяцы, поэтому человек считается за все дни месяца.
// «Общее» и строки с head: false не считаются. Число «на продавца» равно №65 только за полный месяц без приходов, уходов и переходов: №65 считает
// всех, кто числился на точке хотя бы день.
import type { Ctx, S } from "./cost";
import { isRepay } from "../sales/debts";
import type { SaleX } from "../sales/logic";
import type { Data, KpiSeller } from "../../lib/types";
import { kpiCfgOf, sellerPointOn } from "../pay/kpiLogic";
import { addM, inRange, isOn, list, todayTash } from "../pay/logic";
import { addD, daysBetween, monthEnd } from "./util";

/** с этого месяца зарплаты ведутся строкой на человека; раньше — одной строкой, штат не посчитать */
export const HEAD_FROM = "2026-12";
/** staff и sellers — в среднем за дни работы точки в периоде; per — выручка на одного, null — людей или продаж нет; closed — последний рабочий день внутри периода */
export interface HeadRow { p: string; rev: number; staff: number; sellers: number; perStaff: number | null; perSeller: number | null; closed?: string }
export interface PerHead {
  /** before — период целиком раньше HEAD_FROM: прочерк; empty — дней для расчёта нет (будущее) */
  state: "ok" | "before" | "empty";
  /** посчитанные дни; clipped — начало периода отрезано до HEAD_FROM */
  from: string; to: string; clipped: boolean;
  rows: HeadRow[];
  /** moved — в периоде продавец работал на двух точках, и хотя бы одна из них выбрана: посчитан по дням, с №65 число может не совпасть */
  moved: boolean;
  /** сеть — только точки, где есть люди; skipped — точки с выручкой, но без сотрудников и продавцов (в сеть не входят) */
  net: { staff: number; sellers: number; perStaff: number | null; perSeller: number | null; skipped: string[] };
}
const min = (a: string, b: string) => (a < b ? a : b), max = (a: string, b: string) => (a > b ? a : b);

/** человеко-дни точки p за дни a…b одного месяца: сотрудники и продавцы. Продавец KPI — по дням, когда он числится на точке; его строка зарплаты (seller.pay)
 *  второй раз не считается, даже если в сами дни a…b он ещё или уже не работал: строка зарплаты действует весь месяц, поэтому и связь смотрится по месяцу.
 *  Продавец KPI без связи со строкой зарплаты и строки без продавца — возможно, один и тот же человек: берётся большее из двух.
 *  У точки за весь месяц нет ни одного дня KPI — продавцы = строки зарплаты точки (как в №65) */
function manDays(d: Data, kpi: KpiSeller[], p: string, a: string, b: string): { staff: number; sellers: number } {
  const M = a.slice(0, 7), n = daysBetween(a, b), days = Array.from({ length: +monthEnd(M).slice(8) }, (_, i) => addD(M + "-01", i));
  let linked = 0, loose = 0, kpiHere = false; const byKpi = new Set<string>();
  for (const s of kpi) {
    let here = 0, any = 0;
    for (const x of days) { const q = sellerPointOn(s, x); if (q) any++; if (q === p) { kpiHere = true; if (x >= a && x <= b) here++; } }
    if (s.pay && d.items[s.pay]) { linked += here; if (any) byKpi.add(s.pay); } else loose += here;
  }
  const rows = list(d).filter((it) => isOn(it) && inRange(it, M) && it.kind === "fixed" && it.cat === "salary" && it.head !== false && String(it.point || "").trim() === p);
  const rest = rows.filter((it) => !byKpi.has(it.id)).length * n, sellers = linked + loose;
  return { staff: linked + Math.max(rest, loose), sellers: kpiHere ? sellers : rest };
}

/** выручка на сотрудника и на продавца за from…to (включительно) по точкам pts и по сети; погашения долгов не входят, будущие дни отрезаются по сегодня */
export function perHead(c: Ctx, from: string, to: string, pts: string[], today = todayTash()): PerHead {
  const start = HEAD_FROM + "-01", T = min(to, today), F = max(from, start), none = { staff: 0, sellers: 0, perStaff: null, perSeller: null, skipped: [] };
  if (to < start) return { state: "before", from, to, clipped: false, rows: [], moved: false, net: none };
  if (T < F) return { state: "empty", from: F, to: T, clipped: false, rows: [], moved: false, net: none };
  const D = daysBetween(F, T), rows: HeadRow[] = [], skipped: string[] = [];
  // продавец, чья строка зарплаты помечена head: false, не считается вовсе
  const kpi = (kpiCfgOf(c.d)?.sellers || []).filter((s) => !(s.pay && c.d.items[s.pay]?.head === false));
  const moved = kpi.some((s) => { const at = new Set<string>(); for (let x = F; x <= T; x = addD(x, 1)) { const q = sellerPointOn(s, x); if (q) at.add(q); } return at.size > 1 && pts.some((p) => at.has(p)); });
  let dSt = 0, dSe = 0, rSt = 0, rSe = 0;
  for (const p of pts) {
    const cl = c.d.closed?.[p], end = cl ? min(T, cl) : T; // закрытая точка — только до последнего рабочего дня
    if (end < F) continue;
    const l = c.sales.filter((s: S) => s.point === p && !!s.date && s.date >= F && s.date <= end && !isRepay(s as SaleX));
    const rev = Math.round(l.reduce((a, s) => a + (+s.sum || 0), 0)), days = daysBetween(F, end);
    let st = 0, se = 0;
    for (let m = F.slice(0, 7); m <= end.slice(0, 7); m = addM(m, 1)) { const x = manDays(c.d, kpi, p, max(F, m + "-01"), min(end, monthEnd(m))); st += x.staff; se += x.sellers; }
    const staff = st / days, sellers = se / days;
    if (!rev && !staff && !sellers) continue;
    rows.push({ p, rev, staff, sellers, perStaff: rev > 0 && staff > 0 ? Math.round(rev / staff) : null, perSeller: rev > 0 && sellers > 0 ? Math.round(rev / sellers) : null, ...(cl && cl < T ? { closed: cl } : {}) });
    if (staff > 0) { dSt += st; rSt += rev; } else if (rev > 0) skipped.push(p);
    if (sellers > 0) { dSe += se; rSe += rev; }
  }
  const staff = dSt / D, sellers = dSe / D;
  return { state: "ok", from: F, to: T, clipped: from < start, rows, moved, net: { staff, sellers, perStaff: rSt > 0 && staff > 0 ? Math.round(rSt / staff) : null, perSeller: rSe > 0 && sellers > 0 ? Math.round(rSe / sellers) : null, skipped } };
}
