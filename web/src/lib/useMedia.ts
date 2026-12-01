// Подписка на media query; useIsPhone — экран уже 640px (карточки вместо таблиц, фильтры в листе).
import { useEffect, useLayoutEffect, useState } from "react";

export function useMedia(query: string) {
  const [v, setV] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query), f = () => setV(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [query]);
  return v;
}

export const useIsPhone = () => useMedia("(max-width: 639px)");

/** множитель размера текста (мелкий .9 / обычный 1 / крупный 1.1): innerHeight и getBoundingClientRect — в экранных пикселях, поэтому высоты от окна делим на него */
export const uiZ = () => (typeof document === "undefined" ? 1 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-z")) || 1);

/** контейнер раздела уже 640 px (контейнерные запросы @container main): окно ≥640, но сайдбар и поля съедают ширину — раскладка телефонная */
export function useNarrowMain(min = 640) {
  const [v, setV] = useState(false);
  useLayoutEffect(() => {
    const el = document.querySelector("[data-main]"); if (!el) return;
    const f = () => { const c = getComputedStyle(el); setV(el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) < min); };
    f(); const ro = new ResizeObserver(f); ro.observe(el); window.addEventListener("resize", f);
    return () => { ro.disconnect(); window.removeEventListener("resize", f); };
  }, [min]);
  return v;
}
