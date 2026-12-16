// Проверка fmMonth на демо-данных: сумма по fmDay за дни месяца совпадает; дни после T не считаются; пустой месяц = нули.
// Запуск: npx tsx scripts/fm-month-check.ts
import "./freeze";
import { demoRows } from "../src/lib/demo";
import { demoExtra as repDemo } from "../src/features/report/demo";
import { toData } from "../src/lib/source";
import { fmDay, fmDays, fmMonth, todayTash } from "../src/features/report/logic";

const d = toData([...demoRows(), ...repDemo()]);
const T = todayTash(), days = Object.keys(fmDays(d)).sort(), months = [...new Set(days.map((x) => x.slice(0, 7)))];
let bad = 0; const eq = (a: unknown, b: unknown, w: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log("FAIL", w, a, b); } };
months.forEach((m) => {
  [undefined, ...d.points].forEach((p) => {
    let c = 0, n = 0, k = 0;
    days.filter((x) => x.startsWith(m) && x <= T).forEach((x) => { let h = false; (p ? [p] : d.points).forEach((q) => { const v = fmDay(d, x, q); if (v) { c += v.c; n += v.n; h = true; } }); if (h) k++; });
    const r = fmMonth(d, m, p, T); eq(r, { c, n, days: k }, m + " " + (p || "all")); console.log(m, p || "all", r);
  });
  // граница: T до середины месяца отсекает поздние дни
  const mid = days.filter((x) => x.startsWith(m))[0]; eq(fmMonth(d, m, undefined, mid).days <= 1, true, "T=" + mid);
  eq(fmMonth(d, m, undefined, m + "-00").days, 0, "T до месяца");
});
eq(fmMonth(d, "1999-01"), { c: 0, n: 0, days: 0 }, "пустой месяц");
console.log(bad ? "FAIL " + bad : "OK");
process.exit(bad ? 1 : 0);
