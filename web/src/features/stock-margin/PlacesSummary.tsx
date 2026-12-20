// Сводка «Остатки по местам»: над видами «Остатки Billz» и «Файл склада». Штуки «сейчас» = остаток на дату данных места − продажи с этой даты (placeSummary, logic.ts).
// Источник — файл склада и ежедневные данные Billz; свести их здесь не пытаемся. Нажатие на место (если передан onOpen) открывает «Файл склада» на нём.
import { motion } from "motion/react";
import { ChevronRight } from "lucide-react";
import { land } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Chip } from "@/components/Tile";
import { Skeleton } from "@/components/ui/skeleton";
import { fmt, fmtM, dShort } from "../analytics/util";
import { pointColor } from "../analytics/base";
import { Box } from "../stock-billz/parts";
import type { PlaceSum, PlacesSummary } from "./logic";

const NOPLACE = "Без места";
// число колонок на ≥1024 по числу мест (литералами, чтобы Tailwind их увидел); при большем числе мест — 3 и последняя плитка добирает ряд
const COLS: Record<number, string> = { 1: "@min-[1024px]/main:grid-cols-1", 2: "@min-[1024px]/main:grid-cols-2", 3: "@min-[1024px]/main:grid-cols-3", 4: "@min-[1024px]/main:grid-cols-4", 5: "@min-[1024px]/main:grid-cols-5" };
const SPAN: Record<number, string> = { 1: "@min-[1024px]/main:col-span-1", 2: "@min-[1024px]/main:col-span-2", 3: "@min-[1024px]/main:col-span-3" };
const mln = (n: number) => fmtM(Math.round(n)).replace(/^([−-]?)(\d{4,})/, (_, g: string, x: string) => g + Number(x).toLocaleString("ru-RU"));
const CHIP = "h-auto min-h-6 py-0.5 text-[12px] leading-tight";
const NEG_HINT = "продано больше, чем числилось на эту дату — нужна проверка остатка";

/** пометки: старые данные, минус, нет цен (покупки и продажи — раздельно) */
function Marks({ r, dense }: { r: PlaceSum; dense?: boolean }) {
  if (!r.stale && !r.neg && !r.noCost && !r.noPrice) return null;
  return (
    <span className={cn("flex flex-wrap items-center gap-1", dense && "text-[12px]")}>
      {r.stale && <Chip tone="muted" className={CHIP}>данные от {dShort(r.from)} — нужна опись</Chip>}
      {r.neg > 0 && <span title={NEG_HINT}><Chip tone="warn" className={CHIP}>в минусе: {fmt(r.neg)} поз. ({fmt(r.negQ)} шт)</Chip></span>}
      {r.noCost > 0 && <Chip tone="warn" className={CHIP}>без цены покупки: {fmt(r.noCost)} поз.</Chip>}
      {r.noPrice > 0 && <Chip tone="warn" className={CHIP}>без цены продажи: {fmt(r.noPrice)} поз.</Chip>}
    </span>
  );
}

function Body({ r, color, dense }: { r: PlaceSum; color: string; dense: boolean }) {
  const hint = r.p === NOPLACE ? "место не указано" : r.src;
  const small = [`${fmt(r.pos)} поз.`, hint, r.from && r.p !== NOPLACE ? "остаток на " + dShort(r.from) : ""].filter(Boolean).join(" · ");
  return (
    <>
      {/* телефон и планшет: «● Место · N шт» одной строкой; от 1024 — название, под ним число */}
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 pr-5 @min-[1024px]/main:flex-col @min-[1024px]/main:items-start @min-[1024px]/main:gap-y-1.5">
        <span className="flex min-w-0 items-center gap-1.5"><i className="size-2.5 shrink-0 self-center rounded-full" style={{ background: color }} /><b className="truncate text-[15px]">{r.p}</b><span aria-hidden className="text-muted-foreground @min-[1024px]/main:hidden">·</span></span>
        <span className="num flex items-baseline gap-1 whitespace-normal leading-none font-extrabold tracking-[-0.02em]">
          <span className={cn("text-[22px] @min-[640px]/main:text-[26px]", dense ? "@min-[1024px]/main:text-[22px] @min-[1500px]/main:text-[28px]" : "@min-[1024px]/main:text-[28px] @min-[1500px]/main:text-[32px]")}>{fmt(r.qNow)}</span>
          <span className="text-[13px] font-semibold text-muted-foreground">шт</span>
        </span>
      </span>
      <span className="num flex flex-row flex-wrap gap-x-3 gap-y-0.5 text-[13px] leading-snug text-muted-foreground @min-[1024px]/main:flex-col">
        <span>розница <b className="text-foreground">{mln(r.retailNow)}</b></span>
        <span>закупка <b className="text-foreground">{mln(r.costNow)}</b></span>
      </span>
      <Marks r={r} />
      {(small || r.sold > 0) && <span className="text-[11.5px] leading-snug text-muted-foreground">{small}{r.sold > 0 && <>{small ? " · " : ""}продано с {r.from ? dShort(r.from) : "даты данных места"}: {fmt(r.sold)} шт</>}</span>}
    </>
  );
}

export function PlacesSummaryBlock({ s, places, onOpen, billz }: { s: PlacesSummary; places: string[]; onOpen?: (p: string) => void; billz?: string[] }) {
  const n = s.rows.length, lg = n <= 5 ? Math.max(1, n) : 3, rest = n > 5 ? n % 3 : 0, dense = n >= 5;
  const cell = "group relative flex min-w-0 flex-col gap-1 rounded-2xl border border-foreground/8 bg-foreground/[0.03] p-3 text-left @min-[640px]/main:gap-1.5 @min-[640px]/main:p-3.5";
  const t = s.total;
  const tot = [
    <span key="r">розница <b className="text-foreground">{mln(t.retailNow)}</b></span>, <span key="c">закупка <b className="text-foreground">{mln(t.costNow)}</b></span>,
    ...(t.sold > 0 ? [<span key="s">продано с дат данных мест: {fmt(t.sold)} шт</span>] : []),
    ...(t.stale ? [<span key="o">есть данные старше 30 дней — нужна опись</span>] : []),
    ...(t.neg > 0 ? [<span key="n" title={NEG_HINT}>в минусе: {fmt(t.neg)} поз. ({fmt(t.negQ)} шт)</span>] : []),
    ...(t.noCost > 0 ? [<span key="nc">без цены покупки: {fmt(t.noCost)} поз.</span>] : []),
    ...(t.noPrice > 0 ? [<span key="np">без цены продажи: {fmt(t.noPrice)} поз.</span>] : []),
  ];
  return (
    <Box i={0} title="Остатки по местам" sub="по файлу склада и ежедневным данным Billz · остаток на дату данных минус продажи с этой даты"
      info="«Сейчас» — остаток на дату данных места (по файлу склада и ежедневным данным Billz) минус продажи с этой даты. «Розница» — штуки × цена продажи, «закупка» — штуки × цена покупки. Нажмите место, чтобы открыть его товары в файле склада.">
      {billz && <p className="-mt-1 text-[12px] leading-snug text-muted-foreground">Плитки ниже — только Billz ({billz.join(", ")}) на выбранную дату; здесь — все места</p>}
      <div className={cn("grid grid-cols-1 gap-2 @min-[640px]/main:gap-3", n === 3 ? "@min-[640px]/main:grid-cols-3" : n === 5 ? "@min-[640px]/main:grid-cols-6" : "@min-[640px]/main:grid-cols-2", COLS[lg])}>
        {s.rows.map((r, i) => {
          const color = r.p === NOPLACE ? "var(--muted-foreground)" : pointColor(places, r.p);
          // последняя плитка добирает ряд: от 640 при нечётном числе мест (две колонки), от 1024 — при остатке от деления на три (больше пяти мест)
          // 5 мест от 640: 3+2 равной ширины (сетка из шести колонок), от 1024 — пять в ряд
          const last = i === n - 1, span = n === 5 ? cn(i < 3 ? "@min-[640px]/main:col-span-2" : "@min-[640px]/main:col-span-3", "@min-[1024px]/main:col-span-1") : n === 3 ? "" : last ? cn(n % 2 && "@min-[640px]/main:col-span-2", (n % 2 || rest) && SPAN[rest ? lg - rest + 1 : 1]) : "";
          return onOpen
            ? <motion.button key={r.p} type="button" {...land(i)} onClick={() => onOpen(r.p)}
              className={cn(cell, span, "cursor-pointer outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40")}>
              <ChevronRight aria-hidden className="absolute top-3 right-2.5 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
              <Body r={r} color={color} dense={dense} /><span className="sr-only">— открыть в файле склада</span></motion.button>
            : <motion.div key={r.p} {...land(i)} className={cn(cell, span)}><Body r={r} color={color} dense={dense} /></motion.div>;
        })}
      </div>
      <p className="num flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 border-t border-foreground/8 pt-2 text-[13px] text-muted-foreground">
        <b className="text-[15px] text-foreground">Всего</b><span aria-hidden>·</span><b className="text-[15px] text-foreground">{fmt(t.qNow)} шт</b>
        {tot.flatMap((x, i) => [<span key={"d" + i} aria-hidden>·</span>, x])}
      </p>
      {s.empty.length > 0 && <p className="text-[12.5px] leading-snug text-muted-foreground">{s.empty.map((e) => `${e.p} — ${e.src || "нет позиций"}`).join(" · ")}</p>}
    </Box>
  );
}

/** заглушка на время расчёта: та же рамка, высота близка к готовому блоку (без скачка вёрстки) */
export function PlacesSkeleton({ n = 4 }: { n?: number }) {
  return (
    <section aria-busy="true" aria-label="Остатки по местам считаются" className="glass flex min-w-0 flex-col gap-2 rounded-3xl p-4 @min-[640px]/main:rounded-[28px] @min-[640px]/main:px-6 @min-[640px]/main:py-[22px] @min-[1024px]/main:px-4 @min-[1024px]/main:py-[16px]">
      <h2 className="text-base leading-tight font-bold @min-[1500px]/main:text-lg">Остатки по местам</h2>
      <p className="-mt-1 text-[12.5px] leading-snug text-muted-foreground">считаю остатки…</p>
      <div className={cn("grid grid-cols-1 gap-2 @min-[640px]/main:grid-cols-2 @min-[640px]/main:gap-3", COLS[Math.min(5, n)])}>
        {Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-[112px] rounded-2xl @min-[640px]/main:h-[128px] @min-[1024px]/main:h-[168px]" />)}
      </div>
      <Skeleton className="h-8 rounded-xl" />
    </section>
  );
}
