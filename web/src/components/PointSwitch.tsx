// Переключатель точек для роли с точками просмотра: «Все точки» и каждая точка (сегменты как вкладки месяцев «Платежей»).
// Цвет точки — по общему списку точек (как в остальных разделах). Без точек просмотра не рисуется.
import { Segments } from "@/components/Segments";
import { PCOL } from "@/features/sales/logic";
import { ALL, type PointSel } from "@/lib/points";

export function PointSwitch({ s, all, withAll = true, className }: { s: PointSel; all: string[]; withAll?: boolean; className?: string }) {
  if (!s.multi) return null;
  const col = (p: string) => { const i = all.indexOf(p); return PCOL[(i < 0 ? all.length : i) % PCOL.length]; };
  const items = [
    ...(withAll ? [{ key: ALL, label: <><i className="size-2 rounded-full bg-primary" />Все точки</> }] : []),
    ...s.pts.map((p) => ({ key: p, label: <><i className="size-2 rounded-full" style={{ background: col(p) }} />{p}</> })),
  ];
  return <Segments aria-label="Точка" items={items} value={s.value} onChange={s.set} className={className} />;
}
