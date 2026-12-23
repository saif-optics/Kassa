// Отметка «эту запись удалили»: списки по ней отличают удаление от фильтра или смены страницы и схлопывают только удалённую строку.
const removed = new Map<string, number>();
const TTL = 15_000; // дольше не помним: неудачное удаление не должно отзываться позже

/** пометить id перед удалением — вызывают мутации (useData, задания) */
export function markRemoved(id: string) {
  const now = Date.now();
  removed.forEach((at, k) => { if (now - at > TTL) removed.delete(k); });
  removed.set(id, now);
}
/** удаляли ли запись только что */
export const wasRemoved = (id: string) => Date.now() - (removed.get(id) ?? 0) < TTL;
