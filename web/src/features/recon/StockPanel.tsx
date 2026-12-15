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
import { useIsPhone, useMedia } from "@/lib/useMedia";
import type { Data } from "@/lib/types";
import { makeCtx, type BItem } from "../analytics/cost";
import { FIELD } from "../report/ui";
import { allRecon, candName, keyOf, ovOf, ovPick, salePrice, type MatchCand, type OvPick, type PtIssue, type PtRecon } from "../stock-margin/pointRecon";
import { StockNew } from "./StockNew";
import { ord } from "./parts";
import { dS, fmt, pl } from "./logic";

const DOT = { ok: "bg-plus", warn: "bg-warn", err: "bg-minus", none: "bg-muted-foreground/60" };
const nm = candName;
type Row = PtIssue & { i: number };
/** Δ цены в процентах со знаком: +7 % — позиция дороже продажи */
const dPct = (d: number) => { const v = Math.round(d * 1000) / 10; return (v > 0 ? "+" : v < 0 ? "−" : "") + String(Math.abs(v)).replace(".", ",") + "\u00a0%"; };

export function StockPanel({ d, i = 0 }: { d: Data; i?: number }) {
  const phone = useIsPhone(), cards = useMedia("(max-width: 1439px)"), { isAdmin } = useAccess(), mu = useMutations();
  const c = useMemo(() => makeCtx(d), [d]);
  const ov = useMemo(() => ovOf(c), [c]);
  const rcs = useMemo(() => allRecon(c, ov), [c, ov]);
  const [sel, setSel] = useState(""), [busy, setBusy] = useState(false);
  const r: PtRecon | undefined = rcs.find((x) => x.pt === sel) || rcs[0];
  /** шт ручных позиций, участвующих в сверке (входят в r.loaded) */
  const mq = r ? r.manuals.filter((m) => !m.old).reduce((a, m) => a + Math.max(0, Math.round(+m.x.qNow || 0)), 0) : 0;
  /** все ключи строки — одной записью (две записи подряд теряли бы первую) */
  const save = async (x: PtIssue, v: OvPick | null) => {
    setBusy(true);
    try { await mu.putDoc("settings", "stockMatch", { ...ov, [keyOf(x)]: v }); toast.success("Сохранено"); } catch { toast.error("Не удалось сохранить"); } finally { setBusy(false); }
  };
  const pick = (x: Row) => {
    const pool = [...x.alt.filter((it) => it.k != null), ...(r ? r.lines.map((l) => l.it) : []).filter((it) => it !== x.it && !x.alt.includes(it) && it.k != null && (!x.s?.cat || it.c === x.it?.c || !x.it))];
    const byK = new Map<string, BItem>(pool.map((it) => [String(it.k), it]));
    return (
      <select aria-label="Другая позиция" disabled={busy} value="" className={cn(FIELD, "h-8 max-w-[15rem] text-[13px] max-sm:h-9 max-sm:w-full max-sm:max-w-none")} onChange={(e) => { const it = byK.get(e.target.value); if (it) save(x, ovPick(it)); }}>
        <option value="">Другая позиция…</option>
        {pool.map((it) => <option key={String(it.k)} value={String(it.k)}>{nm(it) + (it.p ? " · " + fmt(it.p) : "")}</option>)}
      </select>);
  };
  /** кандидаты строки: название · код · цена · Δ · остаток, у каждого «Это он» (владелец и админ) */
  const Cands = ({ x, col }: { x: Row; col?: boolean }) => {
    if (!x.cands.length) return null;
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        {x.kind === "none" && <span className="text-[13px] text-muted-foreground">похожие, но цена далеко:</span>}
        {x.cands.map((m: MatchCand, j) => (
          <div key={m.k + "|" + j} className={cn("flex min-w-0 gap-x-2 gap-y-1.5", col ? "flex-col items-stretch" : "flex-wrap items-center")}>
            <span className="min-w-0 text-[13px] leading-snug">
              {m.name}{m.code ? <span className="text-muted-foreground"> · {m.code}</span> : null}
              {" · "}<b className="num font-semibold">{fmt(m.p)}</b>
              {" · "}<span className={cn("num", Math.abs(m.d) <= 0.10 ? "text-warn" : "text-minus")}>{"Δ\u00a0" + dPct(m.d)}</span>
              <span className="num text-muted-foreground">{" · остаток " + fmt(m.q)}</span>
              {m.otherCat && <Chip tone="muted" className="ml-1.5 h-5 px-2 text-[13px]">другая категория</Chip>}
              {m.codeHit && <Chip tone="plus" className="ml-1.5 h-5 px-2 text-[13px]">код</Chip>}
              {x.took && x.it === m.it && <Chip tone="muted" className="ml-1.5 h-5 px-2 text-[13px]">списано</Chip>}
            </span>
            {isAdmin && m.k && <Button size="sm" variant="secondary" disabled={busy} className={cn("shrink-0", col ? "h-9 w-full" : "h-7")} onClick={() => save(x, ovPick(m.it))}>Это он</Button>}
          </div>))}
      </div>);
  };
  const where = (x: Row) => x.else ? <span className="text-[13px] text-muted-foreground">{"нет у точки, есть: " + x.else.map((e) => `${e.pt} ${fmt(e.q)} шт`).join(", ")}</span> : null;
  const cols: RowColumn<Row>[] = [
    { key: "d", title: "День", main: true, cell: (x) => (x.s ? dS(x.s.date) : "—") },
    { key: "pr", title: "Товар", sub: true, cell: (x) => x.s ? <>{x.s.product}<small className="block text-[12px] text-muted-foreground">{fmt(salePrice(x.s))}{x.s.cat ? " · " + x.s.cat : ""}{x.s.sku ? " · код " + x.s.sku : ""}</small></> : x.it ? nm(x.it) : "—" },
    { key: "q", title: "Шт", align: "right", cell: (x) => (x.s ? fmt(+(x.s.qty || 0)) : "—") },
    ...(cards ? [] : [{ key: "it", title: "Кандидаты", cell: (x: Row) => <div className="min-w-0 whitespace-normal">{x.cands.length ? <div className="flex flex-col gap-1.5"><Cands x={x} />{where(x)}</div> : x.it ? nm(x.it) : where(x) || "—"}</div> } as RowColumn<Row>]),
    // в карточках (уже 1440 px) статус — в шапке карточки, чтобы был виден без раскрытия
    { key: "st", title: "Статус", sub: cards, width: cards ? undefined : "11rem", cell: (x) => <Chip tone={x.kind === "approx" ? "warn" : "minus"} className={cn("h-auto max-w-full whitespace-normal py-1 text-[13px] leading-tight", !cards && "min-w-[11rem]")}>{x.why}</Chip> },
    ...(isAdmin ? [{ key: "ac", title: "Действие", width: cards ? undefined : "16rem", cell: (x: Row) => x.kind === "neg" ? "—" : (
      <div className={cn("flex flex-wrap items-center gap-1.5 max-sm:w-full", !cards && "min-w-[16rem]")}>
        <Button size="sm" variant="secondary" disabled={busy} className="max-sm:h-9 max-sm:flex-1" onClick={() => save(x, null)}>Нет на складе</Button>
        {pick(x)}
      </div>) } as RowColumn<Row>] : []),
  ];
  // на телефоне и планшете (карточки) кандидаты — в раскрытой части карточки столбиком, кнопка во всю ширину
  const expand = cards ? (x: Row) => x.cands.length || x.else || x.it ? <div className="flex flex-col gap-2">{x.cands.length ? <Cands x={x} col /> : x.it ? <span className="text-[13px]">{nm(x.it)}</span> : null}{where(x)}</div> : null : undefined;
  const stChip = (x: PtRecon) => x.status === "ok" ? <Chip tone="plus">{`Всё сходится: ${x.green} ${pl(x.green, "продажа списана", "продажи списаны", "продаж списаны")}`}</Chip>
    : x.status === "warn" ? <Chip tone="warn">{"Сомнительных подборов: " + x.yellow}</Chip>
    : x.status === "err" ? <Chip tone="minus">{`Несостыковок: ${x.red}, сомнительных: ${x.yellow}`}</Chip>
    : <Chip tone="muted">{"Продаж с " + dS(x.from) + " не было"}</Chip>;
  return (
    <Card i={i} title="Склад → Касса" note="продажи Кассы против склада точки">
      <p className="text-[13px] text-muted-foreground">Каждая продажа точки списывается с позиции склада этой же точки: сначала по коду с бирки, затем по самой близкой цене и названию. Зелёный — сошлось, жёлтый — ближайшая цена в пределах 10 % или несколько равноценных позиций: подтвердите или укажите другую; красный — ближе 10 % по цене ничего нет, продажа не списана. Подтверждение запоминается для того же кода и цены, а у продаж без кода — для того же названия и цены.</p>
      {!r ? <p className="text-[13px] text-muted-foreground">Склад точек ещё не загружен.</p> : <>
        <div data-scroll-ok="" className="min-w-0 max-w-full overflow-x-auto"><Segments aria-label="Точка" items={rcs.map((x) => ({ key: x.pt, label: <span className="flex items-center"><i className={cn("mr-2 inline-block size-2 rounded-full", DOT[x.status])} />{x.pt}</span> }))} value={r.pt} onChange={setSel} /></div>
        <p className="text-[13px] text-muted-foreground">{fmt(r.pos)} {pl(r.pos, "позиция", "позиции", "позиций")}, {r.src === "billz" ? `по снимку Billz от ${dS(r.from)}; продажи Кассы после снимка` : `было ${fmt(r.loaded - mq)} шт по файлу от ${dS(r.from)}${mq || r.man ? ` + заведено вручную ${fmt(mq)}` : ""}`} · {r.src === "billz" ? `было ${fmt(r.loaded - mq)} шт без линз${mq || r.man ? ` + заведено вручную ${fmt(mq)}` : ""}, ` : ""}продано с {dS(r.from)}: {fmt(r.sold)} шт · должно остаться <b className="text-foreground">{fmt(r.left)}</b>{r.byCode ? ` · по коду списано: ${fmt(r.byCode)}` : ""}</p>
        <div>{stChip(r)}</div>
        <RowCards dense cardsBelow="xl" columns={ord(cols, "st", phone)} rows={r.issues.map((x, j) => ({ ...x, i: j }))} rowKey={(x) => x.key + "|" + x.i} expand={expand ? (x) => expand(x) : undefined} empty={r.nSales ? "Все продажи нашли свои позиции ✓" : "Продаж не было"} />
        <StockNew r={r} d={d} cats={c.cats} />
      </>}
    </Card>
  );
}
