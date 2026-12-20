// Вымышленная сводка «Остатки по местам» для снимков и показа: адрес ?demo&stockdemo=3|4|5 (только в демо-режиме, в боевом не действует).
// Числа круглые и выдуманные; общий демо-набор (analytics/demo.ts) и сверки не затрагиваются. Даты считаются от «сегодня».
import { isDemo } from "@/lib/source";
import type { PlaceSum, PlacesSummary } from "./logic";

const q = typeof location !== "undefined" ? new URLSearchParams(location.search).get("stockdemo") : null;
/** null — параметра нет или это не демо; "wait" — сводка «считается» вечно (виден скелет) */
export const stockDemo: string | null = isDemo ? q : null;

const ago = (today: string, n: number) => new Date(Date.parse(today + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
const mk = (p: string, x: Partial<PlaceSum>): PlaceSum => {
  const o: PlaceSum = { p, pos: 0, qSnap: 0, sold: 0, qNow: 0, costSnap: 0, retailSnap: 0, costNow: 0, retailNow: 0, src: "", from: "", stale: false, neg: 0, negQ: 0, noCost: 0, noPrice: 0, ...x };
  return o;
};
export function demoSummary(n: number, today: string): PlacesSummary {
  const all: PlaceSum[] = [
    mk("Склад", { pos: 420, qSnap: 1900, sold: 60, qNow: 1840, costNow: 380e6, retailNow: 940e6, src: "ведомость склада", from: ago(today, 6) }),
    mk("Премиум", { pos: 310, qSnap: 1250, sold: 150, qNow: 1100, costNow: 210e6, retailNow: 620e6, src: "файл склада", from: ago(today, 52), stale: true, neg: 3, negQ: -4 }),
    mk("Сергели", { pos: 260, qSnap: 900, sold: 40, qNow: 860, costNow: 150e6, retailNow: 410e6, src: "Billz, ежедневно", from: ago(today, 1), noCost: 12, noPrice: 5 }),
    mk("C1", { pos: 180, qSnap: 640, sold: 20, qNow: 620, costNow: 110e6, retailNow: 300e6, src: "Billz, ежедневно", from: ago(today, 1) }),
    mk("Без места", { pos: 40, qSnap: 95, sold: 5, qNow: 90, costNow: 12e6, retailNow: 30e6, from: ago(today, 52), noCost: 40 }),
  ];
  const rows = all.slice(0, Math.min(5, Math.max(1, n)));
  const total = rows.reduce((a, r) => ({ ...a, pos: a.pos + r.pos, qSnap: a.qSnap + r.qSnap, sold: a.sold + r.sold, qNow: a.qNow + r.qNow, costNow: a.costNow + r.costNow, retailNow: a.retailNow + r.retailNow, stale: a.stale || r.stale, neg: a.neg + r.neg, negQ: a.negQ + r.negQ, noCost: a.noCost + r.noCost, noPrice: a.noPrice + r.noPrice }), mk("Всего", {}));
  return { rows, total, empty: [{ p: "Яшнабад", src: "закрыт, товар переехал" }] };
}
