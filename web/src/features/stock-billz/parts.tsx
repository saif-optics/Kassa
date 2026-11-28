// Мелкие части «Склада» в новой раскладке: узкий блок с подсказкой i, подсказка, поповер выбора даты остатков.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Calendar, ChevronDown, Info as InfoIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { DUR, EASE, land } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** подсказка i: пояснение прячется в значок, чтобы не занимать место в блоке */
export function Info({ children, label = "Пояснение" }: { children: React.ReactNode; label?: string }) {
  return (
    <Popover.Root><Popover.Trigger asChild>
      <button type="button" aria-label={label} className="inline-grid size-6 max-sm:-m-2 max-sm:size-10 shrink-0 place-items-center rounded-full bg-transparent text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40"><InfoIcon className="size-4" strokeWidth={1.9} /></button>
    </Popover.Trigger><Popover.Portal><Popover.Content side="bottom" align="start" sideOffset={6} collisionPadding={12} className="z-50 w-[min(18rem,calc(100vw/var(--ui-z)-1.5rem))] rounded-2xl border bg-popover p-3.5 text-[13px] leading-snug text-popover-foreground shadow-xl outline-none">{children}</Popover.Content></Popover.Portal></Popover.Root>
  );
}

/** блок раскладки «Склада»: заголовок с подсказкой и действием справа; тело тянется на всю высоту */
export function Box({ i = 0, title, info, action, sub, className, children }: { i?: number; title: React.ReactNode; info?: React.ReactNode; action?: React.ReactNode; sub?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <motion.section {...land(i)} className={cn("glass flex h-full min-h-0 min-w-0 flex-col gap-2 rounded-3xl p-4 @min-[640px]/main:rounded-[28px] @min-[640px]/main:px-6 @min-[640px]/main:py-[22px] @min-[1024px]/main:px-4 @min-[1024px]/main:py-[16px] @min-[1500px]/main:px-5", className)}>
      <header className="flex min-w-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-base leading-tight font-bold @min-[1500px]/main:text-lg"><span className="truncate">{title}</span>{info && <Info>{info}</Info>}</h2>
        {action && <span className="min-w-0 shrink-0">{action}</span>}
      </header>
      {sub && <p className="-mt-1 text-[12.5px] leading-snug text-muted-foreground">{sub}</p>}
      {children}
    </motion.section>
  );
}

/** кнопка с датой и выдвижная панель с полями; закрывается по клику снаружи и Esc */
export function Pop({ label, aria, children }: { label: React.ReactNode; aria: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={aria} aria-expanded={open} onClick={() => setOpen((x) => !x)}
        className="glass inline-flex h-11 items-center gap-2 rounded-full px-4 text-[13.5px] font-medium outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40">
        <Calendar className="size-4 text-muted-foreground" />{label}<ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, transition: { duration: DUR.fast } }} transition={{ duration: DUR.base, ease: EASE.out }}
            className="absolute top-[calc(100%+8px)] left-0 z-40 flex w-[min(20rem,calc(100vw/var(--ui-z)-2rem))] flex-col gap-3 rounded-2xl border bg-popover p-4 shadow-xl sm:right-0 sm:left-auto">{children}</motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
