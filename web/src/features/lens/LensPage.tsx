// Раздел «Линзы»: пазл — полоса итогов, уголок «Виды линз» с рукавом «По точкам», график по дням, бренды, плитки и маржа; цены пары — в листе.
import { uiZ } from "@/lib/useMedia";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { land } from "@/lib/motion";
import type { Data } from "@/lib/types";
import { pointColor } from "../analytics/base";
import { makeCtx } from "../analytics/cost";
import { lensKinds, lensCostView, lensView, type LG } from "./logic";
import { lensSheets, fname } from "../analytics/exports";
import { saveXlsx } from "../analytics/xl";
import { useFlt } from "../analytics/filter";
import { layout } from "../analytics/layout";
import { Piece, Puzzle, RowHCtx, type Join } from "../analytics/Puzzle";
import { Empty } from "../analytics/parts";
import { dShort } from "../analytics/util";
import { LensHead } from "./LensFilter";
import { LensStrip } from "./Strip";
import { Brands, Disc, Kinds, Margin, MarginPct, Points, Profit, Prog } from "./Blocks";
import { DaysChart, type DayP } from "./Days";
import { PricesSheet } from "./Prices";

export function LensPage({ d }: { d: Data }) {
  const c = useMemo(() => makeCtx(d), [d]);
  const [F, setF] = useFlt();
  const v = useMemo(() => lensView(c, F), [c, F]);
  const kinds = useMemo(() => lensKinds(c, F), [c, F]);
  const cost = useMemo(() => lensCostView(c, v.rows), [c, v.rows]);
  const [prices, setPrices] = useState(false);
  const xlsx = async () => {
    const sh = lensSheets(c, F); if (!sh) { toast.error("Нет продаж линз за период."); return; }
    try { await saveXlsx(sh, fname(c, F, "linzy", "xlsx")); toast.success("Файл скачан"); } catch (e) { toast.error("Не удалось выгрузить: " + String(e)); }
  };
  // высота ряда пазла от высоты окна: четыре ряда помещаются на экран (160–184 px)
  const bodyRef = useRef<HTMLDivElement>(null), rootRef = useRef<HTMLDivElement>(null), [rh, setRh] = useState<number | null>(null);
  useEffect(() => {
    const calc = () => { const el = bodyRef.current; if (el) setRh(Math.round(Math.max(168, Math.min(184, ((window.innerHeight - (el.getBoundingClientRect().top + window.scrollY)) / uiZ() - 40 - 3 * 14) / 4)))); };
    calc();
    window.addEventListener("resize", calc);
    const ro = new ResizeObserver(calc); if (rootRef.current) ro.observe(rootRef.current);
    return () => { window.removeEventListener("resize", calc); ro.disconnect(); };
  }, [v.empty]);

  const la = v.la, U = la.units;
  const pts: LG[] = v.ptEntries.map(([p, o]) => ({ k: p, u: o.u, r: o.r, n: 0 }));
  const bm: Record<string, LG> = {};
  v.rows.forEach((x) => { if (!x.brand) return; const o = bm[x.brand] || (bm[x.brand] = { k: x.brand, u: 0, r: 0, n: 0 }); o.u += +(x.s.qty || 0); o.r += +x.s.sum || 0; });
  const brands = Object.values(bm).sort((p, q) => q.u - p.u || q.r - p.r); // бренды — как byBrand в logic.ts
  const prog = v.byType.find((o) => o.k === "Прогрессивные");
  // по дням: штуки, средняя цена, воскресенье — выходной
  const days: DayP[] = useMemo(() => {
    const sum: Record<string, number> = {};
    v.rows.forEach((x) => { sum[x.s.date] = (sum[x.s.date] || 0) + (+x.s.sum || 0); });
    return v.byDay.days.map((dd, i) => ({ d: dd, u: v.byDay.vals[i], avg: v.byDay.vals[i] ? sum[dd] / v.byDay.vals[i] : null, off: new Date(dd + "T00:00:00").getDay() === 0 }));
  }, [v]);

  const L = layout([
    { id: "kinds", r: [0, 0, 7, 2], on: v.byKind.length > 0 }, { id: "points", r: [0, 2, 4, 1], on: pts.length > 0 }, { id: "brands", r: [4, 2, 3, 1], on: brands.length > 0 },
    { id: "days", r: [7, 0, 5, 2], on: days.length > 0 }, { id: "prog", r: [7, 2, 2, 1], on: true }, { id: "disc", r: [9, 2, 3, 1], on: true },
    { id: "margin", r: [0, 3, 7, 1], on: !!cost }, { id: "profit", r: [7, 3, 2, 1], on: !!cost }, { id: "mpct", r: [9, 3, 3, 1], on: !!cost },
  ]);
  const J = (a: string, b: string, j: Join) => (L.keep(a, b) ? j : undefined);
  const pos = (id: string, join?: Join) => ({ d: L.rect(id), join });
  const sub = `${dShort(v.r.from)}–${dShort(v.r.to)} · проданные линзы и их виды`;
  const actions = <Button variant="secondary" size="lg" onClick={xlsx} aria-label="Выгрузить Excel"><FileSpreadsheet />Excel</Button>;

  return (
    <div ref={rootRef} className="flex flex-col gap-3.5">
      <LensHead c={c} F={F} set={setF} kinds={kinds} all={v.all} sub={sub} actions={actions} />

      {v.empty ? <Empty>За выбранный период продаж очковых линз нет. Сюда попадают только продажи категории «Очковые линзы». Контактные линзы, растворы и капли сюда не входят.</Empty> : (
        <>
          <motion.div {...land(0)}>
            <LensStrip s={{ units: U, n: la.n, checks: la.checks, rev: la.rev, share: v.a.rev ? la.rev / v.a.rev : 0, unitPrice: la.unitPrice, spark: v.cards[2].spark?.vals, both: v.both, fr: v.fr }} />
          </motion.div>
          <RowHCtx.Provider value={rh}>
            <motion.div {...land(1)} ref={bodyRef}>
              <Puzzle auto={!L.ok} pf jd jp={false}>
                {L.on("kinds") && <Kinds items={v.byKind} names={v.byKind.map((o) => o.k)} pos={pos("kinds", J("kinds", "points", "a-top"))} />}
                {L.on("points") && <Points items={pts} color={(p) => pointColor(c.points, p)} pos={pos("points", J("kinds", "points", "a-sleeve"))} />}
                {L.on("days") && (
                  <Piece {...pos("days")} m={[6, 340]} f={[2, 340]} title="Линзы по дням" hint="Линзы по дням" note="штук в день · линия — средняя цена" nh>
                    <DaysChart data={days} />
                  </Piece>
                )}
                {L.on("brands") && <Brands items={brands} rest={brands.reduce((s, o) => s + o.u, 0) < U} pos={pos("brands")} />}
                {L.on("prog") && <Prog prog={prog} total={U} pos={pos("prog")} />}
                {L.on("disc") && <Disc sum={la.disc} n={la.discN} pos={pos("disc")} />}
                {cost && L.on("margin") && <Margin list={cost.list} pos={pos("margin")} />}
                {cost && L.on("profit") && <Profit gp={cost.gp} revC={cost.revC} cogs={cost.cogs} pos={pos("profit")} />}
                {cost && L.on("mpct") && <MarginPct margin={cost.margin} p={cost.revC ? cost.gp / cost.revC : 0} cover={cost.cover} pos={pos("mpct")} onPrices={() => setPrices(true)} />}
              </Puzzle>
            </motion.div>
          </RowHCtx.Provider>
          {cost && <PricesSheet c={c} cost={cost} open={prices} onOpenChange={setPrices} />}
        </>
      )}
    </div>
  );
}
