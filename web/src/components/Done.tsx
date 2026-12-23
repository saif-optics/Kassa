// Галочка успеха: кольцо и галочка дорисовываются. Только для редких действий (сохранение настроек, пересчёт кассы) —
// ставится значком уведомления sonner, поэтому кнопки и вёрстка не сдвигаются. При «уменьшить движение» — сразу готовая.
import { motion } from "motion/react";
import { toast } from "sonner";
import { DONE, useReducedMotion } from "@/lib/motion";

function Done() {
  const reduce = useReducedMotion();
  // штрих 100 при зазоре 200 и сдвиге 110 целиком за началом линии: иначе круглый конец виден точкой ещё до дорисовки
  const draw = (delay: number, duration: number) => reduce ? { initial: false as const, animate: { strokeDashoffset: 0 } }
    : { initial: { strokeDashoffset: 110 }, animate: { strokeDashoffset: 0 }, transition: { delay, duration, ease: DONE.ease } };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0" data-done aria-hidden="true">
      <motion.circle cx="12" cy="12" r="10" pathLength={100} strokeDasharray="100 200" transform="rotate(-90 12 12)" {...draw(DONE.wait, DONE.ring)} />
      <motion.path d="M7.5 12.4l3 3 6-6.4" pathLength={100} strokeDasharray="100 200" {...draw(DONE.wait + DONE.ring - DONE.overlap, DONE.tick)} />
    </svg>
  );
}

/** уведомление об успехе редкого действия — с дорисовывающейся галочкой */
export const toastDone = (text: string) => toast.success(text, { icon: <Done /> });
