// Уход удалённой строки: данные меняются сразу, а в списке на ~0,2 с остаётся её «тень», которая схлопывается и пропадает.
// Фильтр, страница и смена месяца так не анимируются — только записи, помеченные markRemoved. Без layout-анимаций: длинные списки не тормозят.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { leaveRow, useReducedMotion } from "@/lib/motion";
import { wasRemoved } from "@/lib/removed";
import { cn } from "@/lib/utils";

export type Kept<T> = { row: T; k: string; leaving: boolean };

/** строки списка плюс уходящие на прежних местах; key — id записи; done(k) — тень отыграла */
export function useLeaving<T>(rows: T[], key: (row: T) => string) {
  const last = useRef<Kept<T>[]>([]), gone = useRef(new Set<string>()), [, redraw] = useState(0);
  const items: Kept<T>[] = rows.map((row) => ({ row, k: key(row), leaving: false }));
  const present = new Set(items.map((x) => x.k));
  let at = 0;
  for (const p of last.current) {
    const i = items.findIndex((x) => x.k === p.k);
    if (i >= 0) at = i + 1;
    else if (wasRemoved(p.k) && !gone.current.has(p.k)) items.splice(at++, 0, { ...p, leaving: true });
  }
  useLayoutEffect(() => { last.current = items; present.forEach((k) => gone.current.delete(k)); });
  const done = (k: string) => { gone.current.add(k); redraw((n) => n + 1); };
  return [items, done] as const;
}

/** обёртка строки-блока (карточка, плитка); gap — зазор списка в px, смыкается вместе со строкой */
export function Leave({ leaving, onGone, gap = 0, className, style, children }: { leaving: boolean; onGone: () => void; gap?: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), reduce = !!useReducedMotion();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!leaving || !el) return;
    const a = leaveRow(el, reduce, gap ? { marginBottom: [0, -gap] } : {});
    let live = true;
    void a.finished.then(() => { if (live) onGone(); });
    return () => { live = false; a.stop(); el.style.height = el.style.opacity = el.style.marginBottom = ""; }; // stop() оставляет значения в стиле — сбрасываем, иначе вернувшаяся строка останется сплющенной
  }, [leaving]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} className={cn("group/leave", leaving && "pointer-events-none min-h-0 overflow-hidden", className)} style={style} inert={leaving || undefined} data-leaving={leaving || undefined}>{children}</div>;
}
