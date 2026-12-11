// Закрытые точки (settings/sales.closed: точка → последняя рабочая дата YYYY-MM-DD).
// Чистые функции без react и supabase: их вызывают и расчёты разделов (logic.ts), и node-сверки.
// Дата всегда приходит параметром — «сегодня» здесь не читается.

export type Closed = Record<string, string>;
const ISO = /^\d{4}-\d\d-\d\d$/;

/** пометки закрытия из настроек: только строки вида YYYY-MM-DD, битые значения пропускаются */
export function readClosed(raw: unknown): Closed {
  const out: Closed = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [p, v] of Object.entries(raw as Record<string, unknown>)) if (p && typeof v === "string" && ISO.test(v)) out[p] = v;
  return out;
}

/** точка закрыта на дату: пометка есть и дата позже последнего рабочего дня; пустая дата — не закрыта */
export const isClosed = (closed: Closed | null | undefined, pt: string, date: string) => {
  const last = closed?.[pt];
  return !!last && !!date && date > last;
};

/** точки, работающие на дату (порядок списка не меняется) */
export const activePoints = (points: string[], closed: Closed | null | undefined, date: string) => points.filter((p) => !isClosed(closed, p, date));

/** точки для формы записи на дату: рабочие на эту дату + точка редактируемой записи (она не пропадает и не сбрасывается) */
export const formPoints = (points: string[], closed: Closed | null | undefined, date: string, keep?: string | null) => {
  const on = activePoints(points, closed, date);
  return keep && points.includes(keep) && !on.includes(keep) ? points.filter((p) => on.includes(p) || p === keep) : on;
};

/** точка закрыта хоть на какую-то дату (для подписей «до DD.MM») */
export const closedOn = (closed: Closed | null | undefined, pt: string) => (closed && ISO.test(closed[pt] || "") ? closed[pt] : "");

/** «DD.MM.YYYY» */
export const dLongC = (s: string) => (s ? s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4) : "");

// ---- подписи: «Премиум, Яшнабад и C1», «Премиума, Яшнабада и C1» ----
const GEN: Record<string, string> = { "Премиум": "Премиума", "Яшнабад": "Яшнабада" };
/** родительный падеж названия точки (несклоняемые — как есть) */
export const ptGen = (p: string) => GEN[p] || p;
/** «A», «A и B», «A, B и C» */
export const joinRu = (a: string[]) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " и " + a[a.length - 1]);
