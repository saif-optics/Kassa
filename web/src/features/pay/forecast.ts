// Прогноз остатка денег по дням (касса и р/с) от сегодня до конца выбранного месяца. Чистые функции.
// Расход дня — «осталось» платежей со сроком в этот день; приход — среднее по этому дню недели за последние 28 дней.
import type { Data, Sale } from "../../lib/types";
import { kassaNow } from "../analytics/logic";
import { inKassa } from "../kassa/logic";
import { isClosed } from "../../lib/closed";
import { repDocs } from "../report/logic";
import { addDays, dow } from "../tasks/calendar";
import { addM, dim, dueLeft, isOn, list, matcher, monthRows } from "./logic";

export interface FDay { d: string; cashOut: number; bankOut: number; cashIn: number; bankIn: number; cash: number; bank: number }
export interface Forecast {
  days: FDay[]; cash0: number; bank0: number; bankDay: string | null;
  minCash: { d: string; v: number }; minBank: { d: string; v: number };
  /** средний приход по дням недели (пн — 0): касса и счёт */
  avgCash: number[]; avgBank: number[];
}

/** старт: касса — как «наличные сейчас» в разделе «Касса» (kassaNow), счёт — rsEnd последнего дня выписки (как на главной) */
export function startBalances(d: Data) {
  const k = kassaNow(d), rep = repDocs(d);
  const days = Object.keys(rep).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x) && rep[x].rsEnd != null).sort(), last = days.length ? days[days.length - 1] : null;
  return { cash: Math.round(k.actual ?? k.expected ?? 0), bank: last ? Math.round(+(rep[last].rsEnd as number) || 0) : 0, bankDay: last };
}

const payOf = (s: Sale): Record<string, number> => (s.pays && typeof s.pays === "object" ? s.pays : { [s.pay || "Наличные"]: +s.sum || 0 });

/** средний приход по дням недели за 28 дней до сегодня (ровно по 4 каждого дня): касса и счёт.
 *  Точка, закрытая на дату прогноза T (settings/sales.closed), в среднее не входит вовсе: новых денег от неё не будет. */
export function avgIncome(d: Data, T: string) {
  const from = addDays(T, -28), cash = new Array<number>(7).fill(0), bank = new Array<number>(7).fill(0), gone = (pt: string) => isClosed(d.closed, pt, T);
  for (const s of d.sales) {
    if (!s.date || s.date < from || s.date >= T || gone(s.point)) continue;
    const w = dow(s.date), p = payOf(s);
    for (const [k, v] of Object.entries(p)) { if (k === "Наличные") { if (inKassa(s.point, s.date, d.closed)) cash[w] += +v || 0; } else bank[w] += +v || 0; }
  }
  // расходы дня, которые сами — оплата платежа из общей кассы, уже считаются через «осталось» платежей: из прихода не вычитаем (и резерв кассу не трогает)
  const pays = list(d).filter((it) => isOn(it) && it.src === "cash" && !it.local).map(matcher).filter((m): m is (n: string) => boolean => !!m);
  for (const e of d.entries) {
    // точки те же, что в разделе «Касса»: чьи наличные сдаются в общую кассу (inKassa)
    if (e.type !== "exp" || e.source !== "day" || e.fund === "reserve" || !e.date || !inKassa(e.branch || "", e.date, d.closed) || gone(e.branch || "") || e.date < from || e.date >= T) continue;
    if (pays.some((m) => m(e.name))) continue;
    cash[dow(e.date)] -= typeof e.fact === "number" ? e.fact : +(e.amount || 0);
  }
  return { cash: cash.map((x) => x / 4), bank: bank.map((x) => x / 4) };
}

/** прогноз до конца месяца M; прошлый месяц — null */
export function forecast(d: Data, T: string, M: string, cash0: number, bank0: number, bankDay: string | null = null): Forecast | null {
  const cm = T.slice(0, 7); if (M < cm) return null;
  const out: Record<string, [number, number]> = {};
  for (let m = cm; m <= M; m = addM(m, 1)) {
    for (const r of monthRows(d, m, T)) {
      if (r.left <= 0 || r.it.src === "founder" || (r.it.src === "cash" && r.it.local)) continue;
      const past = m === cm && r.due < T, now = dueLeft(r); // просроченное текущего месяца — на сегодня; now — без работы мастера, как в «Ближайших 7 днях»
      const put = (day: string, a: number) => { const o = out[day] || (out[day] = [0, 0]); if (r.it.src === "cash") o[0] += a; else if (r.it.src === "bank") o[1] += a; };
      if (now > 0) put(past ? T : r.due, now);
      if (r.left > now) put(m + "-" + String(dim(m)).padStart(2, "0"), r.left - now); // работа мастера ещё копится — на конец месяца
    }
  }
  const avg = avgIncome(d, T), end = M + "-" + String(dim(M)).padStart(2, "0"), days: FDay[] = [];
  let cash = cash0, bank = bank0;
  for (let x = T, n = 0; x <= end && n < 400; x = addDays(x, 1), n++) {
    const o = out[x] || [0, 0], w = dow(x), cashIn = x === T ? 0 : Math.round(avg.cash[w]), bankIn = x === T ? 0 : Math.round(avg.bank[w]);
    cash += cashIn - o[0]; bank += bankIn - o[1];
    days.push({ d: x, cashOut: o[0], bankOut: o[1], cashIn, bankIn, cash: Math.round(cash), bank: Math.round(bank) });
  }
  const min = (k: "cash" | "bank") => days.reduce((m, x) => (x[k] < m.v ? { d: x.d, v: x[k] } : m), { d: days[0].d, v: days[0][k] });
  return { days, cash0, bank0, bankDay, minCash: min("cash"), minBank: min("bank"), avgCash: avg.cash, avgBank: avg.bank };
}
