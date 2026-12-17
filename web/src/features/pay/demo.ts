// Тестовые долги раздела «Платежи» (выдуманные): учредителю по трём точкам, копящийся долг аренды, менеджеру; зарплаты продавцов с KPI.
// Подхватываются сами только в режиме ?demo (lib/demoAll.ts); сверка parity их не видит — она читает только lib/demo.ts.
import type { Row } from "@/lib/source";

export function demoExtra(): Row[] {
  const t = new Date(Date.now() + 5 * 3600e3), y = t.getUTCFullYear(), mo = t.getUTCMonth(), now = Date.now();
  const key = (k: number) => new Date(Date.UTC(y, mo + k, 1)).toISOString().slice(0, 7);
  const P = (id: string, data: Record<string, unknown>, k: number) => ({ col: "payments", id, data: { kind: "debt", cat: "debt", src: "bank", on: true, createdAt: now - 8e5 + k, ...data } });
  return [
    // учредителю — по строке на точку, одна группа; погашения вручную (слов поиска нет)
    P("pay_demo_f1", { name: "Учредителю · Премиум", group: "founder", point: "Премиум", total: 30000000, paid0: 5000000 }, 1),
    P("pay_demo_f2", { name: "Учредителю · Яшнабад", group: "founder", point: "Яшнабад", total: 20000000 }, 2),
    P("pay_demo_f3", { name: "Учредителю · C1", group: "founder", point: "C1", total: 40000000, paid0: 10000000 }, 3),
    // аренда, которая копится: 1 000 000 в месяц с трёх месяцев назад, без начального долга
    P("pay_demo_rent", { name: "Аренда Премиум (долг)", cat: "rent", point: "Премиум", accrue: 1000000, from: key(-3) }, 4),
    // менеджеру — без графика
    P("pay_demo_mgr", { name: "Менеджеру", point: "Общее", total: 3000000 }, 5),
    // зарплаты выдуманных продавцов: к ним привязан KPI (settings/kpi — в features/sales/demo.ts, sellers[].pay)
    ...[["pay_demo_s1", "Продавец 1 · Премиум", "Премиум"], ["pay_demo_s2", "Продавец 2 · Премиум", "Премиум"], ["pay_demo_s3", "Продавец 3 · C1", "C1"], ["pay_demo_s4", "Продавец 4 · C1", "C1"]]
      .map(([id, name, point], i) => ({ col: "payments", id, data: { name, kind: "fixed", cat: "salary", amount: 3000000, day: 5, freq: "month", src: "cash", point, match: name.split(" · ")[0].toLowerCase(), from: key(-1), on: true, createdAt: now - 7e5 + i } })),
  ];
}
