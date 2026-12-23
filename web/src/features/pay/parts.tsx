// Мелкие элементы раздела: значок статьи, статус, плитка показателя, кольцо прогресса.
import { motion } from "motion/react";
import { AppWindow, CircleDollarSign, Ellipsis, House, Landmark, ReceiptText, Users, Zap, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { dDiff, pl, type MonthRow, type Status } from "./logic";
import { DUR, EASE, land, useReducedMotion } from "@/lib/motion";
import { Chip, type ChipTone } from "@/components/Tile";

const ICONS: Record<string, LucideIcon> = { credit: Landmark, rent: House, tax: ReceiptText, salary: Users, service: AppWindow, utility: Zap, debt: CircleDollarSign, other: Ellipsis };

export function CatIcon({ cat, size = "md" }: { cat?: string; size?: "sm" | "md" }) {
  const I = ICONS[cat || "other"] || Ellipsis;
  return <span className={cn("glass-inner grid shrink-0 place-items-center rounded-xl text-foreground/75", size === "sm" ? "size-8" : "size-10")}><I className={size === "sm" ? "size-4" : "size-5"} strokeWidth={1.8} /></span>;
}

const ST: Record<Status, [ChipTone, string]> = {
  ok: ["plus", "Оплачено"], part: ["info", "Частично"], late: ["minus", "Просрочено"], today: ["warn", "Сегодня"], soon: ["warn", "Впереди"],
};
export function statusText(r: MonthRow, T: string, short?: boolean) {
  if (r.st === "late") { const n = dDiff(r.due, T); return `Просрочено · ${n} ${short ? "дн." : pl(n, "день", "дня", "дней")}`; }
  if (r.st === "soon" && r.due < T) return "До конца месяца"; // работа мастера идущего месяца ещё копится
  if (r.st === "soon") { const n = dDiff(T, r.due); return n === 1 ? "Завтра" : `Через ${n} ${short ? "дн." : pl(n, "день", "дня", "дней")}`; }
  return ST[r.st][1];
}
/** статус платежа пилюлей; с onClick — кнопка «отметить оплату» */
export function StatusChip({ r, T, onClick, dense }: { r: MonthRow; T: string; onClick?: () => void; dense?: boolean }) {
  const title = r.st === "ok" ? (r.man && !r.auto ? "Снять отметку" : "Оплачено по выписке") : "Отметить оплату";
  const chip = <Chip tone={ST[r.st][0]} className={cn("whitespace-nowrap", dense ? "px-2 text-[11.5px]" : "px-3 py-1.5 text-[12.5px]")}>{statusText(r, T, dense)}</Chip>;
  if (!onClick) return chip;
  return <button type="button" onClick={onClick} title={title} className="rounded-full outline-none max-sm:inline-flex max-sm:min-h-10 max-sm:min-w-10 max-sm:justify-center max-sm:items-center transition-transform active:scale-[0.97] focus-visible:ring-3 focus-visible:ring-primary/30">{chip}</button>;
}

export function Ring({ p, className }: { p: number; className?: string }) {
  const reduce = useReducedMotion(); // без дорисовки кольца: сразу финальное значение
  const r = 15, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, p));
  return (
    <svg viewBox="0 0 40 40" className={cn("size-11 shrink-0", className)} aria-hidden>
      <circle cx="20" cy="20" r={r} fill="none" strokeWidth="4.5" className="stroke-muted" />
      <motion.circle cx="20" cy="20" r={r} fill="none" strokeWidth="4.5" strokeLinecap="round" className="stroke-plus" transform="rotate(-90 20 20)"
        initial={reduce ? false : { strokeDasharray: `0 ${c}` }} animate={{ strokeDasharray: `${c * v} ${c}` }} transition={{ duration: DUR.slow, ease: EASE.out }} />
    </svg>
  );
}

export function Kpi({ label, value, sub, tone, extra, i = 0 }: { label: string; value: string; sub?: React.ReactNode; tone?: "plus" | "primary"; extra?: React.ReactNode; i?: number }) {
  return (
    <motion.div {...land(i)}
      whileHover={{ y: -4 }} className="glass flex min-w-0 flex-col gap-1 rounded-[22px] px-5 py-4">
      <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{label}</span>
      <div className="flex items-center justify-between gap-3">
        <span className={cn("num truncate text-[22px] font-semibold tracking-tight", tone === "plus" && "text-plus", tone === "primary" && "text-primary")}>{value}</span>{extra}
      </div>
      <span className="line-clamp-2 text-xs text-muted-foreground">{sub || " "}</span>
    </motion.div>
  );
}

export function Panel({ title, note, action, children, className }: { title: string; note?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("glass min-w-0 rounded-[26px] p-5", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>{note && <p className="mt-0.5 max-w-[72ch] text-[13px] leading-snug text-muted-foreground">{note}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}
