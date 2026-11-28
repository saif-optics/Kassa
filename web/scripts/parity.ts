// Сверка раздела «Платежи»: новый расчёт (src/features/pay/logic.ts) против эталона (результаты старого раздела, снятые 29.11.2026).
// Запуск: npx tsx scripts/parity.ts — печатает «совпало N из N» или список расхождений; --update перезаписывает эталон (только по решению владельца).
import "./freeze";
import { demoRows } from "../src/lib/demo";
import { toData } from "../src/lib/source";
import * as L from "../src/features/pay/logic";
import { finish, needRef, readRef, viaJson, wantUpdate, writeRef } from "./ref";

const rows = demoRows();
// пара ручных отметок и своя сумма на месяц, чтобы проверить и их
const T = L.todayTash(), M0 = T.slice(0, 7);
rows.push({ col: "paymarks", id: "pay_buh_" + M0, data: { amount: 1000000, date: T, at: Date.now() - 1000 } });
rows.push({ col: "paymarks", id: "pay_billz_" + L.addM(M0, -1), data: { plan: 1200000, at: Date.now() - 1000 } });
rows.push({ col: "paymarks", id: "pay_debt_" + M0, data: { amount: 3000000, date: T, at: Date.now() - 1000 } });
const data = toData(rows);

/** ключ → строка с итогами: строки месяцев (-2…+1) и долги */
const fRow = (r: L.MonthRow) => [r.it.id, r.due, r.am.a, r.paid, r.left, r.st].join("|");
const fDebt = (r: { total: number; paid: number; left: number | null }) => [r.total, r.paid, r.left].join("|");
const res: Record<string, string> = {};
for (let k = -2; k <= 1; k++) {
  const M = L.addM(M0, k), b = L.monthRows(data, M, T);
  res[`${M}: число строк`] = String(b.length);
  b.forEach((y, i) => (res[`${M} [${i}]`] = fRow(y)));
}
L.list(data).filter((it) => it.kind === "debt").forEach((it) => (res[`долг ${it.id}`] = fDebt(L.debtOf(data, it, T))));

if (wantUpdate) { writeRef("pay", res); console.log("эталон «Платежи» обновлён: " + Object.keys(res).length + " значений"); process.exit(0); }
const ref = readRef<Record<string, string>>("pay"), now = viaJson(res);
needRef(ref, "pay");
let ok = 0, n = 0; const bad: string[] = [];
for (const k of new Set([...Object.keys(ref), ...Object.keys(now)])) { n++; if (ref[k] === now[k]) ok++; else bad.push(`${k}: ` + (!(k in now) ? "нет в новом расчёте" : !(k in ref) ? "нет в эталоне" : `было ${ref[k]} · стало ${now[k]}`)); }
finish(ok, n, bad);
