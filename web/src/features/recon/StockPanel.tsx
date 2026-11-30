// «Склад → Касса»: продажи точки списываются с позиций склада этой же точки; сомнительные подборы подтверждает владелец или админ.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/Card";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { Chip } from "@/components/Tile";
import { cn } from "@/lib/utils";
import { useAccess } from "@/lib/access";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import type { Data } from "@/lib/types";
import { makeCtx, unitPrice, type BItem } from "../analytics/cost";
import { FIELD } from "../report/ui";
import { allRecon, ovOf, type PtIssue, type PtRecon } from "../stock-margin/pointRecon";
import { ord } from "./parts";
import { dS, fmt, pl } from "./logic";

const DOT = { ok: "bg-plus", warn: "bg-warn", err: "bg-minus", none: "bg-muted-foreground/60" };
const nm = (it: BItem) => [it.g || it.c, it.m || it.n || it.s].filter(Boolean).join(" · ") || "—";
type Row = PtIssue & { i: number };

export function StockPanel({ d, i = 0 }: { d: Data; i?: number }) {
  const phone = useIsPhone(), { isAdmin } = useAccess(), mu = useMutations();
  const c = useMemo(() => makeCtx(d), [d]);
  const ov = useMemo(() => ovOf(c), [c]);
  const rcs = useMemo(() => allRecon(c, ov), [c, ov]);
  const [sel, setSel] = useState(""), [busy, setBusy] = useState(false);
  const r: PtRecon | undefined = rcs.find((x) => x.pt === sel) || rcs[0];
  const save = async (key: string, v: string | null) => {
    setBusy(true);
    try { await mu.putDoc("settings", "stockMatch", { ...ov, [key]: v }); toast.success("Сохранено"); } catch { toast.error("Не удалось сохранить"); } finally { setBusy(false); }
  };
  const pick = (x: Row) => {
    const pool = [...x.alt.filter((it) => it.k != null), ...(r ? r.lines.map((l) => l.it) : []).filter((it) => it !== x.it && !x.alt.includes(it) && it.k != null && (!x.s?.cat || it.c === x.it?.c || !x.it))];
    return (
      <select aria-label="Другая позиция" disabled={busy} value="" className={cn(FIELD, "h-8 max-w-[15rem] text-[12.5px] max-sm:h-9")} onChange={(e) => { if (e.target.value) save(x.key, e.target.value); }}>
        <option value="">Другая позиция…</option>
        {pool.map((it) => <option key={String(it.k)} value={String(it.k)}>{nm(it) + (it.p ? " · " + fmt(it.p) : "")}</option>)}
      </select>);
  };
  const cols: RowColumn<Row>[] = [
    { key: "d", title: "День", main: true, cell: (x) => (x.s ? dS(x.s.date) : "—") },
    { key: "pr", title: "Товар", sub: true, cell: (x) => x.s ? <>{x.s.product}<small className="block text-[12px] text-muted-foreground">{fmt(unitPrice(x.s))}{x.s.cat ? " · " + x.s.cat : ""}</small></> : x.it ? nm(x.it) : "—" },
    { key: "q", title: "Шт", align: "right", cell: (x) => (x.s ? fmt(+(x.s.qty || 0)) : "—") },
    { key: "it", title: "Подобрано", cell: (x) => x.it ? nm(x.it) : x.else ? "нет у точки, есть: " + x.else.map((e) => `${e.pt} ${fmt(e.q)} шт`).join(", ") : "—" },
    { key: "st", title: "Статус", cell: (x) => <Chip tone={x.kind === "approx" ? "warn" : "minus"} className="h-auto max-w-full whitespace-normal py-1 leading-tight">{x.why}</Chip> },
    ...(isAdmin ? [{ key: "ac", title: "Действие", cell: (x: Row) => x.kind === "neg" ? "—" : (
      <div className="flex flex-wrap items-center gap-1.5">
        {x.kind === "approx" && x.it && <Button size="sm" variant="secondary" disabled={busy} onClick={() => save(x.key, String(x.it!.k))}>Верно</Button>}
        {x.kind === "none" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => save(x.key, null)}>Нет на складе</Button>}
        {pick(x)}
      </div>) } as RowColumn<Row>] : []),
  ];
  const stChip = (x: PtRecon) => x.status === "ok" ? <Chip tone="plus">{`Всё сходится: ${x.green} ${pl(x.green, "продажа списана", "продажи списаны", "продаж списаны")}`}</Chip>
    : x.status === "warn" ? <Chip tone="warn">{"Сомнительных подборов: " + x.yellow}</Chip>
    : x.status === "err" ? <Chip tone="minus">{`Несостыковок: ${x.red}, сомнительных: ${x.yellow}`}</Chip>
    : <Chip tone="muted">{"Продаж с " + dS(x.from) + " не было"}</Chip>;
  return (
    <Card i={i} title="Склад → Касса" note="продажи Кассы против склада точки">
      <p className="text-[12.5px] text-muted-foreground">Каждая продажа точки списывается с позиции склада этой же точки: сначала по артикулу, затем по названию и цене. Зелёный — сошлось, жёлтый — подобрано примерно, подтвердите или укажите другую позицию, красный — несостыковка. Подтверждение запоминается для всех одинаковых продаж этой точки: то же название и цена.</p>
      {!r ? <p className="text-[13px] text-muted-foreground">Склад точек ещё не загружен.</p> : <>
        <div className="min-w-0 max-w-full overflow-x-auto"><Segments aria-label="Точка" items={rcs.map((x) => ({ key: x.pt, label: <span className="flex items-center"><i className={cn("mr-2 inline-block size-2 rounded-full", DOT[x.status])} />{x.pt}</span> }))} value={r.pt} onChange={setSel} /></div>
        <p className="text-[13px] text-muted-foreground">{fmt(r.pos)} {pl(r.pos, "позиция", "позиции", "позиций")}, {r.src === "billz" ? `по снимку Billz от ${dS(r.from)}; продажи Кассы после снимка` : `было ${fmt(r.loaded)} шт по файлу от ${dS(r.from)}`} · {r.src === "billz" ? `было ${fmt(r.loaded)} шт без линз, ` : ""}продано с {dS(r.from)}: {fmt(r.sold)} шт · должно остаться <b className="text-foreground">{fmt(r.left)}</b></p>
        <div>{stChip(r)}</div>
        <RowCards dense columns={ord(cols, "st", phone)} rows={r.issues.map((x, j) => ({ ...x, i: j }))} rowKey={(x) => x.key + "|" + x.i} empty={r.nSales ? "Все продажи нашли свои позиции ✓" : "Продаж не было"} />
      </>}
    </Card>
  );
}
