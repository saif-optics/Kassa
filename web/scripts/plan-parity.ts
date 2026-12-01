// Сверка «Плана» и «Главной»: новый расчёт (features/plan/logic.ts, features/home/logic.ts) против эталона (результаты старого сайта, снятые 29.11.2026).
// Запуск: npx tsx scripts/plan-parity.ts [a|b] — «совпало N из N» или список расхождений; --update перезаписывает эталон (только по решению владельца).
// Имена продавцов при сверке не сравниваются (решение владельца 02.12.2026: репозиторий публичный, эталоны заморожены с настоящими именами).
// Вариант a — выходной только воскресенье; b — вс и сб, будущий месяц. Без аргумента — оба подряд.
import "./freeze";
import { demoRows } from "../src/lib/demo";
import { demoExtra as planDemo } from "../src/features/plan/demo";
import { demoExtra as homeDemo } from "../src/features/home/demo";
import { toData, type Row } from "../src/lib/source";
import { todayTash } from "../src/features/kassa/logic";
import * as P from "../src/features/plan/logic";
import { homeData, dateTitle, partsText } from "../src/features/home/logic";
import { finish, needRef, readRef, walkKeys, viaJson, wantUpdate, writeRef } from "./ref";

const arg = process.argv.slice(2).filter((x) => !x.startsWith("--"))[0];

function rows(variant: string): Row[] {
  let r = [...demoRows(), ...homeDemo(), ...planDemo()];
  if (variant === "b") {
    const T = todayTash(), key = (k: number) => new Date(Date.UTC(+T.slice(0, 4), +T.slice(5, 7) - 1 + k, 1)).toISOString().slice(0, 7);
    r = r.filter((x) => !(x.col === "settings" && x.id === "plan"));
    r.push({ col: "settings", id: "plan", data: {
      months: { [key(-2)]: { total: 150000000, shares: { "Премиум": 50, "Яшнабад": 30, "Сергели": 20 } }, [key(-1)]: { total: 0, shares: {} },
        [key(0)]: { total: 200000000, shares: { "Премиум": 45.5, "Яшнабад": 30, "Сергели": 24.5, "C1": 0 } }, [key(1)]: { total: 180000000, shares: { "Премиум": 60, "Яшнабад": 40 } } },
      sellers: { "Премиум": "Гульнора", "Яшнабад": "" }, off: [0, 6] } });
  }
  return r;
}

const nz = (x: number) => (Object.is(x, -0) ? 0 : x);
function planView(env: P.PlanEnv, m: string) {
  const { K, total, S } = P.planMonth(env, m);
  const o: Record<string, unknown> = { period: P.planPeriod(K, m), total, fact: K.fact, factBefore: K.factBefore, workN: K.work.length, doneN: K.done.length, leftN: K.left.length, past: K.past, future: K.future, shares: K.shares };
  o.S = S ? Object.fromEntries(Object.entries(S).map(([k, v]) => [k, nz(v)])) : null;
  if (!S) return o;
  const { byD, tgt } = P.planDayBars(env, K, total), left = K.left.length;
  o.hero = { ring: Math.round(S.pct * 100) + "%", big: P.fmt(K.fact), small: `из ${P.fmt(total)} сум · осталось ${P.fmt(S.need)}`, status: P.planStatus(K, S),
    need: [["Нужно в день", K.past ? "—" : P.fmt(S.needDay) + " сум", K.past ? "месяц закрыт" : `на ${left} ${P.plural(left, "рабочий день", "рабочих дня", "рабочих дней")} до конца месяца`],
      ["Нужно в неделю", K.past ? "—" : P.fmt(S.needWeek) + " сум", "6 рабочих дней, пн–сб"],
      ["Текущий темп", P.fmt(S.pace) + " сум", `в рабочий день · ${K.done.length} ${P.plural(K.done.length, "день", "дня", "дней")} прошло`],
      ["Прогноз на конец месяца", P.fmt(S.forecast) + " сум", `${P.pctF(S.fpct)} плана · вилка ${P.fmtM(S.fLo)}–${P.fmtM(S.fHi)}`]] };
  o.weeks = P.planWeeks(env, K, byD, tgt).map((w) => [`${P.dShort(w.from)} — ${P.dShort(w.to)}${w.cur ? " · сейчас" : ""}`, String(w.wd), P.fmt(w.plan), w.fut ? "—" : P.fmt(w.fact), w.fut ? "—" : (w.diff >= 0 ? "+" : "") + P.fmt(w.diff)]);
  const pts = P.planPoints(env, K, total), ranked = pts.filter((r) => r.pt).length;
  o.points = pts.map((r) => ({ nm: r.seller || "Продавец не указан", sl: r.p, rank: r.rank >= 0 && ranked > 1 ? `${r.rank + 1} место` : "", amount: [P.fmt(r.f), r.pt ? "из " + P.fmt(r.pt) : "план не задан"],
    grid: [["Выполнено", r.pt ? P.pctF(r.st.pct) : "—"], ["Прогноз", r.pt ? P.pctF(r.st.fpct) : "—"], ["Нужно в день", r.pt && !K.past ? P.fmt(r.st.needDay) : "—"], ["Нужно в неделю", r.pt && !K.past ? P.fmt(r.st.needWeek) : "—"],
      ["Чеков · средний чек", `${r.n} · ${P.fmt(r.avg)}`], ["Оправа + линзы", r.fl == null ? "—" : P.pctF(r.fl)], ["Скидки", P.fmt(r.disc)], ["Доля скидок", P.pctF(r.dp)]] }));
  o.pointStats = Object.fromEntries(pts.map((r) => [r.p, { pt: r.pt, f: r.f, ...Object.fromEntries(Object.entries(r.st).map(([k, v]) => [k, nz(v)])) }]));
  return o;
}

function homeView(d: ReturnType<typeof toData>, today: string) {
  const h = homeData(d, today), w = h.week;
  return {
    date: dateTitle(today),
    hero: h.hero.map((c) => [c.label, c.value, partsText(c.sub)]),
    briefNote: h.briefNote, brief: h.brief.map((b) => [b.title, b.value, b.sub]),
    wkNote: w.note + (w.delta != null ? ` · ${(w.delta >= 0 ? "+" : "−") + Math.abs(w.delta)}% к неделе раньше` : ""),
    bars: w.bars.map((b) => [b.title, b.label, String(b.n) + b.wd]),
    cards: h.cards.map((c) => [c.title, c.hint, c.nums]),
    ptNote: h.ptNote, pts: h.pts.map((o) => [`${o.p} ${o.checks}${o.seller ? " · " + o.seller : ""}`, P.fmt(o.r), `за месяц ${P.fmt(o.month)}${o.planPct ? ` · ${o.planPct} плана точки` : ""}`]),
    ptTotal: h.pts.length ? [h.ptTotalLabel, P.fmt(h.dayRev)] : null,
    last: h.last.map((s) => [s.product, `${s.when} · ${s.point}`, P.fmt(s.sum)]),
  };
}

/** обезличивание: имя продавца (поле nm, «Продавец не указан», суффикс « · имя» в подписи «<точка> N чек(а|ов) · имя») → пусто; остальное как есть */
function anon(x: unknown, key = ""): unknown {
  if (Array.isArray(x)) return x.map((v) => anon(v));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x as object).map(([k, v]) => [k, anon(v, k)]));
  if (typeof x !== "string") return x;
  if (key === "nm" || x === "Продавец не указан") return "";
  return x.replace(/^(.+? \d+ чек(?:а|ов)?) · .*$/, "$1");
}

/** сверка одного варианта данных; возвращает число совпадений и расхождения */
function run(variant: string) {
  const R = rows(variant), d = toData(R), today = todayTash(), env = P.planEnv(d, today), ms = P.planMonths(env), res: Record<string, unknown> = { months: ms, today };
  for (const m of ms) res["plan " + m] = planView(env, m);
  res.home = homeView(d, today);
  if (wantUpdate) { writeRef("plan-" + variant, viaJson(res)); console.log(`эталон «План, вариант ${variant}» обновлён: месяцев ${ms.length}`); return null; }
  const a0 = readRef("plan-" + variant), b0 = viaJson(res);
  needRef(a0, "plan-" + variant);
  const a = anon(a0) as typeof a0, b = anon(b0) as typeof b0; // имена продавцов не сравниваются
  let ok = 0, n = 0; const bad: string[] = [];
  const same = (x: unknown, y: unknown): boolean => {
    if (typeof x === "number" && typeof y === "number") return Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x));
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => same(v, y[i]));
    if (x && y && typeof x === "object" && typeof y === "object") { const kx = Object.keys(x as object), ky = Object.keys(y as object); return kx.length === ky.length && kx.every((k) => same((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k])); }
    return x === y;
  };
  const cmp = (k: string, x: unknown, y: unknown) => { n++; if (same(x, y)) ok++; else bad.push(`${k}: было ${JSON.stringify(x)} · стало ${JSON.stringify(y)}`); };
  const flat = (pre: string, x: Record<string, unknown>, y: Record<string, unknown>) => { for (const k of new Set([...Object.keys(x || {}), ...Object.keys(y || {})])) cmp(`${pre} ${k}`, (x || {})[k], (y || {})[k]); };
  const fail = (m: string) => { n++; bad.push(m); };
  cmp("месяцы", a.months, b.months);
  { const { today: _t, ...bTop } = b; walkKeys("", a, bTop, fail, () => {}); } // набор верхних ключей («plan …», главная); today в эталоне нет и не сверялся
  for (const m of new Set<string>([...a.months, ...b.months])) {
    const x = a["plan " + m], y = b["plan " + m];
    if (!x || !y) continue;
    walkKeys(m, x, y, fail, (k) => {
      if (k === "points" && x[k] && y[k]) { cmp(`${m} точек`, x[k].length, y[k].length); for (let i = 0; i < Math.max(x[k].length, y[k].length); i++) flat(`${m} точка ${(y[k][i] ?? x[k][i]).sl}`, x[k][i], y[k][i]); }
      else if (k === "hero" && x[k] && y[k]) flat(`${m} hero`, x[k], y[k]);
      else if (k === "pointStats" || k === "S" || k === "shares") flat(`${m} ${k}`, x[k], y[k]);
      else cmp(`${m} ${k}`, x[k], y[k]);
    });
  }
  const hx = a.home, hy = b.home;
  walkKeys("главная", hx, hy, fail, (k) => {
    if (Array.isArray(hy[k]) && Array.isArray(hx[k])) { cmp(`главная ${k}: число`, hx[k].length, hy[k].length); for (let i = 0; i < Math.max(hx[k].length, hy[k].length); i++) cmp(`главная ${k}[${i}]`, hx[k][i], hy[k][i]); }
    else cmp(`главная ${k}`, hx[k], hy[k]);
  });
  return { ok, n, bad };
}

let ok = 0, n = 0; const bad: string[] = [];
for (const v of arg ? [arg] : ["a", "b"]) { const r = run(v); if (!r) continue; console.log(`вариант ${v}: совпало ${r.ok} из ${r.n}`); ok += r.ok; n += r.n; bad.push(...r.bad.map((x) => v + ": " + x)); }
if (wantUpdate) process.exit(0);
finish(ok, n, bad, 1000);
