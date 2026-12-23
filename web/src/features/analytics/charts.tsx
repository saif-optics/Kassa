// Графики Аналитики, Линз и Склада на Recharts: линия, столбцы, группы столбцов, кольцо, водопад, Парето, мини-линия и полосы.
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useState } from "react";
import { DUR } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useIsPhone } from "@/lib/useMedia";
import { goProps } from "@/lib/go";
import { useSalesDest } from "./link";
import type { Bar as HBar } from "./base";
import { fmt, fmtM, niceStep } from "./util";

const TICK = { fontSize: 11, fill: "var(--muted-foreground)" };
const GRID = "var(--border)";
const TT = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12.5, boxShadow: "var(--shadow)" }, labelStyle: { color: "var(--muted-foreground)", fontSize: 11.5 }, itemStyle: { color: "var(--popover-foreground)" } };
const top = (mx: number) => { const step = niceStep(Math.max(1, mx) / 4); return Math.ceil(Math.max(1, mx) / step) * step; };

const lbl = (s: string) => (s === "—" ? "Без категории" : s);
export function None({ text = "Нет данных за период" }: { text?: string }) { return <p className="py-3 text-[13px] text-muted-foreground">{text}</p>; }

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean }[] }) {
  return <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">{items.map((i) => <span key={i.label} className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-[3px]" style={{ background: i.color, opacity: i.dash ? 0.55 : 1 }} />{i.label}</span>)}</div>;
}

export function Spark({ vals, color = "var(--primary)", light }: { vals: number[]; color?: string; light?: boolean }) {
  if (!vals || vals.length < 2) return null;
  const data = vals.map((v, i) => ({ i, v }));
  return <div className="h-6 w-16 shrink-0" aria-hidden><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 3, bottom: 3, left: 1, right: 1 }}><Line type="monotone" dataKey="v" stroke={light ? "rgb(255 255 255 / 0.95)" : color} strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>;
}
export function MiniRing({ p, color = "var(--primary)", light }: { p: number; color?: string; light?: boolean }) {
  const R = 20, C = 2 * Math.PI * R, v = Math.max(0, Math.min(1, p));
  return (
    <svg viewBox="0 0 52 52" className="size-12 shrink-0" aria-hidden>
      <circle cx="26" cy="26" r={R} fill="none" strokeWidth="6" stroke={light ? "rgb(255 255 255 / 0.3)" : "var(--border)"} />
      <circle cx="26" cy="26" r={R} fill="none" strokeWidth="6" strokeLinecap="round" stroke={light ? "var(--primary-foreground)" : color} strokeDasharray={`${C * v} ${C}`} transform="rotate(-90 26 26)" />
      <text x="26" y="29.5" textAnchor="middle" fontSize="10.5" fontWeight="600" fill={light ? "var(--primary-foreground)" : "currentColor"}>{Math.round(p * 100)}%</text>
    </svg>
  );
}

const box = (h: number | "fill") => (h === "fill" ? { flex: "1 1 0", minHeight: 120 } : { height: h });

export function LineC({ labels, series, h = 280 }: { labels: string[]; series: { name: string; color: string; vals: (number | null)[]; area?: boolean; dash?: boolean }[]; h?: number | "fill" }) {
  const phone = useIsPhone();
  if (!labels.length) return <None />;
  const data = labels.map((l, i) => { const o: Record<string, unknown> = { l }; series.forEach((s, k) => (o["s" + k] = s.vals[i])); return o; });
  const mx = Math.max(1, ...series.flatMap((s) => s.vals.filter((v): v is number => v != null && !isNaN(v)))), T = top(mx);
  return (
    <>
      <div style={box(h)}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="l" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={phone ? 40 : 18} />
            <YAxis tick={TICK} tickLine={false} axisLine={false} width={phone ? 46 : 60} domain={[0, T]} tickFormatter={(v: number) => fmtM(v)} />
            <Tooltip {...TT} formatter={(v: unknown, n: unknown) => [fmt(+(v as number)), String(n)]} />
            {series.map((s, k) => s.area
              ? <Area key={k} type="monotone" name={s.name} dataKey={"s" + k} stroke={s.color} strokeWidth={2.5} fill={s.color} fillOpacity={0.12} dot={false} isAnimationActive={false} connectNulls={false} />
              : <Line key={k} type="monotone" name={s.name} dataKey={"s" + k} stroke={s.color} strokeWidth={s.dash ? 2 : 2.5} strokeDasharray={s.dash ? "5 4" : undefined} dot={false} isAnimationActive={false} connectNulls={false} />)}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: s.dash ? "var(--chart-5)" : s.color, dash: s.dash }))} />}
    </>
  );
}

export function BarsC({ labels, vals, colors, color = "var(--chart-2)", hl, fmtV = fmt, lblV, h = 200 }: { labels: string[]; vals: number[]; colors?: string[]; color?: string; hl?: boolean; fmtV?: (v: number) => string; lblV?: (v: number) => string; h?: number | "fill" }) {
  const phone = useIsPhone();
  if (!labels.length) return <None />;
  const best = vals.indexOf(Math.max(...vals));
  const data = labels.map((l, i) => ({ l, v: vals[i] }));
  const small = labels.length <= 8;
  const dup = labels.some((l, i) => i > 0 && labels[i - 1] === l); // подряд идущие записи одного дня — подпись только у первой
  return (
    <div style={box(h)}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 18, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="l" tick={TICK} tickLine={false} axisLine={false} interval={dup && labels.length <= 24 ? 0 : "preserveStartEnd"} minTickGap={phone ? 28 : 10} tickFormatter={(v: string, i: number) => (dup && i > 0 && labels[i - 1] === v ? "" : v)} />
          <YAxis tick={TICK} tickLine={false} axisLine={false} width={phone ? 46 : 60} tickFormatter={(v: number) => (lblV ? lblV(v) : fmtM(v))} />
          <Tooltip {...TT} cursor={{ fill: "var(--muted)" }} formatter={(v: unknown) => [fmtV(+(v as number)), ""]} separator="" />
          <Bar dataKey="v" radius={[5, 5, 0, 0]} maxBarSize={44} isAnimationActive={false} label={small ? { position: "top", fontSize: 10, fill: "var(--foreground)", formatter: (v: unknown) => (+(v as number) ? (lblV || fmtM)(+(v as number)) : "") } : undefined}>
            {data.map((_, i) => <Cell key={i} fill={colors ? colors[i] : hl && i === best ? "var(--primary)" : color} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function GroupBarsC({ labels, series, h }: { labels: string[]; series: { name: string; color: string; vals: number[]; dash?: boolean }[]; h?: "fill" }) {
  const phone = useIsPhone();
  if (!labels.length) return <None />;
  const data = labels.map((l, i) => { const o: Record<string, unknown> = { l }; series.forEach((s, k) => (o["s" + k] = s.vals[i] || 0)); return o; });
  return (
    <>
      <div className={h ? undefined : "h-[260px]"} style={h ? box(h) : undefined}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 16, right: 6, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="l" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={phone ? 28 : 10} />
            <YAxis tick={TICK} tickLine={false} axisLine={false} width={phone ? 46 : 60} tickFormatter={(v: number) => fmtM(v)} />
            <Tooltip {...TT} cursor={{ fill: "var(--muted)" }} formatter={(v: unknown, n: unknown) => [fmt(+(v as number)), String(n)]} />
            {series.map((s, k) => <Bar key={k} name={s.name} dataKey={"s" + k} fill={s.dash ? "var(--chart-5)" : s.color} fillOpacity={s.dash ? 0.45 : 1} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend items={series.map((s) => ({ label: s.name, color: s.dash ? "var(--chart-5)" : s.color, dash: s.dash }))} />
    </>
  );
}

/** pay — подписи это способы оплаты: строка ведёт в «Продажи» за период (фильтра по оплате в Продажах нет) */
export function DonutC({ items, center, sub, pay }: { items: { label: string; value: number; color: string; valTxt?: string }[]; center: string; sub?: string; pay?: boolean }) {
  const dest = useSalesDest(), to = pay ? dest() : null;
  const [hov, setHov] = useState(false); // хуки — до раннего return
  const it = items.filter((i) => i.value > 0); if (!it.length) return <None />;
  const tot = it.reduce((a, i) => a + i.value, 0);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div className="relative size-[132px] shrink-0" onMouseLeave={() => setHov(false)}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={it} dataKey="value" nameKey="label" innerRadius={44} outerRadius={64} paddingAngle={it.length > 1 ? 1.5 : 0} stroke="none" isAnimationActive={false} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}>
              {it.map((i, k) => <Cell key={k} fill={i.color} />)}
            </Pie>
            <Tooltip {...TT} position={{ x: 140, y: 0 }} formatter={(v: unknown, n: unknown) => [`${fmt(+(v as number))} (${Math.round((+(v as number) / tot) * 100)}%)`, String(n)]} />
          </PieChart>
        </ResponsiveContainer>
        <div className={cn("pointer-events-none absolute inset-0 grid place-content-center text-center leading-tight transition-opacity", hov && "opacity-0")} style={{ transitionDuration: DUR.fast + "s" }}>
          <b className={cn("num font-semibold", center.length > 7 ? "text-[13px]" : "text-[16px]")}>{center}</b>{sub && <small className="text-[11.5px] text-muted-foreground">{sub}</small>}
        </div>
      </div>
      <div className="flex min-w-[200px] flex-1 flex-col gap-1.5 text-[13px]">
        {it.map((i) => <div key={i.label} {...(to ? goProps(to, `продажи, оплата: ${i.label}`) : {})} className={cn("flex items-center justify-between gap-3", to && "-mx-1.5 cursor-pointer rounded-lg px-1.5 py-0.5 outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-primary/40")}><span className="inline-flex min-w-0 items-center gap-2"><i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: i.color }} /><span className="leading-tight">{lbl(i.label)}</span></span><span className="num shrink-0 text-muted-foreground">{i.valTxt != null ? i.valTxt : fmtM(i.value)} · {Math.round((i.value / tot) * 100)}%</span></div>)}
      </div>
    </div>
  );
}

/** pts — подписи строк это точки: строка ведёт в «Продажи» этой точки */
export function HBars({ items, rank, dot, cols, pts }: { items: HBar[]; rank?: boolean; dot?: boolean; cols?: boolean; pts?: boolean }) {
  const dest = useSalesDest();
  if (!items.length) return <None />;
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  return (
    <div className={cols ? "grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3"}>
      {items.map((i, k) => (
        <div key={i.label + k} {...(pts && dest(i.label) ? goProps(dest(i.label)!, `продажи точки ${i.label}`) : {})} className={cn("grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5", pts && dest(i.label) && "-mx-1.5 max-sm:min-h-11 max-sm:content-center cursor-pointer rounded-lg px-1.5 py-0.5 outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-primary/40")}>
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[13.5px]">
            {rank && <span className="num grid size-5 shrink-0 place-items-center self-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">{k + 1}</span>}
            {dot && i.color && <i className="size-2.5 shrink-0 self-center rounded-full" style={{ background: i.color }} />}
            <span className="line-clamp-2 min-w-0 break-words">{lbl(i.label)}</span>{i.sub && <span className="text-[12px] text-muted-foreground">{i.sub}</span>}
          </span>
          <span className="num text-[13.5px] font-semibold">{i.valTxt != null ? i.valTxt : fmt(i.value)}</span>
          <div className="col-span-2 h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: Math.max(0, i.value) / max * 100 + "%", background: i.color || "var(--primary)" }} /></div>
        </div>
      ))}
    </div>
  );
}

/** подпись столбика в две строки: длинная (больше 7 знаков) делится по первому пробелу — «Наличные / продажи» */
const split2 = (t: string) => { const i = t.indexOf(" "); return t.length > 7 && i > 0 ? [t.slice(0, i), t.slice(i + 1)] : [t]; };
function Tick2({ x, y, payload, fs = 11.5 }: { x?: number; y?: number; payload?: { value?: unknown }; fs?: number }) {
  const lines = split2(String(payload?.value ?? ""));
  return <text x={x} y={(y || 0) + 10} textAnchor="middle" fill={TICK.fill} fontSize={fs} letterSpacing={fs < 11 ? "-.02em" : undefined}>{lines.map((l, k) => <tspan key={k} x={x} dy={k ? 13 : 0}>{l}</tspan>)}</text>;
}
/** all — подписи всех столбиков (без пропуска налезающих): ширину под них даёт родитель (лесенки «Финансов» с прокруткой вбок);
 *  tip — куда выводить подсказку вместо места у столбика (на телефоне — над графиком: внутри прокрутки её обрезает край). Столбик с нулём не рисуется */
export function WaterfallC({ steps, h, all, tip }: { steps: { label: string; value: number; type: "start" | "minus" | "total" }[]; h?: "fill"; all?: boolean; tip?: HTMLElement | null }) {
  const phone = useIsPhone(), yw = phone ? 46 : 60;
  // есть подпись в две строки — оси место на вторую строку, иначе она наезжает на суммы под столбиками («До кред.» на «284 млн»)
  const axH = steps.some((s) => split2(s.label).length > 1) ? 46 : 36;
  let run = 0;
  const data = steps.map((s) => {
    let lo: number, hi: number, col: string;
    if (s.type === "start" || s.type === "total") { lo = 0; hi = s.value; run = s.value; col = s.type === "total" ? "var(--primary)" : "var(--chart-2)"; }
    else { const nr = run + s.value; lo = Math.min(run, nr); hi = Math.max(run, nr); run = nr; col = s.value < 0 ? "var(--minus)" : "var(--plus)"; }
    return { l: s.label, base: lo, d: hi - lo, v: s.value, col };
  });
  return (
    <div className={h ? "flex min-h-0 flex-1 flex-col" : "h-[260px]"} style={h ? { minHeight: 150 } : undefined}>
      <div className={h ? "min-h-0 flex-1" : "h-[calc(100%-2rem)]"}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 22, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="l" tick={{ ...TICK, fontSize: 11.5 }} tickLine={false} axisLine={false} {...(all ? { interval: 0, height: axH, tick: <Tick2 fs={steps.length > 13 ? 10.5 : 11.5} /> } : {})} />
          <YAxis tick={TICK} tickLine={false} axisLine={false} width={yw} tickFormatter={(v: number) => fmtM(v)} />
          <Tooltip {...TT} portal={tip} cursor={{ fill: "var(--muted)" }} formatter={(_: unknown, __: unknown, p: { payload?: { v: number } }) => [fmt(p.payload?.v || 0), ""]} separator="" />
          <Bar dataKey="base" stackId="w" fill="transparent" tooltipType="none" isAnimationActive={false} />
          <Bar dataKey="d" stackId="w" radius={[5, 5, 0, 0]} maxBarSize={70} minPointSize={(_, i) => (data[i]?.v ? 4 : 0)} isAnimationActive={false} label={{ position: "top", fontSize: 10.5, fill: "var(--foreground)", formatter: (_: unknown) => "" }}>
            {data.map((x, i) => <Cell key={i} fill={x.col} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      </div>
      {/* суммы — ровно под своими столбиками: отступ слева = ширина оси Y, справа = поле графика; в две строки — число, ниже «млн»/«тыс»,
          чтобы соседние суммы не слипались («479 млн−167 млн») на узких столбиках */}
      <div className="-mt-1 grid text-center text-[12px] leading-[1.15] font-semibold whitespace-nowrap num" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`, paddingLeft: yw, paddingRight: 6 }}>{steps.map((s, i) => {
        const t = fmtM(Math.abs(s.value)), k = t.indexOf(" ");
        return <span key={s.label + i} className="flex min-w-0 flex-col items-center"><span>{s.value < 0 ? "−" : ""}{k > 0 ? t.slice(0, k) : t}</span><span className="text-[10.5px] font-medium text-muted-foreground">{k > 0 ? t.slice(k + 1) : "\u00a0"}</span></span>;
      })}</div>
    </div>
  );
}

export function ParetoC({ items }: { items: { k: string; r: number; cs: number; abc: "A" | "B" | "C" }[] }) {
  const phone = useIsPhone();
  const it = items.slice(0, 30); if (!it.length) return <None />;
  const col = (a: string) => (a === "A" ? "var(--primary)" : a === "B" ? "var(--chart-2)" : "var(--border)");
  const data = it.map((x, i) => ({ l: String(i + 1), name: x.k, r: x.r, cs: Math.round(x.cs * 100), abc: x.abc }));
  return (
    <>
      <div className="h-[280px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 6, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="l" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={phone ? 20 : 8} />
            <YAxis yAxisId="a" tick={TICK} tickLine={false} axisLine={false} width={phone ? 46 : 60} tickFormatter={(v: number) => fmtM(v)} />
            <YAxis yAxisId="b" orientation="right" domain={[0, 100]} tick={TICK} tickLine={false} axisLine={false} width={34} tickFormatter={(v: number) => v + "%"} />
            <Tooltip {...TT} cursor={{ fill: "var(--muted)" }} labelFormatter={(_, p) => { const x = (p as unknown as { payload?: { name?: string } }[])?.[0]?.payload; return x?.name || ""; }} formatter={(v: unknown, n: unknown, p: { payload?: { abc?: string } }) => (n === "cs" ? [v + "%", "накоплено"] : [fmt(+(v as number)) + " · класс " + (p.payload?.abc || ""), "выручка"])} />
            <Bar yAxisId="a" dataKey="r" radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false}>{data.map((x, i) => <Cell key={i} fill={col(x.abc)} />)}</Bar>
            <Line yAxisId="b" dataKey="cs" stroke="var(--foreground)" strokeWidth={1.6} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ label: "A — 80% выручки", color: "var(--primary)" }, { label: "B — следующие 15%", color: "var(--chart-2)" }, { label: "C — остальные 5%", color: "var(--border)" }, { label: "накопленная доля", color: "var(--foreground)" }]} />
    </>
  );
}
