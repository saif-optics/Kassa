// Сегментный переключатель (месяцы, периоды, виды): активный сегмент подсвечивает пилюля FlowPill.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/motion";
import { FlowPill } from "@/components/FlowPill";
import { Shades, useScrollShade } from "@/components/ScrollShade";

export type SegmentItem = { key: string; label: ReactNode; badge?: number };

/** scroll — на телефоне одна строка с прокруткой вбок (тени по краям), а не перенос на несколько рядов */
export function Segments({ items, value, onChange, size = "md", dense, scroll, className, "aria-label": aria }: {
  items: SegmentItem[]; value: string; onChange: (key: string) => void; size?: "sm" | "md"; dense?: boolean; scroll?: boolean; className?: string; "aria-label"?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion(), prev = useRef(value), sh = useScrollShade(ref);
  // активная кнопка — по центру видимой области; считаем scrollLeft сами, страница не двигается.
  // Только когда value реально изменился (в StrictMode эффект идёт дважды).
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    const c = ref.current, el = c?.querySelector<HTMLElement>(`[data-key="${CSS.escape(value)}"]`);
    if (!c || !el) return;
    c.scrollTo({ left: el.offsetLeft - (c.clientWidth - el.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth" });
  }, [value, reduce]);
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = items.findIndex((x) => x.key === value), n = items[(i + d + items.length) % items.length];
    if (!n) return;
    onChange(n.key);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(n.key)}"]`)?.focus({ preventScroll: true }));
  };
  return (
    <div className={cn("relative inline-flex w-fit max-w-full min-w-[min(100%,12rem)] rounded-full @max-[639px]/main:w-full! @max-[639px]/main:basis-full!", className)}>
    <div ref={ref} role="tablist" aria-label={aria} onKeyDown={onKey}
      data-scroll-ok className={cn("relative inline-flex w-fit max-w-full min-w-0 gap-1 overflow-x-auto rounded-full border border-border bg-muted/60 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden @max-[639px]/main:w-full", !scroll && "@max-[639px]/main:flex-wrap @max-[639px]/main:overflow-visible @max-[639px]/main:rounded-3xl")}>
      <FlowPill containerRef={ref} activeKey={value} axis="x" className="bg-popover shadow-sm ring-1 ring-border dark:bg-white/12 dark:ring-primary/30" />
      {items.map((it) => {
        const on = it.key === value;
        return (
          <button key={it.key} type="button" role="tab" data-key={it.key} aria-selected={on} aria-current={on ? "true" : undefined} tabIndex={on ? 0 : -1} onClick={() => onChange(it.key)}
            className={cn("relative z-10 inline-flex max-sm:min-w-[max(2.75rem,min-content)] shrink-0 items-center justify-center gap-1.5 @max-[639px]/main:flex-1 rounded-full bg-transparent text-[13.5px] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40 aria-[current]:text-foreground", dense ? "px-2.5" : "px-3.5", size === "sm" ? "h-8 max-sm:h-10" : "h-9 max-sm:h-10")}>
            {it.label}
            {it.badge != null && it.badge > 0 && <span className="num rounded-full bg-primary/15 px-1.5 text-[11px] leading-[18px] font-semibold text-primary">{it.badge}</span>}
          </button>
        );
      })}
    </div>
    <Shades l={sh.l} r={sh.r} className="rounded-full" />
    </div>
  );
}
