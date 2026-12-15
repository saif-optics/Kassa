// Телефон: высота видимой области с учётом клавиатуры (visualViewport) в единицах страницы (с поправкой на размер текста --ui-z).
import { useEffect, useState } from "react";
import { uiZ } from "@/lib/useMedia";

export function useVisualViewport(on: boolean) {
  const read = () => { const v = window.visualViewport, z = uiZ(); return { h: Math.round((v?.height ?? window.innerHeight) / z), top: Math.round((v?.offsetTop ?? 0) / z) }; };
  const [s, setS] = useState(read);
  useEffect(() => {
    if (!on) return;
    const f = () => setS(read()), v = window.visualViewport;
    f(); v?.addEventListener("resize", f); v?.addEventListener("scroll", f); window.addEventListener("resize", f);
    return () => { v?.removeEventListener("resize", f); v?.removeEventListener("scroll", f); window.removeEventListener("resize", f); };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
