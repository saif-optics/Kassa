// «Линзы по дням»: столбики штук, линия средней цены, воскресенья — серые.
import { useState } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DUR, useReducedMotion } from "@/lib/motion";
import { useIsPhone } from "@/lib/useMedia";
import { dLong, dShort, fmt, fmtM } from "../analytics/util";

export interface DayP { d: string; u: number; avg: number | null; off: boolean }
const TICK = { fontSize: 11, fill: "var(--muted-foreground)" };

function Tip({ active, payload }: { active?: boolean; payload?: { payload: DayP }[] }) {
  const b = active && payload?.[0]?.payload; if (!b) return null;
  return <div className="glass rounded-xl px-3 py-2 text-xs"><b>{dLong(b.d)}{b.off ? " · выходной" : ""}</b><div className="num mt-0.5">{fmt(b.u)} шт</div>{b.avg != null && <div className="num">ср. цена {fmt(Math.round(b.avg))} сум</div>}</div>;
}

export function DaysChart({ data }: { data: DayP[] }) {
  const phone = useIsPhone(), reduce = useReducedMotion(), dur = DUR.land * 1000;
  const mx = Math.max(0, ...data.map((b) => b.u)), best = mx > 0 ? data.findIndex((b) => b.u === mx) : -1;
  const [sel, setSel] = useState<string | null>(null);
  const cur = data.find((b) => b.d === sel) ?? data[best];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: "var(--chart-2)" }} />штук в день</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-0 w-3 border-t-2" style={{ borderColor: "var(--chart-4)" }} />средняя цена</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-muted-foreground/40" />выходной</span>
      </div>
      {cur && <p className="pz-s num -mt-0.5 text-foreground" aria-live="polite"><b>{dShort(cur.d)}</b>{cur.off ? " (выходной)" : ""} · {fmt(cur.u)} шт{cur.avg != null ? ` · ср. цена ${fmt(Math.round(cur.avg))} сум` : ""}<span className="text-muted-foreground"> · нажмите на день</span></p>}
      <div className="min-h-[170px] flex-1" role="img" aria-label="Линзы по дням: штуки и средняя цена">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%" onClick={(st: { activeTooltipIndex?: number | string | null }) => { const i = Number(st?.activeTooltipIndex); if (Number.isInteger(i) && data[i]) setSel(data[i].d); }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="d" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={phone ? 22 : 8} tick={TICK} tickFormatter={(d: string) => String(+d.slice(8))} />
            <YAxis yAxisId="u" width={phone ? 28 : 36} tickLine={false} axisLine={false} tick={TICK} tickCount={4} allowDecimals={false} />
            <YAxis yAxisId="p" orientation="right" width={phone ? 40 : 50} tickLine={false} axisLine={false} tick={TICK} tickCount={4} tickFormatter={(v: number) => fmtM(v)} />
            <Tooltip content={<Tip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
            <Bar yAxisId="u" dataKey="u" radius={[4, 4, 0, 0]} isAnimationActive={!reduce} animationDuration={dur}
              label={(p: { x?: number | string; y?: number | string; width?: number | string; index?: number }) => (p.index === best ? <text x={+(p.x ?? 0) + +(p.width ?? 0) / 2} y={+(p.y ?? 0) - 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--foreground)">{data[best].u}</text> : <g />)}>
              {data.map((b) => <Cell key={b.d} fill={b.off ? "var(--muted-foreground)" : "var(--chart-2)"} fillOpacity={b.off ? 0.45 : 1} stroke={b.d === cur?.d ? "var(--foreground)" : "none"} strokeWidth={1.5} />)}
            </Bar>
            <Line yAxisId="p" dataKey="avg" type="monotone" stroke="var(--chart-4)" strokeWidth={2} dot={false} connectNulls isAnimationActive={!reduce} animationDuration={dur} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
