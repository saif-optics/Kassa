// Общие мелочи раздела «Сверка»: прочерк, подсветка строки с расхождением, порядок колонок на телефоне.
import { uiZ } from "@/lib/useMedia";
import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { RowColumn } from "@/components/RowCards";

export const dash = <span className="text-muted-foreground">—</span>;

/** цветная точка перед датой: строка с расхождением (minus) или с продажей только в одной системе (warn) */
export function Dot({ tone }: { tone?: "minus" | "warn" }) {
  return tone ? <i aria-hidden="true" className={cn("mr-1.5 inline-block size-2 rounded-full align-middle", tone === "minus" ? "bg-minus" : "bg-warn")} /> : null;
}

/** на телефоне в шапке карточки справа стоит первая правая колонка — главную цифру ставим первой */
export const ord = <T,>(cols: RowColumn<T>[], first: string, phone: boolean) => (phone ? [cols[0], ...cols.filter((c) => c.key === first), ...cols.slice(1).filter((c) => c.key !== first)] : cols);

// ---- раскладка «Сверки»: ряды фиксированной высоты, подгоняются под высоту окна ----

/** сетка рядов блоков: до 1024 столбик, от 1024 — 12 колонок, высота ряда берётся из --rr (считает useRowH) */
export const SEC = "grid grid-cols-1 gap-3.5 @min-[640px]/main:gap-4 @min-[1024px]/main:grid-cols-12 @min-[1024px]/main:auto-rows-[var(--rr)]";
/** прокручиваемое тело блока фиксированной высоты (только на компьютере) */
export const SCROLL = "@min-[1024px]/main:min-h-0 @min-[1024px]/main:flex-1 @min-[1024px]/main:overflow-y-auto @min-[1024px]/main:[scrollbar-width:thin]";
/** размещение блоков эскиза 3–4 (литералами, чтобы Tailwind их увидел): левый крупный, два узких столбика справа */
export const AT = {
  main: "@min-[1024px]/main:col-start-1 @min-[1024px]/main:col-span-8 @min-[1024px]/main:row-start-1 @min-[1024px]/main:row-span-4",
  pts: "@min-[1024px]/main:col-start-9 @min-[1024px]/main:col-span-2 @min-[1024px]/main:row-start-1 @min-[1024px]/main:row-span-2",
  diff: "@min-[1024px]/main:col-start-9 @min-[1024px]/main:col-span-2 @min-[1024px]/main:row-start-3 @min-[1024px]/main:row-span-2",
  chk: "@min-[1024px]/main:col-start-11 @min-[1024px]/main:col-span-2 @min-[1024px]/main:row-start-1 @min-[1024px]/main:row-span-3",
  bz: "@min-[1024px]/main:col-start-11 @min-[1024px]/main:col-span-2 @min-[1024px]/main:row-start-4 @min-[1024px]/main:row-span-1",
  full: "@min-[1024px]/main:col-span-12 @min-[1024px]/main:row-span-4",
} as const;

const rowH = () => { const w = window.innerWidth / uiZ() >= 1600 ? 142 : 132; return Math.max(w, Math.min(210, Math.floor((window.innerHeight / uiZ() - 390) / 4))); };
/** высота ряда блоков, px: от 132 (142 от 1600) и до 210 — по высоте окна */
export function useRowH() {
  const [h, setH] = useState(rowH);
  useEffect(() => { const f = () => setH(rowH()); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return h;
}

/** область контента ≥ 1024 — включается прокрутка внутри блоков */
export function useWide() {
  const [el, setEl] = useState<HTMLDivElement | null>(null), [w, setW] = useState(false);
  useEffect(() => {
    if (!el) return;
    const upd = () => setW(el.clientWidth >= 1024); upd();
    const ro = new ResizeObserver(upd); ro.observe(el); return () => ro.disconnect();
  }, [el]);
  return [setEl, w] as const;
}

/** значок «i» с пояснением: на компьютере ещё и подсказка при наведении, на телефоне — по нажатию */
export function useHint(text: string) {
  const [open, setOpen] = useState(false);
  const btn = <button type="button" aria-label="Что это?" aria-expanded={open} title={text} onClick={() => setOpen((x) => !x)} className="grid size-6 max-sm:-m-2 max-sm:size-10 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/50">{open ? <X className="size-4" /> : <Info className="size-4" />}</button>;
  const body = open ? <p className="rounded-2xl bg-muted/60 px-3 py-2 text-[12.5px] leading-snug text-muted-foreground">{text}</p> : null;
  return { btn, body };
}

/** переключатель «только расхождения» */
export const OnlySwitch = ({ on, set }: { on: boolean; set: (v: boolean) => void }) => (
  <label className="flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground max-sm:min-h-11"><Switch checked={on} onCheckedChange={set} aria-label="Только расхождения" /><span className="max-[420px]:hidden">только расхождения</span></label>
);

/** «8,9 млн» от миллиона, иначе целое */
export const mln = (v: number) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(".", ",") + " млн" : new Intl.NumberFormat("ru-RU").format(Math.round(v)).replace(/ /g, " "));

/** предупреждение об инвентаризации — общее для обеих вкладок */
export const NOTE = "Полностью заработает после инвентаризации Премиума и Яшнабада. Сейчас сверяются только Сергели и C1 — их продажи приходят из Billz.";
