// Ссылки из Аналитики в другие разделы: период берётся из страницы (провайдер в AnalyticsPage), точка — из строки.
import { createContext, useContext } from "react";
import type { Dest } from "@/lib/go";
import { useCanGo } from "@/lib/access";

export interface Period { from: string; to: string; point?: string }
export const PeriodCtx = createContext<Period | null>(null);

/** адрес «Продажи» с периодом страницы (и точкой строки, если есть); null — период неизвестен или «Продажи» закрыты по правам, ссылки не рисуем */
export function useSalesDest(): ((point?: string) => Dest | null) {
  const p = useContext(PeriodCtx), can = useCanGo();
  return (point) => (p && can("sales") ? { tab: "sales", params: { from: p.from, to: p.to, point: point || p.point } } : null);
}
