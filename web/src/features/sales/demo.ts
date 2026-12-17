// Тестовые данные раздела «Продажи»: выдуманные позиции с товарами, чеками, смешанной оплатой, скидкой и долгом.
// Общие продажи (без товаров) лежат в lib/demo.ts; эти — для календаря, журнала и «По товарам». Реальных сумм здесь нет.
import type { Row } from "../../lib/source";

const iso = (d: Date) => d.toISOString().slice(0, 10);
function rnd(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function demoExtra(): Row[] {
  const r = rnd(11), out: Row[] = [], now = Date.now(), today = new Date(now + 5 * 3600e3);
  const start = new Date(today); start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - 1);
  const CAT: [string, string, number][] = [
    ["Оправы", "Оправа 5801", 320000], ["Оправы", "Оправа 7708", 450000], ["Детские оправы", "Детская оправа 301", 180000], ["Очковые линзы", "Линзы 1.61 блю-блок", 380000],
    ["Очковые линзы", "Линзы Seiko 1.67", 760000], ["Солнцезащитные очки", "Солнцезащитные очки 9102", 520000], ["Контактные линзы", "Контактные линзы Acuvue", 250000],
    ["Растворы и капли", "Раствор 360 мл", 70000], ["Аксессуары", "Футляр", 30000], ["Ремонт и услуги", "Замена носоупора", 20000],
  ];
  const pays = ["Наличные", "Терминал", "QR/Payme", "Перечисление"];
  let n = 0;
  for (let d = new Date(start); iso(d) < iso(today); d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0) continue;
    const day = iso(d);
    for (const p of ["Премиум", "Яшнабад", "C1"]) {
      const checks = 1 + Math.floor(r() * 4);
      for (let c = 1; c <= checks; c++) {
        const items = 1 + Math.floor(r() * 2), pay = pays[Math.floor(r() * 4)];
        for (let i = 0; i < items; i++) {
          const [cat, product, price] = CAT[Math.floor(r() * CAT.length)], qty = r() < 0.12 ? 2 : 1, full = price * qty, disc = r() < 0.15 ? Math.round(full * 0.1 / 1000) * 1000 : 0, sum = full - disc;
          const mixed = !i && r() < 0.18 && sum >= 100000, data: Record<string, unknown> = { date: day, point: p, cat, product, qty, price, sum, check: String(c), createdAt: now - 864e5 + ++n };
          if (mixed) { const a = Math.round(sum / 2 / 1000) * 1000; data.pay = "Смешанная"; data.pays = { "Наличные": a, "Терминал": sum - a }; } else { data.pay = pay; data.pays = null; }
          if (!mixed && r() < 0.05) data.debt = 50000;
          out.push({ col: "sales", id: "sales_" + n, data });
        }
      }
    }
    if (d.getUTCDay() === 3) out.push({ col: "entries", id: "sales_exp_" + day, data: { date: day, name: "C1 за доставку линз", type: "exp", cat: "op", amount: 40000, branch: "C1", source: "day", createdAt: now - 864e5 } });
  }
  // Долги в формате пометок: два открытых (один из прошлого месяца), один закрытый погашением. Суммы выдуманные.
  const dd = (back: number) => iso(new Date(today.getTime() - 864e5 * back)), dm = (day: string) => day.slice(8, 10) + "." + day.slice(5, 7);
  const dA = dd(6), dB = dd(3), dOld = iso(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 12)));
  const mk = (id: string, date: string, point: string, product: string, sum: number, note: string, cat = "Оправы") => out.push({ col: "sales", id, data: { date, point, cat, product, qty: 1, price: sum, sum, check: "90", pay: "Наличные", pays: null, note, createdAt: now - 864e5 + ++n } });
  mk("sales_debt1", dA, "Премиум", "Оправа 7708", 400000, "Чек 1 000 000, задаток 400 000 наличными; долг 600 000 не записан");
  mk("sales_debt2", dB, "Яшнабад", "Оправа 5801", 300000, "Чек 800 000, задаток 300 000 наличными; долг 500 000 не записан");
  mk("sales_debt3", dOld, "Премиум", "Линзы Seiko 1.67", 200000, "Чек 700 000, задаток 200 000 наличными; долг 500 000 не записан", "Очковые линзы");
  mk("sales_debt1p", dd(2), "Премиум", "Погашение долга Оправа 7708 (продажа " + dm(dA) + ")", 600000, "Долг 600 000 от " + dm(dA) + ", оплачено 600 000 наличными — долг закрыт", "Погашения долгов");
  // KPI продавцов (settings/kpi): выдуманные продавцы и почты; строки зарплаты pay_demo_s* — в features/pay/demo.ts.
  // C1 — по сменам «2 через 2» с начала текущего месяца (прошлый месяц C1 — дни «уточнить»), Премиум и Яшнабад — общий, Сергели — выкл.
  const m0 = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))), mid = iso(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 15)));
  const pEnd = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)));
  out.push({ col: "settings", id: "kpi", data: {
    scale: [{ to: 100000, a: 5000 }, { to: 200000, a: 10000 }, { to: 350000, a: 20000 }, { to: 600000, a: 35000 }, { to: 1000000, a: 60000 }, { to: 2000000, a: 100000 }, { to: null, a: 150000 }],
    planBonus: 1000000,
    points: { "C1": "shift", "Премиум": "shared", "Яшнабад": "shared", "Сергели": "off" },
    shifts: { "C1": { anchor: m0, order: ["s3", "s4"], days: 2, override: { [m0.slice(0, 8) + "05"]: "s4" } } },
    sellers: [
      { sid: "s1", email: "seller1@example.com", pay: "pay_demo_s1", point: "Премиум", from: iso(start), to: null, extra: [] },
      { sid: "s2", email: "seller2@example.com", pay: "pay_demo_s2", point: "Премиум", from: mid, to: null, extra: [] },
      { sid: "s3", email: "seller3@example.com", pay: "pay_demo_s3", point: "C1", from: m0, to: null, extra: [{ point: "Яшнабад", from: iso(start), to: pEnd }] },
      { sid: "s4", email: "seller4@example.com", pay: "pay_demo_s4", point: "C1", from: iso(start), to: null, extra: [] },
    ],
    updatedAt: now - 864e5,
  } });
  out.push({ col: "photos", id: "sales_ph1", data: { name: "лист_премиум.jpg", kind: "image", point: "Премиум", date: iso(start), status: "done", salesCount: 14, uploadedAt: now - 864e5 * 5 } });
  out.push({ col: "photos", id: "sales_ph2", data: { name: "тетрадь.pdf", kind: "pdf", point: "", date: iso(today), status: "new", uploadedAt: now - 864e5 } });
  return out;
}
