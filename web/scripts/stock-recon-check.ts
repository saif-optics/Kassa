// Проверка сверки «Склад → Касса» на выгрузке базы: подбор продаж к позициям склада точки и остатки.
// Запуск из web/: npx tsx scripts/stock-recon-check.ts <папка с docs.json>   (docs.json — массив {col,id,data})
// Печатает по каждой точке итог и все проблемные строки; код выхода 1, если нарушены инварианты.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toData } from "../src/lib/source";
import { makeCtx, unitPrice, type S } from "../src/features/analytics/cost";
import { allRecon, matchKey, type Overrides } from "../src/features/stock-margin/pointRecon";

const dir = process.argv[2];
if (!dir) { console.error("укажите папку с docs.json"); process.exit(1); }
const d = toData(JSON.parse(readFileSync(join(dir, "docs.json"), "utf8")));
const c = makeCtx(d);
const ov = ((d.rows.settings || {})["stockMatch"] as Overrides) || {};
const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU");
let bad = 0;
const fail = (m: string) => { bad++; console.log("  !! " + m); };

for (const r of allRecon(c, ov)) {
  console.log(`\n=== ${r.pt} (${r.src}) с ${r.from}: позиций ${r.pos}, было ${fmt(r.loaded)}, продано ${fmt(r.sold)}, осталось ${fmt(r.left)} · продаж ${r.nSales}: зелёных ${r.green}, жёлтых ${r.yellow}, красных ${r.red} · статус ${r.status}`);
  // инварианты
  const soldLines = r.lines.reduce((a, l) => a + l.sold, 0);
  if (Math.abs(soldLines - r.sold) > 1e-6) fail(`сумма списаний по позициям ${soldLines} ≠ продано ${r.sold}`);
  if (r.lines.some((l) => l.it.pt !== r.pt)) fail("списание с позиции другой точки");
  if (r.lines.some((l) => l.loaded !== +(l.it.q || 0))) fail("loaded ≠ q позиции");
  if (r.status === "ok" && r.issues.length) fail("статус ok при наличии проблем");
  if (r.status === "err" && !r.issues.some((i) => i.kind === "none" || i.kind === "neg")) fail("статус err без красных строк");
  for (const i of r.issues) {
    const s = i.s as S | undefined;
    const sale = s ? `${s.date} «${s.product}» ${fmt(+(s.price || 0))} ×${s.qty}` : "—";
    const it = i.it ? `${i.it.g || ""} · ${i.it.m || ""} [${fmt(+(i.it.p || 0))} ×${i.it.q}]` : "—";
    console.log(`  [${i.kind}] ${sale} → ${it} · ${i.why}${i.alt?.length ? ` · варианты: ${i.alt.map((a) => a.m).join(", ")}` : ""}${i.else?.length ? ` · есть: ${i.else.map((e) => e.pt + " " + e.q).join(", ")}` : ""}`);
    if (s && i.kind !== "neg" && !i.key) fail("у проблемы нет ключа");
    if (s && i.kind !== "neg" && i.key !== matchKey(r.pt, s.product || "", unitPrice(s))) fail("ключ проблемы не совпадает с matchKey");
  }
  const neg = r.lines.filter((l) => l.left < 0);
  if (neg.length && !r.issues.some((i) => i.kind === "neg")) fail("остаток в минусе без проблемы neg");
  console.log(`  списано позиций: ${r.lines.filter((l) => l.sold).length}; топ: ${r.lines.filter((l) => l.sold).sort((a, b) => b.sold - a.sold).slice(0, 8).map((l) => `${l.it.m} ${fmt(+(l.it.p || 0))}: ${l.loaded}−${l.sold}=${l.left}`).join(" | ")}`);
}
console.log(bad ? `\nНАРУШЕНИЙ: ${bad}` : "\nинварианты: ok");
process.exit(bad ? 1 : 0);
