// Сверка «Отчёта р/с», «Сверки» и фискальных модулей: новые расчёты против эталона (результаты старого сайта, снятые 29.11.2026).
// Запуск: npx tsx scripts/report-parity.ts — «совпало N из N» или список расхождений; --update перезаписывает эталон (только по решению владельца).
import "./freeze";
import { demoRows } from "../src/lib/demo";
import { toData, type Row } from "../src/lib/source";
import { demoExtra as repDemo } from "../src/features/report/demo";
import { demoExtra as bzDemo, bzChecks } from "../src/features/recon/demo";
import * as L from "../src/features/report/logic";
import * as Z from "../src/features/recon/logic";
import { finish, needRef, readRef, walkKeys, viaJson, wantUpdate, writeRef } from "./ref";

const T = L.todayTash();
const addD = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

function rows(): Row[] {
  const r = [...demoRows(), ...repDemo(), ...bzDemo()], now = Date.now();
  const d1 = addD(T, -1), d2 = addD(T, -2), d3 = addD(T, -3);
  // смешанная оплата, продажа с долгом, погашение долга, запись без детализации, продажа другой точки (Яшнабад / C1), строка-«Перечисление»
  r.push({ col: "sales", id: "rp_mix", data: { date: d1, point: "Премиум", sum: 900000, pay: "Смешанная", pays: { "Наличные": 400000, "Терминал": 300000, "QR/Payme": 200000 }, createdAt: now - 5e5 } });
  r.push({ col: "sales", id: "rp_debt", data: { date: d2, point: "Сергели", sum: 600000, debt: 150000, pay: "Наличные", qty: 1, product: "Линзы мягкие", cat: "Линзы", check: "901", createdAt: now - 6e5 } });
  r.push({ col: "sales", id: "rp_paid", data: { date: d2, point: "Сергели", sum: 150000, pay: "Терминал", cat: "Погашения долгов", createdAt: now - 4e5 } });
  r.push({ col: "sales", id: "rp_nodet", data: { date: d3, point: "C1", sum: 700000, pay: "Наличные", cat: "Без детализации", createdAt: now - 7e5 } });
  r.push({ col: "sales", id: "rp_tr", data: { date: d3, point: "Яшнабад", sum: 2000000, pay: "Перечисление", createdAt: now - 8e5 } });
  r.push({ col: "sales", id: "rp_c1", data: { date: d1, point: "C1", sum: 450000, pay: "QR/Payme", qty: 1, product: "Оправа", cat: "Оправы", check: "902", createdAt: now - 9e5 } });
  // день только с выпиской
  r.push({ col: "report", id: d3, data: { date: d3, rsStart: 1000000, rsEnd: 1500000, grossCash: 500, bank: [{ n: "Комиссия", a: 5000 }, { n: "Налог с оборота", a: 120000.5, c: "Прочее" }] } });
  r.push({ col: "entries", id: "rp_e1", data: { date: d1, name: "такси", type: "exp", cat: "op", amount: 40000, fact: 35000, branch: "Премиум", source: "day", createdAt: now } });
  r.push({ col: "entries", id: "rp_e2", data: { date: d1, name: "Яшнабад вода", type: "exp", cat: "op", amount: 20000, branch: "Яшнабад", source: "day", createdAt: now } });
  return r;
}
const bzAll = () => [
  ...bzChecks,
  { order_id: "bz_ret", point: "Сергели", d: addD(T, -1), t: addD(T, -1) + "T08:00:00Z", num: "010002099999", type: "Возврат", total: 100000, items: [{ n: "Оправа", sku: "X1", c: "Оправы", q: 1, sum: 100000 }] },
  { order_id: "bz_dbt", point: "C1", d: addD(T, -2), t: addD(T, -2) + "T08:00:00Z", num: "010002099998", type: "Продажа", total: 300000, debt: 100000, items: [{ n: "Линзы", sku: "L1", c: "Линзы", q: 4, sum: 300000 }, { n: "Оправа", sku: "O1", c: "Оправы", q: 1, ret: true, sum: 0 }] },
];
const r2 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 100) / 100);

{
  const R = rows();
  const d = toData(R), res: Record<string, unknown> = {}, ms = L.rpMonths(d, T), allDays = L.rpAllDays(d, T);
  res.months = ms; res.days = allDays; res.T = T;
  ms.forEach((m) => {
    const c = L.rpCalc(d, m, true, T);
    res["rp " + m] = { days: c.days, pts: c.pts, rows: c.rows.map((x) => ({ d: x.d, tot: x.tot, cum: x.cum, bankSum: r2(x.bankSum), bcSum: x.bcSum, bank: x.bank.map((b) => [b.n, b.a]), bc: x.bc.map((b) => [b.n, b.a, b.p]), pts: Object.fromEntries(c.pts.map((p) => [p, x.pts[p]])) })) };
  });
  res.gn = Object.fromEntries(allDays.map((x) => [x, L.rpGN(d, x, T)]));
  res.stat = Object.fromEntries(allDays.map((x) => [x, L.rpStat(d, x, T)]));
  res.rsMonths = L.rsMonths(d);
  [...L.rsMonths(d), "all"].forEach((m) => { const c = L.rsCalc(d, m); res["rs " + m] = { n: c.days.length, start: c.start, startD: c.startD, end: c.end, endD: c.endD, in: r2(c.in), out: r2(c.out), cat: c.cat, outDays: c.outDays }; });
  // сверка Billz ↔ Касса за 60 дней
  const f = addD(T, -60), checks = bzAll().filter((c) => c.d >= f && c.d <= T) as unknown as Z.BzCheck[], ks = Z.kassaRows(d, f, T);
  // По решению владельца 16.12.2026 долг исключён из сумм сверки (с обеих сторон — только оплаченное); эталон снят до этого.
  // Поэтому сравниваются прежние величины: Касса ks + debt, Billz bs + bdebt, разница и «сходится» — по ним, по прежнему правилу.
  res.recon = Z.dayTable(checks, ks).map((o) => {
    const ks0 = o.ks + o.debt, bs0 = o.bs + o.bdebt, ds0 = ks0 - bs0, ok0 = Math.abs(ds0) < 1 && (o.nodet || Math.abs(o.kq - o.bq) < 0.01);
    return { d: o.d, p: o.p, bn: o.bn, bq: o.bq, bs: bs0, kn: o.kn, kq: o.kq, ks: ks0, nodet: o.nodet, debt: o.debt, ds: ds0, dq: o.dq, ok: ok0 };
  });
  // фискальные модули: выручка Кассы за день по точкам и гросс
  const fmr: Record<string, unknown> = {};
  for (const day of allDays.slice(-30)) for (const p of d.points) { const k = L.fmKassa(d, day, p), x = L.fmDay(d, day, p); fmr[day + "|" + p] = { c: k.c, n: k.n, e: k.e, k: k.k, x, on: L.fmIsOn(d, p), g: L.fmGross(d, p, day) }; }
  res.fm = fmr;
  if (wantUpdate) { writeRef("report", viaJson(res)); console.log("эталон «Отчёт» обновлён"); process.exit(0); }
  const a = readRef("report"), b = viaJson(res);
  needRef(a, "report");
  let ok = 0, n = 0; const bad: string[] = [];
  const cmp = (k: string, x: unknown, y: unknown) => { n++; if (JSON.stringify(x) === JSON.stringify(y)) ok++; else bad.push(`${k}: было ${JSON.stringify(x)?.slice(0, 160)} · стало ${JSON.stringify(y)?.slice(0, 160)}`); };
  cmp("месяцы", a.months, b.months); cmp("дни", a.days, b.days); cmp("месяцы р/с", a.rsMonths, b.rsMonths);
  const fail = (m: string) => { n++; bad.push(m); };
  // набор верхних ключей (месяцы «rp …», «rs …» и общие) должен совпадать
  { const { T: _t, ...bTop } = b; walkKeys("", a, bTop, fail, () => {}); } // T (сегодня) в эталон не снимался и не сверялся
  for (const m of new Set<string>([...a.months, ...b.months])) { const A = a["rp " + m], B = b["rp " + m]; if (!A || !B) continue; cmp(`отчёт оптика ${m}: дни`, A.days, B.days); cmp(`отчёт оптика ${m}: точки`, A.pts, B.pts);
    cmp(`отчёт оптика ${m}: число строк`, A.rows.length, B.rows.length);
    for (let i = 0; i < Math.max(A.rows.length, B.rows.length); i++) cmp(`отчёт оптика ${(B.rows[i] ?? A.rows[i]).d}`, A.rows[i], B.rows[i]); }
  walkKeys("гросс безнал", a.gn, b.gn, fail, (d) => cmp(`гросс безнал ${d}`, a.gn[d], b.gn[d]));
  walkKeys("статус дня", a.stat, b.stat, fail, (d) => cmp(`статус дня ${d}`, a.stat[d], b.stat[d]));
  for (const m of new Set<string>([...a.rsMonths, ...b.rsMonths, "all"])) if (("rs " + m) in a && ("rs " + m) in b) cmp(`р/с ${m}`, a["rs " + m], b["rs " + m]);
  cmp("сверка Billz: число строк", a.recon.length, b.recon.length);
  for (let i = 0; i < Math.max(a.recon.length, b.recon.length); i++) { const x = b.recon[i] ?? a.recon[i]; cmp(`сверка Billz ${x.d} ${x.p}`, a.recon[i], b.recon[i]); }
  walkKeys("фискальные модули", a.fm, b.fm, fail, (k) => cmp(`фискальные модули ${k}`, a.fm[k], b.fm[k]));
  finish(ok, n, bad);
}
