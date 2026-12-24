// Общая панель с заголовком: стекло, справа пояснение или действие. Старый Panel из kit.ts остаётся для других разделов.
import { isValidElement } from "react";
import { motion } from "motion/react";
import { land } from "@/lib/motion";
import { goProps, type Dest } from "@/lib/go";
import { useCanGo } from "@/lib/access";
import { cn } from "@/lib/utils";

type ActionLink = { label: React.ReactNode; onClick: () => void; "aria-label"?: string };
/** действие: кнопка-ссылка {label, onClick} или готовый узел (например, иконка-кнопка) */
const isLink = (a: unknown): a is ActionLink => !!a && typeof a === "object" && !isValidElement(a) && "onClick" in a;

/** mark — короткая подпись сразу за заголовком, видна и при кнопке действия.
 *  to + label — вся панель становится ссылкой (подъём при наведении, Enter, «Открыть …»).
 *  --nest-r — радиус вложенных карточек-строк (RowCards): innerRadius из lib/radius при отступе 16 и 24 px */
export function Card({ title, mark, note, action, i = 0, className, children, to, label }: { title: string; mark?: string; note?: React.ReactNode; action?: ActionLink | React.ReactNode; i?: number; className?: string; children: React.ReactNode; to?: Dest | (() => void); label?: string }) {
  const can = useCanGo();
  if (to && !can(to)) to = undefined; // раздел закрыт по правам — обычная панель
  return (
    <motion.section {...land(i)} {...(to ? { ...goProps(to, label || title.toLowerCase()), whileHover: { y: -2 } } : {})} className={cn("glass flex h-full min-w-0 flex-col gap-2.5 rounded-3xl p-4 [--nest-r:16px] @min-[640px]/main:[--nest-r:14px] @min-[640px]/main:rounded-[28px] @min-[640px]/main:px-6 @min-[640px]/main:py-[22px]", to && "cursor-pointer outline-none transition-shadow hover:shadow-lg focus-visible:ring-2 focus-visible:ring-primary/50", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="shrink-0 text-lg font-bold whitespace-nowrap">{title}{mark && <span className="ml-2 text-[13px] font-semibold text-muted-foreground">{mark}</span>}</h2>
        {action ? (isLink(action)
          ? <button type="button" onClick={action.onClick} aria-label={action["aria-label"]} className="shrink-0 rounded text-[13px] font-semibold text-primary hover:underline max-sm:-my-3 max-sm:min-h-11 max-sm:min-w-11 max-sm:py-3 max-sm:text-right">{action.label}</button>
          : <span className="min-w-0 self-center">{action}</span>)
          : note ? <span className="line-clamp-2 min-w-0 text-right text-sm leading-snug text-muted-foreground sm:line-clamp-1">{note}</span> : null}
      </header>
      {children}
    </motion.section>
  );
}
