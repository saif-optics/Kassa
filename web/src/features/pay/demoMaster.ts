// Тестовые данные «Работы мастера» (выдуманные): настройка settings/master, строка зарплаты мастера C1 и его чеки без оправы.
// Подключается только в lib/demoAll.ts (экран ?demo); проверочные скрипты этот файл не импортируют — их ожидания не меняются.
import type { Row } from "@/lib/source";

export function demoMaster(): Row[] {
  const now = Date.now(), t = new Date(now + 5 * 3600e3), y = t.getUTCFullYear(), mo = t.getUTCMonth(), dd = t.getUTCDate();
  const iso = (x: Date) => x.toISOString().slice(0, 10), day = (back: number) => iso(new Date(Date.UTC(y, mo, Math.max(1, dd - back)))), from = iso(new Date(Date.UTC(y, mo - 1, 1)));
  let n = 0;
  // чек Billz: billz — номер заказа, check — последние цифры (у m1 и m2 одинаковые: это разные чеки)
  const S = (billz: string, back: number, check: string, cat: string, product: string, sum: number, x: Record<string, unknown> = {}): Row =>
    ({ col: "sales", id: `demo_ms_${++n}`, data: { date: day(back), point: "C1", cat, product, qty: sum < 0 ? -1 : 1, price: Math.abs(sum), sum, check, pay: "Терминал", pays: null, billz, note: "Демо: чек Billz", createdAt: now - 864e5 * back + n, ...x } });
  return [
    { col: "payments", id: "pay_demo_master", data: { name: "Мастер · C1", kind: "fixed", cat: "salary", amount: 4000000, day: 5, freq: "month", src: "cash", point: "C1", match: "мастер c1", from: from.slice(0, 7), on: true, createdAt: now - 65e4 } },
    { col: "settings", id: "master", data: {
      scale: [{ to: 1000000, a: 50000 }, { to: 6000000, a: 100000 }, { to: null, a: 500000 }],
      points: { "C1": true }, from, workers: [{ pay: "pay_demo_master", point: "C1", from: null, to: null }], skip: [], force: [], updatedAt: now - 864e5,
    } },
    S("demo-m1", 6, "101", "Очковые линзы", "Линзы", 850000),
    S("demo-m2", 6, "101", "Очковые линзы", "Линзы", 1030000),           // другой чек с тем же номером: без платы мастеру 980 000 → 50 000
    S("demo-m3", 5, "102", "Очковые линзы", "Линзы", 6900000),           // → 500 000
    S("demo-m4", 4, "103", "Очковые линзы", "Линзы", 1400000), S("demo-m4", 4, "103", "Оправы", "Оправа 6604", 700000), // наша оправа — не считается
    S("demo-m5", 3, "104", "Очковые линзы", "Линзы", 600000, { price: 1200000, debt: 600000 }),                          // долг — ожидает
    S("demo-m6", 2, "105", "Очковые линзы", "Линзы", -850000),           // возврат чека m1 — минус 50 000
    S("demo-m8", 1, "107", "Очковые линзы", "Линзы прогрессивные, для работы за компьютером", 1560000, { qty: 2, price: 780000 }), // две пары — 2 × 50 000
    S("demo-m7", 2, "106", "Очковые линзы", "Линзы", -777000),           // возврат без продажи — «уточнить»
  ];
}
