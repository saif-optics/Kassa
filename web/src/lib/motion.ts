// Правила движения: тайминги пилюли навигации — 0,36 с (передний край) и 0,55 с (задний),
// «посадка» карточек — 0,8 с с шагом 0,06 с между соседними.
// DUR и EASE продублированы CSS-переменными --dur-* / --ease-* в index.css — менять обоими файлами вместе.
import { useEffect, useState } from "react";
import { animate } from "motion/react";

export { useReducedMotion } from "motion/react";

export const DUR = { fast: 0.2, base: 0.36, slow: 0.55, land: 0.8 } as const;
export const EASE = { out: [0.215, 0.61, 0.355, 1], inOut: [0.645, 0.045, 0.355, 1], expo: [0.16, 1, 0.3, 1] } as const;
export const STAGGER = 0.06;

// появление с посадкой: i — номер в ряду (потолок 8 — задержка не больше 0,48 с), delay — общая задержка
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const land = (i = 0, delay = 0) => reduced() ? { initial: false as const, animate: { opacity: 1, y: 0, scale: 1 }, transition: { duration: 0 } } : ({
  initial: { opacity: 0, y: 26, scale: 0.985 },
  animate: { opacity: 1, y: 0, scale: 1 },
  transition: { duration: DUR.land, ease: EASE.expo, delay: delay + Math.min(i, 8) * STAGGER },
});

// всплывающая мелочь (кнопки, плашки): fade+scale; при reduced-motion — без движения
export const pop = (r: boolean) => ({
  initial: r ? false as const : { opacity: 0, scale: 0.9 }, animate: { opacity: 1, scale: 1 }, exit: r ? { opacity: 0 } : { opacity: 0, scale: 0.9 },
  transition: { duration: r ? 0 : DUR.fast, ease: EASE.out },
});
// разворот по высоте (панели над полем ввода, плашки)
export const collapse = (r: boolean) => ({
  initial: r ? false as const : { height: 0, opacity: 0 }, animate: { height: "auto", opacity: 1 }, exit: r ? { opacity: 0 } : { height: 0, opacity: 0 },
  transition: { duration: r ? 0 : DUR.fast, ease: EASE.out },
});
// уход удалённой строки списка: прозрачность и высота до нуля (значения — из collapse); extra — что ещё сомкнуть вместе с ней
// (поля, отступ); при reduced-motion — только прозрачность. Высота берётся из offsetHeight: zoom крупного/мелкого текста не искажает.
export function leaveRow(el: HTMLElement, r: boolean, extra: Record<string, [number, number]> = {}) {
  const { exit } = collapse(r), to = exit.opacity;
  return animate(el, r ? { opacity: [1, to] } : { opacity: [1, to], height: [el.offsetHeight, 0], ...extra }, { duration: DUR.fast, ease: EASE.out });
}

// галочка успеха (components/Done.tsx): кольцо, затем галочка — стартует чуть раньше конца кольца; wait — пока въезжает уведомление
export const DONE = { wait: DUR.fast, ring: DUR.base, tick: DUR.fast, overlap: 0.08, ease: EASE.inOut } as const;

// смена раздела и вход нового элемента: лёгкий подъём; exit — только прозрачность
export const rise = (r: boolean, y = 8, dur: number = DUR.base) => ({
  initial: r ? false as const : { opacity: 0, y }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 },
  transition: { duration: r ? 0 : dur, ease: EASE.out },
});

export const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: DUR.fast } };

// число плавно «набегает» до value; без движения при reduced-motion и в скрытой вкладке
export function useCountUp(value: number, ms = 600) {
  const [v, setV] = useState(value);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) { setV(value); return; }
    const from = v, t0 = performance.now();
    let id = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
      setV(from + (value - from) * e);
      if (p < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, ms]);
  return v;
}
