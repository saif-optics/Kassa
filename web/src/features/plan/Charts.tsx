// «Темп по дням» (столбики на всю высоту блока) и таблица «По неделям».
import { Bar as RBar, BarChart, CartesianGrid, Cell, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Scroll } from "../analytics/Puzzle";
import { Bar } from "./parts";
import { DUR } from "@/lib/motion";
import { useIsPhone } from "@/lib/useMedia";
import { dLong, dShort, fmt, fmtM, type DayBar, type WeekRow } from "./logic";

/** миллионы с десятыми: 62,4 */
export const mln1 = (n: number) => (n / 1e6).toFixed(1).replace(".", ",");

function Tip({ active, payload }: { active?: boolean; payload?: { payload: DayBar }[] }) {
  const b = active && payload?.[0]?.payload; if (!b) return null;
  return <div className="glass rounded-xl px-3 py-2 text-xs"><b>{dLong(b.d)}</b><div className="num mt-0.5">{b.off ? "выходной" : fmt(b.v) + " сум"}</div></div>;
}

const TODAY = "color-mix(in srgb, var(--primary) 60%, white)", TODAY_OK = "color-mix(in srgb, var(--plus) 60%, white)";

export function DaysChart({ bars, tgt, need }: { bars: DayBar[]; tgt: number; need: number | null }) {
  const phone = useIsPhone();
  const top = Math.max(tgt * 1.25, ...bars.map((b) => b.v), 1);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-primary" />выручка дня</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-plus" />план дня выполнен</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-0 w-3 border-t-2 border-dashed border-foreground/60" />план в день {fmtM(tgt)}</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-muted-foreground/40" />выходной</span>
      </div>
      <div className="min-h-[170px] flex-1" role="img" aria-label="Выручка по дням и план">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            {bars.filter((b) => b.off).map((b) => <ReferenceArea key={b.d} x1={b.d} x2={b.d} fill="var(--muted)" fillOpacity={0.7} ifOverflow="visible" />)}
            <XAxis dataKey="d" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={phone ? 22 : 8} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickFormatter={(d: string) => String(+d.slice(8))} />
            <YAxis domain={[0, top]} width={phone ? 40 : 50} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickFormatter={(v: number) => fmtM(v)} tickCount={4} />
            <Tooltip content={<Tip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
            <ReferenceLine y={tgt} stroke="var(--foreground)" strokeDasharray="5 5" strokeOpacity={0.6} />
            {need != null && need > tgt && <ReferenceLine y={Math.min(top, need)} stroke="var(--minus)" strokeDasharray="2 4" label={{ value: `нужно теперь ${fmtM(need)}`, position: "insideTopLeft", fontSize: 11, fill: "var(--minus)" }} />}
            <RBar dataKey="v" radius={[4, 4, 0, 0]} isAnimationActive animationDuration={DUR.land * 1000}>
              {bars.map((b) => <Cell key={b.d} fill={b.today ? (b.ok ? TODAY_OK : TODAY) : b.ok ? "var(--plus)" : "var(--primary)"} />)}
            </RBar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const th = "pb-1.5 text-[11px] font-semibold tracking-[.06em] text-muted-foreground uppercase";
/** разница: тыс. или млн с нужной точностью, без «+0,0» */
const diffText = (n: number) => { const a = Math.abs(n), sg = n > 0 ? "+" : "−"; if (a < 500) return "0"; if (a >= 1e6) return sg + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(".", ",") + " млн"; return sg + Math.round(a / 1e3) + " тыс"; };
export function WeeksTable({ weeks: all }: { weeks: WeekRow[] }) {
  const weeks = all.filter((w) => w.wd > 0); // неделя без рабочих дней — не показываем
  const plan = weeks.reduce((a, w) => a + w.plan, 0), fact = weeks.reduce((a, w) => a + (w.fut ? 0 : w.fact), 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Scroll>
        <table className="num w-full border-collapse text-[13.5px] @max-[639px]/main:text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-[var(--bg)]"><tr><th className={th + " pl-1.5 text-left"}>Неделя</th><th className={th + " pl-2 text-right @max-[639px]/main:hidden"}>Раб. дн.</th><th className={th + " pl-2 text-right"}>План</th><th className={th + " pl-2 text-right"}>Факт</th><th className={th + " pl-2 text-right"}>Разница</th><th className={th + " w-[84px] @max-[1499px]/main:hidden"} /></tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.from} className={"border-t border-border" + (w.cur ? " bg-primary/10" : "")}>
                <td className="py-1.5 pl-1.5 font-semibold whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">{w.cur && <i aria-label="текущая неделя" className="inline-block size-1.5 shrink-0 rounded-full bg-primary @min-[640px]/main:hidden" />}{dShort(w.from)}–{dShort(w.to)}{w.cur && <span className="ml-0 text-[12px] font-medium text-primary @max-[639px]/main:hidden">· сейчас</span>}</span>
                  <span className="block text-[11px] leading-tight font-normal text-muted-foreground @min-[640px]/main:hidden">{w.wd} раб. дн.</span>
                </td>
                <td className="py-1.5 pl-2 text-right text-muted-foreground @max-[639px]/main:hidden">{w.wd}</td>
                <td className="py-1.5 pl-2 text-right">{mln1(w.plan)}</td>
                <td className="py-1.5 pl-2 text-right">{w.fut ? "—" : mln1(w.fact)}</td>
                <td className={"py-1.5 pl-2 text-right font-semibold whitespace-nowrap " + (w.fut ? "text-muted-foreground" : w.diff >= 0 ? "text-plus" : "text-minus")}>{w.fut ? "—" : diffText(w.diff)}</td>
                <td className="py-1.5 pl-3 @max-[1499px]/main:hidden"><Bar v={w.ratio} color={w.plan && w.fact >= w.plan ? "var(--plus)" : "var(--primary)"} h={7} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      <div className="num flex shrink-0 flex-wrap justify-between gap-x-4 border-t border-border pt-2 text-[13px] font-semibold"><span>Итого</span><span><span className="font-normal text-muted-foreground">план </span>{mln1(plan)}<span className="font-normal text-muted-foreground"> · факт </span>{mln1(fact)}</span></div>
    </div>
  );
}
