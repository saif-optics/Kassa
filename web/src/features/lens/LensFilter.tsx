// Шапка «Линз» одной строкой (как в Аналитике): заголовок, период (Segments), точка и вид линз, даты и месяц в поповере.
// На телефоне даты, месяц, точка и вид уходят в лист «Фильтры» (FilterBar).
import { useMemo, useState, type ReactNode } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FilterBar } from "@/components/FilterSheet";
import { Segments } from "@/components/Segments";
import { useIsPhone } from "@/lib/useMedia";
import { Field, Sel } from "@/features/sales/parts";
import { monthOf, monthRange, presetRange, rangeOf, type Flt } from "../analytics/base";
import type { Ctx } from "../analytics/cost";
import { MONTHS_FULL, dShort } from "../analytics/util";

const PRESETS: [string, string][] = [["today", "Сегодня"], ["7d", "7 дней"], ["month", "Месяц"], ["prev", "Прошлый месяц"], ["all", "Всё время"]];

export function LensHead({ c, F, set, kinds, all, sub, actions }: { c: Ctx; F: Flt; set: (p: Partial<Flt>) => void; kinds: string[]; all: Parameters<typeof rangeOf>[1]; sub?: ReactNode; actions: ReactNode }) {
  const phone = useIsPhone(), [open, setOpen] = useState(false);
  const months = useMemo(() => [...new Set(c.sales.map((s) => (s.date || "").slice(0, 7)).filter(Boolean))].sort().reverse(), [c]);
  const cm = monthOf(F), r = rangeOf(F, all);
  const summary = `${dShort(r.from)} — ${dShort(r.to)} · ${F.point === "all" ? "Все точки" : F.point} · ${F.lk === "all" ? "Все виды линз" : F.lk}`;
  const count = (F.preset === "custom" ? 1 : 0) + (F.point !== "all" ? 1 : 0) + (F.lk !== "all" ? 1 : 0);
  const dates = (
    <div className="grid grid-cols-2 gap-2">
      <Field label="С"><Input type="date" value={F.from} onChange={(e) => set({ from: e.target.value, preset: "custom" })} aria-label="С даты" className="num w-full" /></Field>
      <Field label="По"><Input type="date" value={F.to} onChange={(e) => set({ to: e.target.value, preset: "custom" })} aria-label="По дату" className="num w-full" /></Field>
    </div>
  );
  const month = <Field label="Месяц"><Sel label="Месяц" value={cm} onChange={(m) => { if (m) set({ ...monthRange(m), preset: "custom" }); }} options={[{ v: "", l: "Свой период" }, ...months.map((m) => ({ v: m, l: MONTHS_FULL[+m.slice(5, 7) - 1] + " " + m.slice(0, 4) }))]} /></Field>;
  const point = <Sel label="Точка" value={F.point} onChange={(p) => set({ point: p })} options={[{ v: "all", l: "Все точки" }, ...c.points]} />;
  const kind = <Sel label="Вид линзы" value={F.lk} onChange={(lk) => set({ lk })} options={[{ v: "all", l: "Все виды линз" }, ...kinds]} />;
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-3">
      <div className="min-w-0 sm:shrink-0">
        <h1 className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.02em]">Очковые линзы</h1>
        {sub && <p className="mt-1.5 text-sm whitespace-nowrap text-muted-foreground max-sm:whitespace-normal">{sub}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-1 sm:justify-center">
        <Segments dense aria-label="Период" items={PRESETS.map(([key, label]) => ({ key, label }))} value={PRESETS.some(([k]) => k === F.preset) ? F.preset : ""} onChange={(p) => set({ ...presetRange(p), preset: p })} />
        {phone ? (
          <FilterBar summary={summary} count={count}>{dates}{month}<Field label="Точка">{point}</Field><Field label="Вид линзы">{kind}</Field></FilterBar>
        ) : (
          <>
            <div className="w-36">{point}</div>
            <div className="w-44">{kind}</div>
            <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
              <PopoverPrimitive.Trigger className="num flex h-9 items-center gap-2 rounded-full border border-input bg-transparent px-3.5 text-[13.5px] font-medium whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40" aria-label="Даты и месяц">
                <CalendarDays className="size-4 text-muted-foreground" />{dShort(r.from)}–{dShort(r.to)}<ChevronDown className="size-4 text-muted-foreground" />
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content align="center" sideOffset={8} className="z-50 grid w-72 gap-3 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg outline-none">
                  {dates}{month}
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:ml-auto">{actions}</div>
    </header>
  );
}
