// Разделы отдельными частями: ленивая загрузка, подгрузка в простое и по наведению, защита от устаревших частей после новой выкладки.
import { Component, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import type { Data } from "@/lib/types";

type Page = ComponentType<{ d: Data }>;
type Mod = { default: Page };
const L: Record<string, () => Promise<Mod>> = {
  home: () => import("@/features/home/HomePage").then((m) => ({ default: m.HomePage })),
  kassa: () => import("@/features/kassa/KassaPage").then((m) => ({ default: m.KassaPage as Page })),
  report: () => import("@/features/report/ReportPage").then((m) => ({ default: m.ReportPage })),
  pay: () => import("@/features/pay/PayPage").then((m) => ({ default: m.PayPage })),
  sales: () => import("@/features/sales/SalesPage").then((m) => ({ default: m.SalesPage })),
  recon: () => import("@/features/recon/ReconPage").then((m) => ({ default: m.ReconPage })),
  analytics: () => import("@/features/analytics/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })),
  plan: () => import("@/features/plan/PlanPage").then((m) => ({ default: m.PlanPage })),
  lens: () => import("@/features/lens/LensPage").then((m) => ({ default: m.LensPage })),
  batch: () => import("@/features/stock/StockPage").then((m) => ({ default: m.StockPage })),
  tasks: () => import("@/features/tasks/TasksPage").then((m) => ({ default: m.TasksPage as Page })),
  chat: () => import("@/features/chat/ChatPage").then((m) => ({ default: m.ChatPage as Page })),
  users: () => import("@/features/users/UsersPage").then((m) => ({ default: m.UsersPage as unknown as Page })),
  office: () => import("@/features/office/OfficePage").then((m) => ({ default: m.OfficePage as unknown as Page })),
  kit: () => import("@/features/home/KitDemo").then((m) => ({ default: m.KitDemo as unknown as Page })),
};
const lazies: Record<string, Page> = {}, done: Record<string, Page> = {}, wait: Record<string, Promise<Mod>> = {};
let quiet = 0; // идёт фоновая подгрузка: её сбой не должен перезагружать страницу под руками

/** загрузить часть раздела (один раз); ошибка фоновой подгрузки молча игнорируется */
export function prefetch(id: string): Promise<unknown> {
  const f = L[id]; if (!f || done[id]) return Promise.resolve();
  quiet++;
  wait[id] ||= f().then((m) => { done[id] = m.default; return m; }, (e) => { delete wait[id]; throw e; });
  return wait[id].catch(() => {}).finally(() => { quiet--; });
}
/** подгружать части по очереди в простое (после первой отрисовки); возвращает отмену */
export function prefetchIdle(ids: string[]) {
  let stop = false, h = 0;
  const idle = (cb: () => void) => { const w = window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number }; if (w.requestIdleCallback) w.requestIdleCallback(cb, { timeout: 2500 }); else h = window.setTimeout(cb, 300); };
  const next = (i: number) => { if (stop || i >= ids.length) return; idle(() => { if (stop) return; prefetch(ids[i]).then(() => next(i + 1)); }); };
  h = window.setTimeout(() => next(0), 800);
  return () => { stop = true; clearTimeout(h); };
}
/** страница раздела: уже загруженная рисуется сразу, без запасного вида */
export function Section({ id, d }: { id: string; d: Data }) {
  const key = L[id] ? id : "home";
  const C = done[key] || (lazies[key] ||= lazy(() => (wait[key] ||= L[key]().then((m) => { done[key] = m.default; return m; }, (e) => { delete wait[key]; throw e; }))));
  return <C d={d} />;
}

// устаревшие части после новой выкладки: один раз перезагружаем страницу (адрес и #раздел сохраняются), при повторе — сообщение
const FLAG = "kassa-chunk-reload";
const recent = () => { try { return Date.now() - Number(sessionStorage.getItem(FLAG) || 0) < 30000; } catch { return true; } };
export const isChunkError = (e: unknown) => /dynamically imported module|Importing a module script failed|Failed to fetch|error loading dynamically|Unable to preload|ChunkLoad/i.test(String((e as Error)?.message || e));
function reloadOnce(): boolean {
  if (recent()) return false;
  try { sessionStorage.setItem(FLAG, String(Date.now())); } catch { return false; }
  location.reload(); return true;
}
if (typeof window !== "undefined") window.addEventListener("vite:preloadError", () => { if (!quiet) reloadOnce(); });

/** запасной вид раздела: те же блоки, что у экрана загрузки данных, чтобы раскладка не прыгала */
export const SectionSkeleton = () => (
  <div className="grid gap-4"><Skeleton className="h-24 rounded-3xl" /><div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-3xl" />)}</div><Skeleton className="h-96 rounded-3xl" /></div>
);

/** граница ошибок раздела: сбой части — перезагрузка один раз, потом понятное сообщение с кнопкой */
export class SectionBoundary extends Component<{ children: ReactNode }, { err: unknown }> {
  state = { err: null as unknown };
  static getDerivedStateFromError(err: unknown) { return { err: err || new Error("ошибка") }; }
  componentDidCatch(err: unknown) { console.error("раздел не открылся:", err); if (isChunkError(err)) reloadOnce(); }
  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    const chunk = isChunkError(err);
    return (
      <div role="alert" className="glass flex flex-col items-start gap-3 rounded-3xl p-6">
        <p className="text-[15px]">{chunk ? "Не удалось загрузить раздел. Проверьте интернет и обновите страницу." : "Раздел не открылся из-за ошибки. Обновите страницу."}</p>
        <Button className="rounded-full" onClick={() => { try { sessionStorage.removeItem(FLAG); } catch { /* нет хранилища */ } location.reload(); }}>Обновить</Button>
      </div>
    );
  }
}
export { Suspense };
