// Точки ограниченной роли с точками просмотра (с 07.12.2026): выбор «Все точки / одна точка» на страницах
// и срез данных под выбор — продажи и расходы выбранных точек, план суммой по ним (как role_docs на сервере).
// Расчёты разделов (logic.ts) не меняются: они получают уже суженные данные.
import { useEffect, useMemo, useState } from "react";
import type { Data } from "./types";
import { canPerm, hasViewPoints, myPoints, type Access } from "./access";
import { planForPoints } from "./source";

export const ALL = "all";
const KEY = "kassa-web.pointSel";

const cache = new WeakMap<Data, Map<string, Data>>();
/** данные только по точкам pts: продажи, расходы, план (total = сумма планов точек, доли каждой точки) */
export function sliceData(d: Data, pts: string[]): Data {
  const k = pts.join("|"), m = cache.get(d) || new Map<string, Data>();
  const hit = m.get(k); if (hit) return hit;
  const settings = d.rows.settings || {}, plan = settings.plan;
  const out: Data = {
    ...d,
    sales: d.sales.filter((s) => pts.includes(s.point)),
    entries: d.entries.filter((e) => !!e.branch && pts.includes(e.branch)),
    rows: plan ? { ...d.rows, settings: { ...settings, plan: planForPoints(plan, pts) } } : d.rows,
  };
  m.set(k, out); cache.set(d, m);
  return out;
}

/** выбор точки на странице: ALL или одна из точек роли; запоминается на время вкладки (общий для разделов).
 *  Без точек просмотра — всегда основная точка (переключателя нет, страница как раньше). */
export function usePointSel(a: Access, all: string[], withAll = true) {
  const pts = useMemo(() => myPoints(a, all), [a, all]), multi = hasViewPoints(a) && pts.length > 1;
  // по умолчанию: кто вносит продажи или расходы — сразу основная точка (видны кнопки), остальные — «Все точки»
  const writer = canPerm(a, "sales_write") || canPerm(a, "exp_add");
  const def = multi && withAll && !writer ? ALL : a.point || pts[0] || ALL;
  const [raw, setRaw] = useState<string>(() => { try { return sessionStorage.getItem(KEY) || def; } catch { return def; } });
  const value = !multi ? def : raw === ALL ? (withAll ? ALL : a.point || pts[0]) : pts.includes(raw) ? raw : def;
  useEffect(() => { if (!multi) return; try { sessionStorage.setItem(KEY, value); } catch { /* нет хранилища */ } }, [multi, value]);
  /** выбранные точки: одна или все точки роли */
  const sel = value === ALL ? pts : [value];
  /** выбрана основная точка (запись, касса и долги — только на ней) */
  const onMain = !multi || value === a.point;
  return { pts, multi, value, set: setRaw, sel, onMain };
}
export type PointSel = ReturnType<typeof usePointSel>;
