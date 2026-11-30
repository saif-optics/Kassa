// Укладка блоков без дыр для ограниченных ролей: блоки собраны в «ряды-группы» (общая высота), в группе — колонки;
// отсутствующий блок отдаёт место соседям: ширины колонок пересчитываются на всю строку, столбик из двух блоков
// при одном оставшемся занимает всю высоту. Размещение явное (grid-column / grid-row), поэтому дыр быть не может.
import { useLayoutEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** режим по ширине контейнера раздела: 2 колонки (до 640), 6 (до 1024), 12 (до 1600), 12w — широкий */
export type Mode = "2" | "6" | "12" | "12w";
export const COLS: Record<Mode, number> = { "2": 2, "6": 6, "12": 12, "12w": 12 };
const modeOf = (w: number): Mode => (w < 640 ? "2" : w < 1024 ? "6" : w < 1600 ? "12" : "12w");

export function useMode(): Mode {
  const [m, setM] = useState<Mode>(() => modeOf(typeof window === "undefined" ? 1200 : window.innerWidth));
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-main]"); if (!el) return;
    const f = () => { const c = getComputedStyle(el); setM(modeOf(el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight))); };
    f(); const ro = new ResizeObserver(f); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return m;
}

export interface PCol { w: number; ids: string[] }
export interface Group { h: number; cols: PCol[] }
export interface Placed { id: string; c: number; r: number; w: number; h: number }

/** целые ширины в сумме на total, пропорционально желаемым (больший остаток — первым) */
function scale(ws: number[], total: number): number[] {
  const s = ws.reduce((a, b) => a + b, 0) || 1, ex = ws.map((w) => (w * total) / s), fl = ex.map((x) => Math.max(1, Math.floor(x)));
  let rest = total - fl.reduce((a, b) => a + b, 0);
  const ord = ex.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0 && ord.length; k = (k + 1) % ord.length, rest--) fl[ord[k][1]]++;
  // лишнее снимаем с самых широких колонок (не ниже 1), счётчик уменьшается только при реальном уменьшении
  while (rest < 0 && fl.some((x) => x > 1)) { const i = fl.indexOf(Math.max(...fl)); fl[i]--; rest++; }
  return fl;
}

export function place(groups: Group[], has: (id: string) => boolean, total: number): Placed[] {
  const out: Placed[] = []; let row = 1;
  for (const g of groups) {
    const cols = g.cols.map((c) => ({ w: c.w, ids: c.ids.filter(has) })).filter((c) => c.ids.length);
    if (!cols.length) continue;
    const h = Math.max(g.h, ...cols.map((c) => c.ids.length)), ws = scale(cols.map((c) => c.w), total);
    let x = 1;
    cols.forEach((c, i) => {
      const n = c.ids.length, base = Math.floor(h / n); let y = row;
      c.ids.forEach((id, k) => { const hh = base + (k === 0 ? h - base * n : 0); out.push({ id, c: x, r: y, w: ws[i], h: hh }); y += hh; });
      x += ws[i];
    });
    row += h;
  }
  return out;
}

/** поток блоков слева направо: ряд закрывается, когда следующий не помещается; высота ряда — наибольшая из блоков */
export function flow(items: { id: string; w: number; h: number }[], total: number): Group[] {
  const gs: Group[] = []; let cur: Group | null = null, acc = 0;
  for (const it of items) {
    if (!cur || acc + it.w > total) { cur = { h: 1, cols: [] }; gs.push(cur); acc = 0; }
    cur.cols.push({ w: it.w, ids: [it.id] }); cur.h = Math.max(cur.h, it.h); acc += it.w;
  }
  return gs;
}

/** сетка: nodes — блоки по id (null — нет); не вошедшие в раскладку остаются в DOM скрытыми (состояние форм не теряется) */
export function Pack({ mode, groups, nodes, className }: { mode: Mode; groups: Group[]; nodes: Record<string, ReactNode>; className: string }) {
  const n = COLS[mode], placed = place(groups, (id) => !!nodes[id], n), by = new Map(placed.map((p) => [p.id, p]));
  return (
    <div className={cn("grid", className)} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {Object.keys(nodes).filter((id) => nodes[id]).map((id) => { const p = by.get(id);
        return <div key={id} data-blk={id} className="min-h-0 min-w-0 [&>*]:h-full" style={p ? { gridColumn: `${p.c} / span ${p.w}`, gridRow: `${p.r} / span ${p.h}` } : { display: "none" }}>{nodes[id]}</div>; })}
    </div>
  );
}
