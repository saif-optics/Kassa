// Тестовые данные «План-факта» (№70) и «Выручки на сотрудника» (№71): ещё два месяца «по отчёту», своя плановая сумма, расходы дня по разным статьям
// и зарплаты Сергели. Все суммы выдуманные. Подключается только в lib/demoAll.ts (экран ?demo): проверки берут demo.ts разделов, их ожидания не меняются.
import type { Row } from "@/lib/source";

/** rows — уже собранное демо: settings/finance дополняется (отчёт прошлого месяца и остальные настройки остаются), а не заменяется */
export function demoPlanFact(rows: Row[]): Row[] {
  const now = Date.now(), t = new Date(now + 5 * 3600e3), y = t.getUTCFullYear(), mo = t.getUTCMonth(), dd = t.getUTCDate();
  const key = (k: number) => new Date(Date.UTC(y, mo + k, 1)).toISOString().slice(0, 7), day = (back: number) => new Date(Date.UTC(y, mo, Math.max(1, dd - back))).toISOString().slice(0, 10);
  const fin = rows.filter((r) => r.col === "settings" && r.id === "finance").at(-1)?.data as Record<string, unknown> | undefined;
  // отчёт: расходы = сумма статей, итог сходится: выручка − товар − расходы − налог − кредит − менеджеру
  const rep = (rev: number, cogs: number, arts: [string, number][]) => {
    const opex = arts.reduce((a, x) => a + x[1], 0), tax = rev * 0.04, mgr = 8000000, interest = 6000000;
    return { rev, repaid: 0, cogs, opex, opProfit: rev - cogs - opex, tax, taxBase: "all", mgr, mgrAdv: 0, owner: rev - cogs - opex - tax - interest - mgr, checks: 280, inv: 0, src: "отчёт",
      opexArts: arts.map(([n, a]) => ({ n, a })), credit: { body: 0, interest, inOpex: false }, note: "Демо: цифры отчёта выдуманы.", bridge: [] };
  };
  // двухмесячной давности отчёта нарочно нет: на экране видны все три вида месяца — по отчёту, без отчёта и идущий
  const hist = {
    [key(-4)]: rep(170000000, 64000000, [["Аренда", 24000000], ["Зарплата и выплаты персоналу", 25000000], ["Реклама", 4500000], ["Такси и доставка", 2100000], ["Интернет, связь, программы", 1900000], ["Свет и коммунальные", 1600000], ["Хозтовары и ремонт", 2400000], ["Карго", 3000000], ["ИНПС и соцналог", 1200000], ["Прочее", 900000]]),
    [key(-3)]: rep(190000000, 72000000, [["Аренда", 24000000], ["Зарплата и выплаты персоналу", 27000000], ["Реклама", 5500000], ["Такси и доставка", 2300000], ["Интернет, связь, программы", 1900000], ["Свет и коммунальные", 1500000], ["Хозтовары и ремонт", 1800000], ["Карго", 2400000], ["ИНПС и соцналог", 1200000], ["Прочее", 700000]]),
  };
  const E = (n: number, back: number, branch: string, name: string, amount: number): Row => ({ col: "entries", id: "demo_pf" + n, data: { date: day(back), name, type: "exp", cat: "op", branch, amount, source: "day", createdAt: now - 864e5 * 2 } });
  const S = (n: number): Row => ({ col: "payments", id: "pay_demo_pf" + n, data: { name: `Продавец ${n} · Сергели`, kind: "fixed", cat: "salary", amount: 3000000, day: 5, freq: "month", src: "cash", point: "Сергели", match: `продавец ${n}`, from: key(-1), on: true, createdAt: now - 6e5 + n } });
  return [
    { col: "settings", id: "finance", data: { ...(fin || {}), hist: { ...hist, ...((fin?.hist as object) || {}) } } },
    { col: "settings", id: "planfact", data: { [key(0)]: { ads: 6000000 } } },
    E(1, 9, "Премиум", "Премиум за рекламу", 2600000), E(2, 7, "C1", "Блогеру за съёмку", 1500000), E(3, 6, "Сергели", "Обеды", 420000), E(4, 5, "Премиум", "Ремонт кассового стола", 780000),
    E(5, 4, "C1", "Такси", 160000), E(6, 3, "Сергели", "Интернет в магазине", 250000), E(7, 2, "Премиум", "Подарок клиенту", 190000),
    S(5), S(6),
  ];
}
