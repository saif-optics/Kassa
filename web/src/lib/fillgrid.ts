// Сетка одинаковых карточек без «сироты» в последнем ряду: число колонок берётся из тех, что помещаются по ширине (карточка не уже min),
// наибольшее, на которое число карточек делится без остатка; нет такого — то, где последний ряд полнее всего.
// Неполный последний ряд делит ширину поровну (сетка из НОК колонок, карточки тянутся через span). Высота рядов — auto-rows-fr.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** число колонок для n карточек при ширине w (px), минимальной ширине карточки min и зазоре gap */
export function pickCols(n: number, w: number, min: number, gap: number, max = 6): number {
  if (n < 2) return 1;
  const fit = Math.max(1, Math.min(max, n, Math.floor((w + gap) / (min + gap))));
  if (fit < 2) return 1;
  let best = 0, bestLast = 0;
  for (let c = fit; c >= 2; c--) {
    const last = n % c === 0 ? c : n % c;
    if (n % c === 0) return c;
    if (last > bestLast) { best = c; bestLast = last; }
  }
  return best || fit;
}

/** стиль сетки и span-ы карточек: полные ряды — по cols колонок, последний — поровну на всю ширину */
export function fillLayout(n: number, cols: number): { style: CSSProperties; span: (i: number) => CSSProperties | undefined } {
  const r = n % cols || cols, full = n - r, l = cols * r / gcd(cols, r), total = l;
  return {
    style: { gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` },
    span: (i) => ({ gridColumn: `span ${i < full ? total / cols : total / r}` }),
  };
}

/** ref сетки + готовые стили; пока ширина неизвестна — 2 колонки */
export function useFillGrid<T extends HTMLElement>(n: number, min: number, gap: number, max = 6, dep?: unknown) {
  const ref = useRef<T>(null), [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => setW(el.clientWidth);
    f(); const ro = new ResizeObserver(f); ro.observe(el);
    return () => ro.disconnect();
  }, [dep]);
  const cols = w ? pickCols(n, w, min, gap, max) : Math.min(2, Math.max(1, n));
  return { ref, cols, ...fillLayout(n, cols) };
}
