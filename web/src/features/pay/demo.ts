// Тестовые долги раздела «Платежи» (выдуманные): учредителю по трём точкам, копящийся долг аренды, менеджеру; зарплаты продавцов с KPI;
// постоянные расходы точек (их же берёт «Окупаемость» раздела «План» — один набор платежей на оба раздела).
// Подхватываются сами только в режиме ?demo (lib/demoAll.ts); сверка parity их не видит — она читает только lib/demo.ts.
import type { Row } from "@/lib/source";

/** данные группы «Финансы» в «Аналитике» (analytics/fin.ts, показатели 60–69), которых нет в других демо: сдача наличных на счёт
 *  (перевод, не расход) в каждом из трёх месяцев, долг без суммы и крупный разовый платёж со счёта через 3 дня (в прогнозе виден разрыв).
 *  Остальное для группы уже есть: платежи и учредитель (здесь), KPI и долги покупателей (sales/demo), окупаемость (plan/demo),
 *  выписка (lib/demo, report/demo), касса и резерв (lib/demo). Здесь, а не в analytics/demo.ts: тот файл читает сверка parity «Аналитики». */
export function demoFin(): Row[] {
  const now = Date.now(), today = new Date(now + 5 * 3600e3), iso = (x: Date) => x.toISOString().slice(0, 10), out: Row[] = [];
  const y = today.getUTCFullYear(), mo = today.getUTCMonth(), dd = today.getUTCDate();
  for (let k = 0; k < 3; k++) {
    const day = k === 2 ? Math.max(1, Math.min(9, dd - 1)) : 9;
    out.push({ col: "entries", id: "an_mv" + k, data: { date: iso(new Date(Date.UTC(y, mo - 2 + k, day))), name: "Сдача наличных на счёт", type: "exp", cat: "oth", branch: "Общее", amount: 4000000, source: "manual", createdAt: now - 864e5 * 3 } });
  }
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  out.push({ col: "payments", id: "an_pay_batch", data: { name: "Закуп оправ (партия)", kind: "plan", cat: "other", amount: 95000000, date: iso(new Date(Date.UTC(y, mo, Math.min(dd + 3, last)))), src: "bank", point: "Общее", on: true, createdAt: now - 5e5 } });
  // список вложений (settings/invest, справочно в №60 «по деньгам»): с 19.12.2026 вложения — только по этому списку.
  // С 20.12.2026 строка кассы с той же датой и суммой, что у элемента списка, — не расход (invMatchOf): пара «расход + элемент» в прошлом месяце
  // (месяц по отчёту) и в текущем; «Кондиционер» со счёта строки в выписке не имеет — на экране предупреждение «нет в кассе и выписке»
  const invPast = iso(new Date(Date.UTC(y, mo - 1, 14))), invNow = iso(new Date(Date.UTC(y, mo, Math.max(1, dd - 3))));
  out.push({ col: "entries", id: "an_inv1", data: { date: invPast, name: "Витрина для C1 (демо)", type: "exp", cat: "oth", branch: "Общее", amount: 3500000, source: "manual", createdAt: now - 864e5 * 20 } });
  out.push({ col: "entries", id: "an_inv2", data: { date: invNow, name: "Стеллажи для C1 (демо)", type: "exp", cat: "oth", branch: "Общее", amount: 2400000, source: "manual", createdAt: now - 864e5 * 3 } });
  out.push({ col: "settings", id: "invest", data: { items: [
    { d: iso(new Date(Date.UTC(y, mo, Math.max(1, dd - 2)))), p: "C1", n: "Витрины и мебель (демо)", a: 12000000, src: "учредитель" },
    { d: iso(new Date(Date.UTC(y, mo - 1, 12))), p: "C1", n: "Кондиционер (демо)", a: 6500000, src: "р/с" },
    { d: invPast, p: "C1", n: "Витрина (демо)", a: 3500000, src: "касса" },
    { d: invNow, p: "C1", n: "Стеллажи (демо)", a: 2400000, src: "касса" },
  ] } });
  out.push({ col: "payments", id: "an_pay_nosum", data: { name: "Долг за ремонт (сумма уточняется)", kind: "debt", cat: "debt", src: "cash", point: "Общее", on: true, createdAt: now - 4e5 } });
  // оплата кредита с курсом в тексте (курс выдуманный): 30 000 000 ÷ 12 345,67 ≈ 2 430 $ ≥ тела 2 000 $ (settings/finance.credit в analytics/demo.ts) →
  // в №60 «по деньгам» тело 2 000 × 12 345,67 — «Вне P&L», остаток — «Проценты по кредиту»; в №67 у «Кредит» (pay_credit, lib/demo) — «тело снято 1 раз».
  // Ставится на прошедшее воскресенье месяца: у будних дней выписка своя (lib/demo и report/demo пересобирают их, строка бы потерялась)
  for (let k = dd - 1; k >= 1; k--) {
    const sun = new Date(Date.UTC(y, mo, k)); if (sun.getUTCDay() !== 0) continue;
    out.push({ col: "report", id: iso(sun), data: { date: iso(sun), bank: [{ a: 30000000, n: "Оплата кредита (покупка валюты по курсу 12 345,67)" }] } });
    break;
  }
  return out;
}

export function demoExtra(): Row[] {
  const t = new Date(Date.now() + 5 * 3600e3), y = t.getUTCFullYear(), mo = t.getUTCMonth(), now = Date.now();
  const key = (k: number) => new Date(Date.UTC(y, mo + k, 1)).toISOString().slice(0, 7);
  const P = (id: string, data: Record<string, unknown>, k: number) => ({ col: "payments", id, data: { kind: "debt", cat: "debt", src: "bank", on: true, createdAt: now - 8e5 + k, ...data } });
  return [
    ...demoFin(),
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
    // постоянные расходы точек для «Окупаемости» в разделе «План» (plan/beLogic.ts): свет, аренда и кредит C1, связь сети,
    // и платёж точки не из списка («Другие точки» — в расчёт не входит). Круглые выдуманные суммы.
    ...([
      ["pay_demo_lp", { name: "Свет Премиум", cat: "utility", amount: 1100000, day: 12, src: "cash", point: "Премиум" }],
      ["pay_demo_rc1", { name: "Аренда C1", cat: "rent", amount: 17500000, day: 15, src: "bank", point: "C1", match: "аренда c1" }],
      ["pay_demo_lc1", { name: "Свет C1", cat: "utility", amount: 1400000, day: 12, src: "cash", point: "C1" }],
      ["pay_demo_kc1", { name: "Кредит на ремонт C1", cat: "credit", amount: 4000000, day: 20, src: "bank", point: "C1", match: "ремонт c1" }],
      ["pay_demo_net", { name: "Связь и интернет", cat: "service", amount: 450000, day: 8, src: "bank", point: "Общее" }],
      ["pay_demo_wh", { name: "Склад на выезде", cat: "rent", amount: 700000, day: 8, src: "cash", point: "Склад" }],
    ] as [string, Record<string, unknown>][]).map(([id, x], i) => ({ col: "payments", id, data: { kind: "fixed", freq: "month", from: key(-2), on: true, createdAt: now - 6e5 + i, ...x } })),
  ];
}
