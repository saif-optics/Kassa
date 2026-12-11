// Проверка закрытия точки (settings/sales.closed: точка → последняя рабочая дата) на выдуманных демо-данных.
// Эталонов не читает и не пишет: сравнивает расчёты разделов между вариантами одних и тех же данных.
//  (а) без пометки closed (и с битой пометкой) — результаты побайтно те же, что у прежнего пути расчёта (closed не передан);
//  (б) пометка позже всех дат — то же самое;
//  (в) пометка в середине периода — касса и прогноз ведут себя так, будто записей точки после даты закрытия нет,
//      всё до даты закрытия (месяцы, дни журнала, план) — без изменений;
//  (г) граница: в день закрытия точка в кассе, на следующий день — нет.
// Запуск: npx tsx scripts/closed-check.ts (входит в npm run parity).
import "./freeze";
import { demoRows } from "../src/lib/demo";
import { demoExtra as homeDemo } from "../src/features/home/demo";
import { demoExtra as planDemo } from "../src/features/plan/demo";
import { toData, type Row } from "../src/lib/source";
import type { Data } from "../src/lib/types";
import { activePoints, formPoints, isClosed, readClosed } from "../src/lib/closed";
import * as K from "../src/features/kassa/logic";
import * as L from "../src/features/sales/logic";
import * as P from "../src/features/plan/logic";
import { avgIncome } from "../src/features/pay/forecast";
import { homeData } from "../src/features/home/logic";
import { makeCtx } from "../src/features/analytics/cost";
import * as A from "../src/features/analytics/logic";

const PT = "Яшнабад", T = K.todayTash(), C = L.addD(T, -10); // дата закрытия — выдуманная, от замороженного «сегодня»

/** демо-данные + пересчёты кассы и поздние продажи (чтобы cashState и «после пересчёта» тоже проверялись) */
function base(): Row[] {
  const r = [...demoRows(), ...homeDemo(), ...planDemo()], now = Date.now(), M0 = T.slice(0, 7);
  r.push({ col: "cash", id: "current", data: { amount: 2700000, updatedAt: now - 6 * 864e5, month: M0 } });
  r.push({ col: "cashlog", id: "cl1", data: { amount: 4200000, expected: 0, at: Date.parse(L.addD(T, -40) + "T14:00:00Z") } });
  for (let i = 1; i <= 8; i++) {
    const day = L.addD(T, -i);
    r.push({ col: "sales", id: "cc_s" + i, data: { date: day, point: PT, sum: 150000 * i, pay: "Наличные", createdAt: now - i * 3600e3, cat: "Оправы", product: "Оправа " + i, qty: 1, price: 150000 * i } });
    r.push({ col: "entries", id: "cc_e" + i, data: { date: day, name: PT + " за такси", type: "exp", cat: "op", amount: 20000 + i, branch: PT, source: "day", createdAt: now - i * 3600e3 } });
  }
  return r;
}
/** те же строки с пометкой closed в settings/sales (raw — как есть, без проверки формата) */
const withClosed = (rows: Row[], raw: unknown): Row[] => rows.map((x) => (x.col === "settings" && x.id === "sales" ? { ...x, data: { ...x.data, closed: raw } } : x));
/** без записей точки после даты закрытия (продажи и расходы дня) */
const dropAfter = (rows: Row[], pt: string, last: string): Row[] => rows.filter((x) => {
  const v = x.data as { point?: string; branch?: string; source?: string; date?: string };
  if (x.col === "sales") return !(v.point === pt && (v.date || "") > last);
  if (x.col === "entries") return !(v.source === "day" && v.branch === pt && (v.date || "") > last);
  return true;
});
/** старый путь расчёта: closed не передан вовсе */
const noClosed = (d: Data): Data => { const o = { ...d } as Partial<Data>; delete o.closed; return o as Data; };

let ok = 0, n = 0; const bad: string[] = [];
const J = (x: unknown) => JSON.stringify(x);
const same = (k: string, x: unknown, y: unknown) => { n++; if (J(x) === J(y)) ok++; else bad.push(`${k}: ${J(x)?.slice(0, 200)} ≠ ${J(y)?.slice(0, 200)}`); };
const yes = (k: string, v: boolean) => { n++; if (v) ok++; else bad.push(k); };

// ---- срезы расчётов, которые сравниваем ----
const kassaOf = (d: Data) => {
  const o: Record<string, unknown> = { months: K.kMonths(d), reserve: K.reserve(d) };
  for (const M of K.kMonths(d)) { const rec = K.recFor(d, M); o[M] = { c: K.compute(d, M), days: K.bcDays(d, M), st: rec ? K.cashState(d, rec, M) : null }; }
  return o;
};
const FALL: L.Filter = { ...L.defaultFilter(T), from: "", to: "", preset: "all" };
const dayKeys = (d: Data) => [...new Set(d.sales.map((s) => s.date).filter(Boolean))].sort();
const journals = (d: Data) => { const c = L.ctxOf(d), list = L.filtered(c, FALL); return Object.fromEntries(dayKeys(d).map((x) => [x, L.journalOf(c, FALL, list, x)])); };
const planOf = (d: Data) => { const env = P.planEnv(d, T); return Object.fromEntries(P.planMonths(env).map((m) => [m, P.plCalc(env, m)])); };
const all = (d: Data) => ({ kassa: kassaOf(d), journal: journals(d), plan: planOf(d), avg: avgIncome(d, T), home: homeData(d, T) });

const R0 = base(), dBase = toData(R0);
yes("в базовых данных нет пометки closed", J(dBase.closed) === "{}");

// (а) без closed — побайтно как прежний путь (closed не передан); битая пометка игнорируется
{
  const a = all(dBase), old = all(noClosed(dBase));
  for (const k of Object.keys(a) as (keyof typeof a)[]) same(`(а) ${k}: без closed = прежний расчёт`, old[k], a[k]);
  const dBad = toData(withClosed(R0, { [PT]: "15.03.2026", "Премиум": 5, "": "2026-01-01", "C1": "2026-1-1" }));
  yes("(а) битая пометка closed отброшена", J(dBad.closed) === "{}");
  const b = all(dBad); for (const k of Object.keys(a) as (keyof typeof a)[]) same(`(а) ${k}: битая пометка = без closed`, a[k], b[k]);
}

// (б) пометка позже всех дат — ничего не меняется
{
  const a = all(dBase), d = toData(withClosed(R0, { [PT]: "2099-12-31" })), b = all(d);
  yes("(б) пометка прочитана", d.closed[PT] === "2099-12-31");
  for (const k of Object.keys(a) as (keyof typeof a)[]) same(`(б) ${k}: closed позже всех дат = без closed`, a[k], b[k]);
}

// (в) пометка в середине периода
{
  const dC = toData(withClosed(R0, { [PT]: C })), dCut = toData(dropAfter(R0, PT, C));
  // касса: как будто записей точки после закрытия нет; месяцы до месяца закрытия — как раньше
  same("(в) касса = без записей точки после закрытия", kassaOf(dCut), kassaOf(dC));
  const kb = kassaOf(dBase), kc = kassaOf(dC);
  for (const M of K.kMonths(dBase)) if (M < C.slice(0, 7)) same(`(в) касса ${M} (до месяца закрытия) не изменилась`, kb[M], kc[M]);
  { const M = C.slice(0, 7), a = K.bcDays(dBase, M).filter((x) => x.d <= C), b = K.bcDays(dC, M).filter((x) => x.d <= C); same(`(в) Б/Ч по дням ${M} до даты закрытия не изменилось`, a, b); }
  { const b = K.bcDays(dC, T.slice(0, 7)).filter((x) => x.d > C); yes("(в) после закрытия у точки нет Б/Ч в кассе", b.length > 0 && b.every((x) => x.y === 0)); }
  yes("(в) «должно быть» текущего месяца изменилось (проверка не пустая)", K.compute(dBase, T.slice(0, 7)).expected !== K.compute(dC, T.slice(0, 7)).expected);
  // журнал: дни до закрытия — как раньше; после — колонка точки только при её продажах
  const jb = journals(dBase), jc = journals(dC);
  for (const x of dayKeys(dBase).filter((x) => x <= C)) same(`(в) журнал ${x}`, jb[x], jc[x]);
  const jcut = journals(toData(withClosed(dropAfter(R0, PT, C), { [PT]: C }))), jcutBase = journals(dCut);
  let hid = 0;
  for (const x of dayKeys(dCut).filter((x) => x > C)) {
    const a = jcutBase[x], b = jcut[x];
    same(`(в) журнал ${x}: без колонки закрытой точки`, { ...a, cols: a.cols.filter((o) => o.pt !== PT) }, b);
    if (a.cols.some((o) => o.pt === PT)) hid++;
  }
  yes("(в) колонка закрытой точки после закрытия скрыта хотя бы в одном дне", hid > 0);
  // план: месяцы до месяца закрытия включительно — как раньше; позже — без точки, доли прошлого месяца дают 100
  const pb = planOf(dBase), pc = planOf(dC);
  for (const m of Object.keys(pb)) if (m <= C.slice(0, 7)) same(`(в) план ${m}`, pb[m], pc[m]);
  const envC = P.planEnv(dC, T), next = P.addD(P.monthEnd(C.slice(0, 7)), 1).slice(0, 7), sh = P.plPrevShares(envC, next);
  yes(`(в) доли ${next}: без закрытой точки`, !(PT in sh) && !P.plPoints(envC, next).includes(PT));
  { const t = Object.values(sh).reduce((a, b) => a + b, 0); yes(`(в) доли ${next} дают 100 (вышло ${t})`, Math.abs(t - 100) < 0.5); }
  yes(`(в) в месяце закрытия точка остаётся в плане`, P.plPoints(envC, C.slice(0, 7)).includes(PT));
  // прогноз прихода: на дату после закрытия точка не участвует вовсе; на дату закрытия — как раньше
  same("(в) средний приход на сегодня = без точки вовсе", avgIncome(toData(R0.filter((x) => !((x.col === "sales" && (x.data as { point?: string }).point === PT) || (x.col === "entries" && (x.data as { branch?: string; source?: string }).source === "day" && (x.data as { branch?: string }).branch === PT)))), T), avgIncome(dC, T));
  same("(в) средний приход на дату закрытия не изменился", avgIncome(dBase, C), avgIncome(dC, C));
  // главная: «нет продаж» по закрытой точке не тревожит
  yes("(в) главная: нет тревоги «нет продаж» по закрытой точке", !homeData(dC, T).alerts.some((a) => a.title.startsWith(PT + ":")));
}

// (д) прогноз плана «все точки» за месяц закрытия: три реализации (План, Продажи, Аналитика) дают одно и то же,
//     и это прогноз по данным без строк закрытой точки плюс её факт месяца
{
  const M = C.slice(0, 7), dC = toData(withClosed(R0, { [PT]: C }));
  const noPt = toData(R0.filter((x) => !(x.col === "sales" && (x.data as { point?: string }).point === PT)));
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));
  /** прогноз точки pt (null — все) тремя реализациями на одних done/left/factBefore из plan/logic.ts */
  const three = (d: Data, pt: string | null) => {
    const env = P.planEnv(d, T), K0 = P.plCalc(env, M), fb = pt ? P.sumOf(K0.list.filter((s) => s.point === pt && s.date < T)) : K0.factBefore;
    const p = P.plFcast(env, pt, K0.done, K0.left, fb).fc;
    const l = L.plStats(L.ctxOf(d), 1, fb, fb, K0.work, K0.done, K0.left, false, pt).forecast;
    const a = A.plFcast(makeCtx(d), pt, K0.done, K0.left, fb).fc;
    return { p, l, a, fb };
  };
  for (const [nm, d] of [["без closed", dBase], ["с closed", dC]] as const)
    for (const pt of [null, "Премиум", PT]) { const r = three(d, pt); yes(`(д) ${nm}, ${pt || "все точки"}: План ${r.p} = Продажи ${r.l} = Аналитика ${r.a}`, near(r.p, r.l) && near(r.p, r.a)); }
  const ptFact = P.sumOf(dC.sales.filter((s) => s.point === PT && s.date.startsWith(M) && s.date < T));
  const withC = three(dC, null), without = three(noPt, null);
  yes(`(д) все точки: прогноз с закрытием ${withC.p} = без строк точки ${without.p} + её факт ${ptFact}`, near(withC.p, without.p + ptFact) && near(withC.l, without.l + ptFact) && near(withC.a, without.a + ptFact));
  yes("(д) прогноз изменился от закрытия (проверка не пустая)", !near(withC.p, three(dBase, null).p));
  { const r = three(dC, PT); yes(`(д) закрытая точка: прогноз = её факт`, near(r.p, r.fb) && near(r.l, r.fb) && near(r.a, r.fb)); }
  // доли следующего месяца — одинаковы во всех копиях и без закрытой точки
  const next = P.addD(P.monthEnd(M), 1).slice(0, 7), sp = P.plPrevShares(P.planEnv(dC, T), next), sa = A.plPrevShares(makeCtx(dC), next), sl = L.plCalc(L.ctxOf(dC), next).shares;
  same(`(д) доли ${next}: План = Аналитика`, sp, sa);
  same(`(д) доли ${next}: План = Продажи (без своих долей месяца)`, Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, (P.plConf(P.planEnv(dC, T).cfg, next).shares as Record<string, number>)[k] ?? v])), sl);
}

// (г) граница inKassa и помощники
{
  const cl = { [PT]: C }, next = L.addD(C, 1);
  yes("(г) inKassa в день закрытия — в кассе", K.inKassa(PT, C, cl));
  yes("(г) inKassa на следующий день — не в кассе", !K.inKassa(PT, next, cl));
  yes("(г) inKassa без closed — как раньше", K.inKassa(PT, next) && K.inKassa(PT, next, {}) && !K.inKassa("Сергели", C, cl) && !K.inKassa("C1", "2026-10-31", cl) && K.inKassa("C1", "2026-11-01", cl));
  yes("(г) isClosed: пустая дата — не закрыта", !isClosed(cl, PT, "") && !isClosed(undefined, PT, next) && isClosed(cl, PT, next));
  const pts = ["Премиум", PT, "Сергели", "C1"];
  same("(г) activePoints до и после", [activePoints(pts, cl, C), activePoints(pts, cl, next)], [pts, ["Премиум", "Сергели", "C1"]]);
  same("(г) formPoints: точка правимой записи остаётся", formPoints(pts, cl, next, PT), pts);
  same("(г) readClosed: только YYYY-MM-DD", readClosed({ a: "2026-03-15", b: "2026-3-15", c: 1, d: null }), { a: "2026-03-15" });
}

console.log(`закрытие точки: совпало ${ok} из ${n}`);
bad.slice(0, 40).forEach((x) => console.log(" ✗ " + x));
process.exit(bad.length ? 1 : 0);
