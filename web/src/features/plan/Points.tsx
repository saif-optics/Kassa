// «Точки и продавцы»: карточки по одной на ряд пазла — аватар, место, продано и план, полоска, выполнено/прогноз/оправа+линзы, чеки.
// Нужно в день/неделю и скидки: на телефоне и планшете — второй строкой в карточке, на компьютере — по кнопке ▾ (поверх карточки).
// Выход в ноль (если рассчитан в «Окупаемости»): риска на полосе и строка под ней; на компьютере строка встаёт вместо «чеков», чеки — по кнопке ▾.
import { useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { goProps } from "@/lib/go";
import { useCanGo } from "@/lib/access";
import { cn } from "@/lib/utils";
import { Scroll } from "../analytics/Puzzle";
import { Bar } from "./parts";
import { fmt, fmtM, pctF, plColor, type PlanBe, type PlanCalc, type PointRow } from "./logic";

const PCOL = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
export const pointColor = (points: string[], p: string) => { const i = points.indexOf(p); return PCOL[(i < 0 ? points.length : i) % PCOL.length]; };

/** место: золото, серебро, бронза — через токены темы */
const MEDAL = ["var(--warn)", "var(--muted-foreground)", "var(--chart-4)"];

const Cell = ({ k, v, color }: { k: string; v: string; color?: string }) => (
  <div className="min-w-0"><span className="block truncate text-[11px] leading-tight text-muted-foreground">{k}</span><b className="num block whitespace-nowrap text-[13.5px]" style={color ? { color } : undefined}>{v}</b></div>
);

/** строка выхода в ноль точки простыми словами; «безубыточность» — только в подсказке */
export function BeText({ b, className }: { b: PlanBe; className?: string }) {
  const ok = "text-plus", bad = "text-minus";
  let l1: React.ReactNode, l2: React.ReactNode = null;
  if (b.future) l1 = <span className="text-muted-foreground">В ноль нужно {fmtM(b.be)} · месяц не начался</span>;
  else if (b.passed) l1 = <span className={ok}>в плюсе на {fmtM(b.fact - b.be)}</span>;
  else if (b.past) l1 = <span className={bad}>в ноль не вышла, не хватило {fmtM(b.be - b.fact)}</span>;
  else {
    l1 = <span>до нуля не хватает <b>{fmtM(b.left)}</b> · нужно <b>{fmtM(b.needDay)}</b> в день</span>;
    l2 = b.fcPass ? <span className={ok}>по прогнозу выйдет в ноль</span> : <span className={bad}>по прогнозу не хватит ещё {fmtM(b.short)}</span>;
  }
  return (
    <div className={cn("num flex min-w-0 flex-col text-[12px] leading-[1.15]", className)} title={`Безубыточность ${fmt(b.be)} · продано ${fmt(b.fact)} · прогноз ${fmt(b.forecast)}`}>
      <span className="truncate">{l1}</span>{l2 && <span className="truncate">{l2}</span>}
    </div>
  );
}

function Card({ r, K, col, rank, dest, be }: { r: PointRow; K: PlanCalc; col: string; rank: boolean; dest: { tab: string; params: Record<string, string> }; be?: PlanBe }) {
  const [open, setOpen] = useState(false), link = useCanGo()(dest); // без права на «Продажи» карточка не ссылка
  const checks = <div className="num truncate text-[12px] text-muted-foreground">чеков · средний чек <b className="text-foreground">{r.n} · {fmt(r.avg)}</b></div>;
  const fc = r.pt ? plColor(K.past ? r.st.pct : r.st.fpct) : "var(--primary)";
  const extra = (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
      <Cell k="Нужно в день" v={r.pt && !K.past ? fmt(r.st.needDay) : "—"} />
      <Cell k="Нужно в неделю" v={r.pt && !K.past ? fmt(r.st.needWeek) : "—"} />
      <Cell k="Скидки" v={fmt(r.disc)} />
      <Cell k="Доля скидок" v={pctF(r.dp)} />
      {be && <div className="col-span-2 @max-[1059px]/main:hidden">{checks}</div>}
    </div>
  );
  return (
    <section {...(link ? goProps(dest, `продажи точки ${r.p}`) : {})}
      className={cn("pz-i @min-[1060px]/main:h-[var(--rh)] @min-[1060px]/main:shrink-0", link && "cursor-pointer outline-none transition-[translate,box-shadow] focus-visible:ring-2 focus-visible:ring-primary/50 @min-[1060px]/main:hover:-translate-y-0.5 @min-[1060px]/main:hover:shadow-lg")}>
      <div className={cn("pz-in justify-between !gap-1 !py-2.5", be && "@min-[1060px]/main:!gap-[3px] @min-[1060px]/main:!py-2")}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full text-[14px] font-bold" style={{ background: `color-mix(in srgb, ${col} 20%, transparent)`, color: col }}>{(r.seller || r.p).charAt(0)}</span>
            <div className="min-w-0"><div className="truncate text-[15px] leading-tight font-bold">{r.seller || "Продавец не указан"}</div><div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground"><i className="size-2 shrink-0 rounded-full" style={{ background: col }} />{r.p}</div></div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {r.rank >= 0 && rank && <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-semibold" style={{ background: `color-mix(in srgb, ${MEDAL[Math.min(r.rank, 2)]} 18%, transparent)`, color: MEDAL[Math.min(r.rank, 2)] }}>{r.rank + 1} место</span>}
            <button type="button" aria-label="Нужно в день, скидки" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="grid size-7 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/50 @max-[1059px]/main:hidden">{open ? <X className="size-4" /> : <ChevronDown className="size-4" />}</button>
          </div>
        </div>
        <div className="flex items-baseline justify-between gap-2"><b className="num text-[21px] leading-none font-extrabold">{fmt(r.f)}</b><span className="num truncate text-[12.5px] text-muted-foreground">{r.pt ? "из " + fmt(r.pt) : "план не задан"}</span></div>
        <Bar v={r.pt ? r.st.pct : 0} mk={r.pt && !K.past && !K.future ? r.st.sched / r.pt : null} color={fc} h={8}
          be={be && be.mk != null ? { at: be.mk, over: be.over, color: be.passed ? "var(--plus)" : "var(--foreground)" } : null} />
        <div className="grid grid-cols-3 gap-2">
          <Cell k="выполнено" v={r.pt ? pctF(r.st.pct) : "—"} color={r.pt ? fc : undefined} />
          <Cell k="прогноз" v={r.pt ? pctF(r.st.fpct) : "—"} />
          <Cell k="оправа + линзы" v={r.fl == null ? "—" : pctF(r.fl)} />
        </div>
        {be ? <><BeText b={be} /><div className="@min-[1060px]/main:hidden">{checks}</div></> : checks}
        <div className="mt-1 border-t border-border pt-2 @min-[1060px]/main:hidden">{extra}</div>
      </div>
      {open && <div className="absolute inset-0 z-10 flex flex-col justify-center gap-3 rounded-[inherit] bg-[var(--bg)] p-4 @max-[1059px]/main:hidden" onClick={(e) => e.stopPropagation()}>
        <b className="text-[13px]">{r.seller || r.p} · {r.p}</b>{extra}
        <button type="button" onClick={() => setOpen(false)} className={cn("self-start text-[13px] font-semibold underline")}>Понятно</button>
      </div>}
    </section>
  );
}

export function Points({ rows, K, points, month, be = {} }: { rows: PointRow[]; K: PlanCalc; points: string[]; month: string; be?: Record<string, PlanBe> }) {
  if (!rows.length) return <div className="grid h-full place-items-center rounded-[var(--pr)] bg-[var(--piece)] p-6 text-center text-muted-foreground">Нет точек с планом</div>;
  const ranked = rows.filter((r) => r.pt).length > 1;
  const monthEnd = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10); // последний день месяца плана
  return (
    <Scroll>
      <div className="flex flex-col gap-[var(--pg)]">
        {rows.map((r) => <Card key={r.p} r={r} K={K} col={pointColor(points, r.p)} rank={ranked} be={be[r.p]} dest={{ tab: "sales", params: { point: r.p, from: month + "-01", to: monthEnd } }} />)}
      </div>
    </Scroll>
  );
}
