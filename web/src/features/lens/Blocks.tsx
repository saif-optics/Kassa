// Блоки «пазла» Линз: виды, точки, бренды, прогрессивные, скидки, маржа, прибыль и доля маржи.
import { useState } from "react";
import { Pencil, ScanEye, TrendingUp, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Segments } from "@/components/Segments";
import { Glow, IconBox } from "@/components/TileDeco";
import { DUR, EASE, useReducedMotion } from "@/lib/motion";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { Bar, Chip, Piece, Scroll, type PieceProps } from "../analytics/Puzzle";
import { Dim } from "../analytics/parts";
import { fmt, fmtM, pctF, pl } from "../analytics/util";
import type { LG } from "./logic";
import { Ring } from "./Strip";

/** полосы видов: лидер списка «по количеству» — акцент, остальные — нейтральные, «Тип не указан» — самый тусклый (не меняются при переключении) */
const NEUTRAL = "color-mix(in srgb, var(--muted-foreground) 55%, transparent)", DIM = "color-mix(in srgb, var(--muted-foreground) 28%, transparent)";
export const kindColor = (k: string, lead: string | undefined) => (k === "Тип не указан" ? DIM : k === lead ? "var(--chart-1)" : NEUTRAL);
const ISO = "[&>.pz-in]:isolate";
const PH = "@min-[640px]/main:hidden"; // только телефон
const PAD = "@min-[1060px]/main:[&>.pz-in]:!py-3"; // ряд пазла невысокий: уже вертикальные поля
const ROW = "grid min-h-7 grid-cols-[minmax(56px,auto)_minmax(12px,1fr)_auto_auto_auto] items-center gap-x-1.5 text-[13.5px]";
const NP = "@max-[639px]/main:hidden"; // не телефон
type Pos = Pick<PieceProps, "d" | "join">;

/** полоска с плавным ростом */
function Fill({ v, color }: { v: number; color: string }) {
  const reduce = useReducedMotion();
  return (
    <div className="h-[7px] overflow-hidden rounded-full bg-muted">
      <motion.i className="block h-full origin-left rounded-full" style={{ width: Math.max(0, Math.min(1, v)) * 100 + "%", background: color }}
        initial={{ scaleX: reduce ? 1 : 0 }} animate={{ scaleX: 1 }} transition={{ duration: DUR.slow, ease: EASE.out }} />
    </div>
  );
}

const th = "pz-s !text-[11px] font-semibold tracking-wide uppercase";

// ---------- виды линз ----------
export function Kinds({ items, pos, names }: { items: LG[]; pos: Pos; names: string[] }) {
  const [by, setBy] = useState<"u" | "r">("u"), phone = useIsPhone();
  const tot = items.reduce((s, o) => s + o[by], 0) || 1, U = items.reduce((s, o) => s + o.u, 0);
  const L = [...items].sort((p, q) => (by === "u" ? q.u - p.u || q.r - p.r : q.r - p.r || q.u - p.u)), mx = Math.max(1, ...L.map((o) => o[by]));
  const seg = <Segments size="sm" aria-label="Сортировка видов" value={by} onChange={(k) => setBy(k as "u" | "r")} items={[{ key: "u", label: "По количеству" }, { key: "r", label: "По выручке" }]} />;
  const cols = "grid-cols-[minmax(0,1fr)_auto] @min-[640px]/main:grid-cols-[minmax(88px,1.1fr)_minmax(60px,2.4fr)_48px_78px_70px_44px]";
  return (
    <Piece {...pos} m={[6, 460]} f={[2, 0]} title="Виды линз" hint="Виды линз" right={phone ? undefined : seg}>
      {phone && <div className="min-w-0">{seg}</div>}
      <div className={cn("hidden items-center gap-x-3 @min-[640px]/main:grid", cols)}>
        <span className={th}>Вид</span><span /><span className={cn(th, "text-right")}>Штук</span><span className={cn(th, "text-right")}>Выручка</span><span className={cn(th, "text-right")}>Ср. цена</span><span className={cn(th, "text-right")}>Доля</span>
      </div>
      <Scroll fit="Виды линз">
        {L.map((o) => {
          const col = kindColor(o.k, names.find((n) => n !== "Тип не указан")), avg = o.u ? o.r / o.u : 0;
          return (
            <div key={o.k} data-fit="" className={cn("grid items-center gap-x-3 gap-y-1 border-t border-foreground/8 py-1.5 first:border-t-0 @min-[640px]/main:min-h-8 @min-[640px]/main:py-0", cols)}>
              <b className="truncate text-[14px] font-semibold">{o.k}</b>
              <div className="col-span-2 row-start-2 @min-[640px]/main:col-span-1 @min-[640px]/main:row-start-auto"><Fill v={o[by] / mx} color={col} /></div>
              <b className={cn("num text-right text-[14px]", NP)}>{fmt(o.u)}</b>
              <span className={cn("num text-right text-[13.5px]", NP)} title={fmt(o.r) + " сум"}>{fmtM(o.r)}</span>
              <span className={cn("num text-right text-[13.5px] text-muted-foreground", NP)}>{fmtM(avg)}</span>
              <span className={cn("num text-right text-[13.5px] text-muted-foreground", NP)}>{pctF(o[by] / tot)}</span>
              <span className={cn("num text-right text-[12.5px] leading-snug text-muted-foreground", PH)}><b className="text-foreground">{fmt(o.u)} шт</b> · {fmtM(o.r)} · ср. {fmtM(avg)} · {pctF(o[by] / tot)}</span>
            </div>
          );
        })}
      </Scroll>
      <span className="sr-only">Всего {fmt(U)} шт</span>
    </Piece>
  );
}

// ---------- по точкам ----------
export function Points({ items, color, pos }: { items: LG[]; color: (p: string) => string; pos: Pos }) {
  const mx = Math.max(1, ...items.map((o) => o.u)), tot = items.reduce((s, o) => s + o.u, 0) || 1;
  return (
    <Piece {...pos} m={[3, 230]} f={[2, 0]} title="По точкам" hint="Линзы по точкам" note="шт · выручка · доля" className={PAD}>
      <Scroll fit="Линзы по точкам">
        {items.map((o) => (
          <div key={o.k} data-fit="" className={ROW}>
            <span className="flex min-w-0 items-center gap-2"><i className="size-2.5 shrink-0 rounded-full" style={{ background: color(o.k) }} /><span className="truncate">{o.k}</span></span>
            <Fill v={o.u / mx} color={color(o.k)} />
            <b className="num min-w-[30px] text-right">{fmt(o.u)}</b>
            <span className="num min-w-[52px] text-right whitespace-nowrap text-muted-foreground" title={fmt(o.r) + " сум"}>{fmtM(o.r)}</span>
            <span className="num min-w-[34px] text-right text-muted-foreground">{pctF(o.u / tot)}</span>
          </div>
        ))}
      </Scroll>
    </Piece>
  );
}

// ---------- бренды ----------
export function Brands({ items, rest, pos }: { items: LG[]; rest: boolean; pos: Pos }) {
  const mx = Math.max(1, ...items.map((o) => o.u)), tot = items.reduce((s, o) => s + o.u, 0) || 1;
  return (
    <Piece {...pos} m={[3, 230]} f={[2, 0]} title="Бренды" hint="Линзы по брендам" note="шт · выручка · доля" className={PAD}>
      <Scroll fit="Бренды">
        {items.map((o) => (
          <div key={o.k} data-fit="" className={ROW}>
            <b className="truncate font-semibold">{o.k}</b>
            <Fill v={o.u / mx} color="var(--chart-1)" />
            <b className="num min-w-[30px] text-right">{fmt(o.u)}</b>
            <span className="num min-w-[52px] text-right whitespace-nowrap text-muted-foreground" title={fmt(o.r) + " сум"}>{fmtM(o.r)}</span>
            <span className="num min-w-[34px] text-right text-muted-foreground">{pctF(o.u / tot)}</span>
          </div>
        ))}
      </Scroll>
      {rest && <p className="pz-s">остальные виды — без бренда</p>}
    </Piece>
  );
}

// ---------- плитки в пазле ----------
export function Prog({ prog, total, pos }: { prog?: LG; total: number; pos: Pos }) {
  return (
    <Piece {...pos} m={[3, 150]} f={[1, 150]} spread label="Прогрессивные" hint="Прогрессивные линзы" className={ISO} right={<span className="@max-[1499px]/main:hidden"><IconBox icon={ScanEye} tone="info" /></span>}>
      <Glow tone="info" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1"><span className="pz-vx">{prog ? fmt(prog.u) + " шт" : "0"}</span>{prog && <span className="pz-s num">{pctF(total ? prog.u / total : 0)} линз</span>}</div>
        <div className="pz-s mt-1.5 truncate" title={prog ? fmt(prog.r) + " сум" : undefined}>{prog ? fmtM(prog.r) + " сум" : "не продавались"}</div>
      </div>
    </Piece>
  );
}

export function Disc({ sum, n, pos }: { sum: number; n: number; pos: Pos }) {
  return (
    <Piece {...pos} m={[3, 150]} f={[1, 150]} spread label="Скидки на линзы" hint="Скидки на линзы" className={ISO} right={<span className="@max-[1499px]/main:hidden"><IconBox icon={TriangleAlert} tone="warn" /></span>}>
      <Glow tone="warn" />
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1"><span className="pz-vx">{fmt(sum)}</span><Chip tone="warn">{n} {pl(n, "позиция", "позиции", "позиций")}</Chip></div>
    </Piece>
  );
}

// ---------- маржа ----------
export interface CostRow { k: string; u: number; r: number; c: number; kr: number; has: boolean }
export function Margin({ list, pos }: { list: CostRow[]; pos: Pos }) {
  const cols = "grid-cols-[minmax(0,1fr)_auto] @min-[640px]/main:grid-cols-[minmax(100px,1.5fr)_minmax(70px,1fr)_52px_minmax(70px,1fr)_minmax(70px,1fr)_minmax(110px,1.1fr)]";
  return (
    <Piece {...pos} m={[6, 260]} f={[2, 0]} title="Маржа по видам линз" hint="Маржа по видам линз" className={PAD} right={<Chip tone="warn">предварительно</Chip>}
      info="Расчёт ещё идёт: себестоимость линз сверяется с документами поставщиков. Цена пары с НДС. Сергели — по журналу точки (расход «за линзы» дня делится на проданные пары). «≈ по цене» — вид в продаже не указан, определён по цене продажи пары.">
      <div className={cn("hidden items-center gap-x-3 @min-[640px]/main:grid", cols)}>
        <span className={th}>Вид</span><span className={cn(th, "text-right")}>Прибыль</span><span className={cn(th, "text-right")}>Пар</span><span className={cn(th, "text-right")}>Выручка</span><span className={cn(th, "text-right")}>Себест.</span><span className={th}>Маржа</span>
      </div>
      <Scroll>
        {list.map((o) => {
          const m = o.has && o.kr ? (o.kr - o.c) / o.kr : null;
          return (
            <div key={o.k} className={cn("grid items-center gap-x-3 gap-y-0.5 border-t border-foreground/8 py-1.5 first:border-t-0 @min-[640px]/main:min-h-7 @min-[640px]/main:py-0", cols)}>
              <b className="truncate text-[14px] font-semibold">{o.k}</b>
              <b className="num text-right text-[14px] text-plus" title={o.has ? fmt(o.kr - o.c) + " сум" : undefined}>{o.has ? fmtM(o.kr - o.c) : <Dim>нет цены</Dim>}</b>
              <span className={cn("num text-right text-[13.5px]", NP)}>{fmt(o.u)}</span>
              <span className={cn("num text-right text-[13.5px]", NP)} title={fmt(o.r) + " сум"}>{fmtM(o.r)}</span>
              <span className={cn("num text-right text-[13px] text-muted-foreground", NP)}>{o.has ? fmtM(o.c) : ""}</span>
              <span className={NP}>{m == null ? <Dim /> : <span className="flex items-center gap-2"><Bar v={m} color="var(--plus)" h={6} className="w-14 shrink-0 max-[1300px]:w-10" /><b className="num text-[13.5px]">{pctF(m)}</b></span>}</span>
              <span className={cn("num col-span-2 text-[12.5px] leading-snug text-muted-foreground", PH)}>{fmt(o.u)} пар · выручка {fmtM(o.r)}{o.has ? ` · себест. ${fmtM(o.c)}` : ""}{m != null ? ` · маржа ${pctF(m)}` : ""}</span>
            </div>
          );
        })}
      </Scroll>
    </Piece>
  );
}

export function Profit({ gp, revC, cogs, pos }: { gp: number; revC: number; cogs: number; pos: Pos }) {
  return (
    <Piece {...pos} m={[3, 150]} f={[2, 130]} spread label="Прибыль с линз" hint="Прибыль с линз" className={ISO} right={<span className="@max-[1499px]/main:hidden"><IconBox icon={TrendingUp} tone="plus" /></span>}>
      <Glow tone="plus" />
      <div className="min-w-0"><span className="pz-vx" title={fmt(gp) + " сум"}>{fmtM(gp)}</span><div className={cn("pz-s mt-1", PH)}>{fmt(gp)} сум</div><div className="pz-s mt-1.5">{fmtM(revC)} − {fmtM(cogs)} себест.</div></div>
    </Piece>
  );
}

export function MarginPct({ margin, p, cover, pos, onPrices }: { margin: string; p: number; cover: string; pos: Pos; onPrices: () => void }) {
  return (
    <Piece {...pos} m={[3, 190]} f={[2, 190]} spread label="Маржа на линзах" hint="Маржа на линзах" right={<Ring p={p} tone="plus" />}>
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex items-end justify-between gap-3"><span className="pz-vx">{margin}</span><span className="pz-s truncate">по {cover} выручки</span></div>
        <Button type="button" variant="secondary" className="h-9 w-full rounded-xl" onClick={onPrices}><Pencil />Цены пары по видам</Button>
      </div>
    </Piece>
  );
}
