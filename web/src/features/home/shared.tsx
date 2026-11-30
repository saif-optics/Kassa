// Общее для Главной владельца и Главной ограниченных ролей: переходы с курсором в поле, тона пунктов, линия-искра.
export const GO = (id: string, field?: string) => () => {
  if (field === F_SALE) { try { sessionStorage.setItem("kassa-web.sales.tab", "sale"); } catch { /* без хранилища */ } } // на телефоне открыть вкладку «Продажа»
  location.hash = id; window.scrollTo({ top: 0, behavior: "smooth" });
  // быстрые действия: после перехода — курсор в нужное поле раздела
  if (field) { let n = 0; const t = window.setInterval(() => { const el = document.querySelector<HTMLInputElement>(field); if (el || ++n > 40) { window.clearInterval(t); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true }); } } }, 100); }
};
export const F_SALE = 'input[aria-label="Товар"]', F_EXP = 'input[placeholder="Например: Премиум за такси"]', F_CASH = 'input[aria-label="Сколько наличных в кассе"]';

export const AL_TONE = { minus: "bg-minus-soft text-minus", warn: "bg-warn-soft text-warn", info: "bg-primary/12 text-primary" } as const;
export const tint = (c: string) => ({ background: `color-mix(in srgb, ${c} 16%, transparent)`, color: c });

/** линия-искра на всю ширину hero: 14 дней, толщина линии не масштабируется */
export function HeroLine({ data }: { data: number[] }) {
  if (data.length < 2) return <span />;
  const mx = Math.max(1, ...data), pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${36 - (v / mx) * 32}`).join(" ");
  return <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden className="my-2 min-h-8 w-full flex-1"><polyline points={pts} fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity=".9" /></svg>;
}
