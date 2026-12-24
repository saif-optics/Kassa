// Плитка-строка «Мои» владельца и админа: сколько заданий, где вошедший — ответственный; нажатие оставляет на странице только их.
import { motion } from "motion/react";
import { UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { land } from "@/lib/motion";
import type { myStats } from "./logic";

/** компактная строка во всю ширину: открытые, просрочено, срок сегодня, на проверке; on — фильтр «только мои» включён */
export function MineTile({ s, on, onClick }: { s: ReturnType<typeof myStats>; on: boolean; onClick: () => void }) {
  const part = (l: string, n: number, tone: string) => <span className="whitespace-nowrap">{l} <b className={cn("num font-extrabold", n ? tone : "text-foreground")}>{n}</b></span>;
  return (
    <motion.button {...land(0)} type="button" aria-pressed={on} onClick={onClick}
      className={cn("glass flex min-h-12 w-full min-w-0 items-center gap-3 rounded-2xl px-4 py-2.5 text-left outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-primary/50", on && "ring-2 ring-primary")}>
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary"><UserRound className="size-[18px]" /></span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[14px] text-muted-foreground">
        <span className="whitespace-nowrap"><b className="font-bold text-foreground">Мои:</b> <b className="num font-extrabold text-foreground">{s.open}</b> открытых</span>
        {part("просрочено", s.over, "text-minus")}{part("сегодня", s.today, "text-warn")}{part("на проверке", s.check, "text-warn")}
      </span>
      <span className="shrink-0 text-[13px] font-semibold text-primary">{on ? "Показать все" : "Показать"}</span>
    </motion.button>
  );
}
