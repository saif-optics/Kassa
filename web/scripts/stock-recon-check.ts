// Проверка сверки «Склад → Касса» на выгрузке базы: подбор продаж к позициям склада точки и остатки.
// Запуск из web/: npx tsx scripts/stock-recon-check.ts <папка с docs.json> [--legacy | --both] [--quiet]
//   docs.json — массив {col,id,data} (вся таблица docs; выгрузку делает главная сессия, в репозитории экспортёра нет);
//   --legacy — считать старым подбором (scripts/legacy/pointRecon.v1.ts, до 08.12.2026);
//   --both — посчитать обоими и показать, как сменились цвета строк (порог приёмки — решение критика п. 15);
//   --quiet — без построчного списка проблем.
// Печатает по каждой точке итог и проблемные строки, в конце — сводку по точкам; код выхода 1, если нарушены инварианты.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toData } from "../src/lib/source";
import { makeCtx, unitPrice, type S } from "../src/features/analytics/cost";
import { allRecon, codeKeyOf, matchKey, salePrice, type Overrides, type PtRecon } from "../src/features/stock-margin/pointRecon";
import { allReconLegacy } from "./legacy/pointRecon.v1";

const dir = process.argv.slice(2).find((a) => !a.startsWith("--"));
const legacy = process.argv.includes("--legacy"), both = process.argv.includes("--both"), quiet = process.argv.includes("--quiet");
if (!dir) { console.error("укажите папку с docs.json"); process.exit(1); }
const d = toData(JSON.parse(readFileSync(join(dir, "docs.json"), "utf8")));
const c = makeCtx(d);
const ov = ((d.rows.settings || {})["stockMatch"] as Overrides) || {};
const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU");
// цена ключа: новый подбор (с 16.12.2026) — salePrice (у долга — полная цена), старый — unitPrice
const priceOf = (s: S, old = legacy && !both) => (old ? unitPrice(s) : salePrice(s));
const run = (old: boolean): PtRecon[] => (old ? (allReconLegacy(c, ov as never) as unknown as PtRecon[]) : allRecon(c, ov));
let bad = 0;
const fail = (m: string) => { bad++; console.log("  !! " + m); };

const rs = run(legacy && !both);
console.log(`подбор: ${legacy && !both ? "СТАРЫЙ (legacy v1)" : "новый (v2)"}`);
for (const r of rs) {
  console.log(`\n=== ${r.pt} (${r.src}) с ${r.from}: позиций ${r.pos}, было ${fmt(r.loaded)}, продано ${fmt(r.sold)}, осталось ${fmt(r.left)} · продаж ${r.nSales}: зелёных ${r.green}${r.byCode ? ` (по коду ${r.byCode})` : ""}, жёлтых ${r.yellow}, красных ${r.red} · статус ${r.status}`);
  // инварианты
  const soldLines = r.lines.reduce((a, l) => a + l.sold, 0);
  if (Math.abs(soldLines - r.sold) > 1e-6) fail(`сумма списаний по позициям ${soldLines} ≠ продано ${r.sold}`);
  if (r.lines.some((l) => l.it.pt !== r.pt)) fail("списание с позиции другой точки");
  if (r.lines.some((l) => l.loaded !== +(l.it.q || 0))) fail("loaded ≠ q позиции");
  if (r.status === "ok" && r.issues.length) fail("статус ok при наличии проблем");
  if (r.status === "err" && !r.issues.some((i) => i.kind === "none" || i.kind === "neg")) fail("статус err без красных строк");
  for (const i of r.issues) {
    const s = i.s as S | undefined;
    const sale = s ? `${s.date} «${s.product}»${s.sku ? ` [код ${s.sku}]` : ""} ${fmt(+(s.price || 0))} ×${s.qty}` : "—";
    const it = i.it ? `${i.it.g || ""} · ${i.it.m || ""} [${fmt(+(i.it.p || 0))} ×${i.it.q}]` : "—";
    if (!quiet) console.log(`  [${i.kind}] ${sale} → ${it} · ${i.why}${i.alt?.length ? ` · варианты: ${i.alt.map((a) => a.m).join(", ")}` : ""}${i.else?.length ? ` · есть: ${i.else.map((e) => e.pt + " " + e.q).join(", ")}` : ""}`);
    if (s && i.kind !== "neg" && !i.key) fail("у проблемы нет ключа");
    if (s && i.kind !== "neg" && i.key !== matchKey(r.pt, s.product || "", priceOf(s))) fail("ключ проблемы не совпадает с matchKey");
    if (s && i.kind !== "neg" && !legacy && i.codeKey !== codeKeyOf(r.pt, s.sku, priceOf(s))) fail("кодовый ключ проблемы не совпадает с codeKeyOf");
    if (!legacy && (i.cands?.length || 0) > 3) fail("кандидатов больше трёх");
    if (!legacy && i.cands?.some((x) => Math.abs(x.d) > 0.25 + 1e-9)) fail("кандидат дальше 25 % по цене");
  }
  const neg = r.lines.filter((l) => l.left < 0);
  if (neg.length && !r.issues.some((i) => i.kind === "neg")) fail("остаток в минусе без проблемы neg");
  console.log(`  списано позиций: ${r.lines.filter((l) => l.sold).length}; топ: ${r.lines.filter((l) => l.sold).sort((a, b) => b.sold - a.sold).slice(0, 8).map((l) => `${l.it.m} ${fmt(+(l.it.p || 0))}: ${l.loaded}−${l.sold}=${l.left}`).join(" | ")}`);
}

// сводка по точкам: одна строка на точку, чтобы два прогона (новый и --legacy) сравнивались построчно
const sum = (x: PtRecon[]) => x.map((r) => `${r.pt.padEnd(8)} зелёных ${String(r.green).padStart(4)} · жёлтых ${String(r.yellow).padStart(4)} · красных ${String(r.red).padStart(4)} · продано ${String(fmt(r.sold)).padStart(6)} шт · продаж ${r.nSales}`);
console.log(`\nСВОДКА (${legacy && !both ? "старый подбор" : "новый подбор"}):\n` + sum(rs).join("\n"));

if (both) {
  // смена цвета по каждой продаже: зелёная = не попала в проблемы (кроме «нет на складе» и возвратов)
  const old = run(true);
  const conf = (s: S, pt: string) => { const k1 = codeKeyOf(pt, s.sku, salePrice(s)), k2 = matchKey(pt, s.product || "", salePrice(s)); return (k1 && k1 in ov ? ov[k1] : ov[k2]); };
  console.log(`\nСВОДКА (старый подбор):\n` + sum(old).join("\n"));
  console.log("\nСМЕНА ЦВЕТА продаж (старый → новый):");
  for (const r of rs) {
    const o = old.find((x) => x.pt === r.pt); if (!o) continue;
    const col = (x: PtRecon) => { const m = new Map<S, string>(); x.issues.forEach((i) => { if (i.s && i.kind !== "neg") m.set(i.s, i.kind === "approx" ? "жёлт" : "красн"); }); return m; };
    const a = col(o), b = col(r), tr: Record<string, number> = {};
    let confRed = 0, n = 0;
    const sales = new Set<S>([...a.keys(), ...b.keys()]);
    // продажи без проблем в обоих прогонах — зелёные в обоих; считаем только сменившие цвет
    for (const s of sales) {
      if ((+(s.qty || 0)) <= 0) continue;
      const x = a.get(s) || "зел", y = b.get(s) || "зел"; if (x === y) continue;
      tr[`${x}→${y}`] = (tr[`${x}→${y}`] || 0) + 1; n++;
      const v = conf(s, r.pt); if (y === "красн" && v !== undefined && v !== null) confRed++;
    }
    const greenOld = o.green, g2y = tr["зел→жёлт"] || 0;
    console.log(`  ${r.pt}: сменили цвет ${n}: ${Object.entries(tr).map(([k, v]) => `${k} ${v}`).join(", ") || "—"} · зелёных → жёлтых ${greenOld ? Math.round((g2y / greenOld) * 1000) / 10 : 0} % (порог 20 %) · красных было ${o.red}, стало ${r.red}${r.red > o.red ? " (РОСТ)" : ""} · подтверждённых стало красными: ${confRed}`);
  }
}
console.log(bad ? `\nНАРУШЕНИЙ: ${bad}` : "\nинварианты: ok");
process.exit(bad ? 1 : 0);
