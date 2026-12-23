// Вложенные скругления: чтобы углы элемента и карточки имели общий центр.

/** Радиус элемента внутри блока (px): outer — радиус блока, gap — отступ элемента от его края, border — толщина рамки блока.
 *  Обычно outer − gap − border, но не меньше половины outer. При отступе от двух радиусов и больше углы не связаны:
 *  возвращаем null — элемент берёт свой обычный радиус. */
export function innerRadius(outer: number, gap: number, border = 0): number | null {
  if (gap >= 2 * outer) return null;
  return Math.max(outer - gap - border, outer / 2);
}
