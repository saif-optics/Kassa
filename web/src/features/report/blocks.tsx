// Блоки раскладки «Отчёта р/с»: узкая панель с переносимым заголовком, сетка рядов фиксированной высоты, размеры чисел в плитках.
import { motion } from "motion/react";
import { land } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** узкая панель (столбик справа): как Card, но заголовок может переноситься и отступы меньше */
export function Blk({ i = 0, title, sub, className, children }: { i?: number; title: string; sub?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <motion.section {...land(i)} className={cn("glass flex h-full min-w-0 flex-col gap-2 rounded-3xl p-4 @min-[640px]/main:rounded-[28px] @min-[640px]/main:px-6 @min-[640px]/main:py-[22px] @min-[1024px]/main:px-4 @min-[1024px]/main:py-[18px] @min-[1500px]/main:px-5", className)}>
      <header className="min-w-0"><h2 className="text-base leading-tight font-bold @min-[1500px]/main:text-lg">{title}</h2>{sub && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{sub}</p>}</header>
      {children}
    </motion.section>
  );
}

/** ряд блоков: до 1024 обычный столбик, от 1024 — 12 колонок и ряды фиксированной высоты (132, от 1600 — 142) */
export const SECTION = "grid grid-cols-1 gap-3.5 @min-[640px]/main:gap-4 @min-[1024px]/main:grid-cols-12 @min-[1024px]/main:auto-rows-[132px] @min-[1600px]/main:auto-rows-[142px]";
/** спаны блоков (литералами, чтобы Tailwind их увидел) */
export const SPAN = {
  move: "@min-[1024px]/main:col-span-8 @min-[1024px]/main:row-span-3",
  rest: "@min-[1024px]/main:col-span-2 @min-[1024px]/main:row-span-3",
  cats: "@min-[1024px]/main:col-span-4 @min-[1024px]/main:row-span-3",
  days: "@min-[1024px]/main:col-span-5 @min-[1024px]/main:row-span-3",
  avg: "@min-[1024px]/main:col-span-3 @min-[1024px]/main:row-span-2",
  optic: "@min-[1024px]/main:col-span-3 @min-[1024px]/main:row-span-1",
} as const;

/** размер крупных чисел плиток: на узком контейнере меньше, чтобы число помещалось в свою колонку */
export const VAL = "max-[639px]:text-[25px] @min-[1024px]/main:text-[28px] @min-[1280px]/main:text-[32px] @min-[1500px]/main:text-[38px]";
export const VAL_HERO = "@min-[1024px]/main:text-[34px] @min-[1280px]/main:text-[44px] @min-[1500px]/main:text-[52px]";
