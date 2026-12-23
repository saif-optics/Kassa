// «Склад» → остатки Billz по местам (Склад / Сергели / C1) и перемещения между точками.
// Остатки — плотный список: сверху все строки с расхождением, ниже «Сходится» (свёрнуто, если расхождений нет);
// сводки по местам, файл склада, Billz и категории — колонкой справа (длинный список) или рядами (короткий).
// Расчёты — из logic.ts (stockData, stockLines, placeRows, sortItems); своих денежных расчётов здесь нет.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { motion } from "motion/react";
import { ArrowLeftRight, ArrowUpFromLine, Check, ChevronDown, ChevronUp, CircleAlert, CircleCheck, FileSpreadsheet, Package, RefreshCw, Search, TrendingUp, Truck, Wallet } from "lucide-react";
import { FilterBar } from "@/components/FilterSheet";
import { Fold } from "@/components/Fold";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { Bento, Item } from "@/components/Grid";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { Button } from "@/components/ui/button";
import { DUR, EASE, land, useReducedMotion, STAGGER } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useIsPhone } from "@/lib/useMedia";
import type { Data } from "@/lib/types";
import { fmtM } from "../plan/logic";
import { pointColor } from "../analytics/base";
import { VAL, VAL_HERO } from "../report/blocks";
import { Field, FIELD, saveBook, usePaging } from "../report/ui";
import { collectState, bzRefresh } from "../recon/logic";
import { Box, Pop } from "./parts";
import { PER, PLACES, dL, dS, dtm, fmt, fq, hasUn, hm, loadTransfers, pl, periodOf, placeRows, sgn, sgq, sortItems, stockData, stockLines, sumBy, type Line, type Transfer } from "./logic";

const ls = { get: (k: string, d: string) => { try { return localStorage.getItem("kassa-web.bzs." + k) ?? d; } catch { return d; } }, set: (k: string, v: string) => { try { localStorage.setItem("kassa-web.bzs." + k, v); } catch { /* нет хранилища */ } } };

export type Exp = (() => Promise<void>) | null;
export type Reg = React.MutableRefObject<Exp>;

/** обновление данных Billz: кнопка в шапке раздела и статус последней выгрузки */
export function useBzRefresh(d: Data) {
  const qc = useQueryClient(), [busy, setBusy] = useState(false), cs = collectState(d);
  const refresh = async () => {
    setBusy(true); const r = await bzRefresh(); setBusy(false);
    if (r.ok) toast.success("Данные Billz обновлены"); else toast.error("Billz: не удалось обновить — " + r.error);
    qc.invalidateQueries({ queryKey: ["bz"] }); qc.invalidateQueries({ queryKey: ["kassa-data"] });
  };
  return { busy, cs, refresh };
}

const note = (t: React.ReactNode, bad?: boolean, act?: React.ReactNode) => <div className={"glass flex flex-col items-start gap-3 rounded-3xl p-6 " + (bad ? "text-minus" : "text-muted-foreground")}><p>{t}</p>{act}</div>;

// ячейка и прокрутка блока на широком экране — ими пользуется «Склад из файла» (StockFile)
export const CELL = "min-h-0 min-w-0 [&>*]:h-full @min-[1024px]/main:overflow-hidden @min-[1024px]/main:rounded-[28px]";
export const SCROLL = "@min-[1024px]/main:min-h-0 @min-[1024px]/main:flex-1 @min-[1024px]/main:overflow-y-auto @min-[1024px]/main:[scrollbar-width:thin]";

/** состояние выгрузки Billz для значка в блоке «Billz» */
export function collectChip(cs: ReturnType<typeof useBzRefresh>["cs"]): { tone: "plus" | "minus" | "muted"; text: string; title: string } {
  if (cs.cls === "ok") return { tone: "plus", text: cs.t.replace("Billz выгружен ", ""), title: cs.t };
  if (cs.cls === "err") return { tone: "minus", text: "ошибка выгрузки", title: cs.t + (cs.last ? ". " + cs.last : "") };
  return { tone: "muted", text: "не запускалась", title: cs.t };
}

type Ctl = ReturnType<typeof useBzRefresh>;
type Head = (extra: React.ReactNode) => React.ReactNode;
const SIDE_MIN = 10; // от стольких видимых строк список длинный: сводки — колонкой справа, иначе — рядами под и рядом со списком
const CATC = ["var(--chart-1)", "var(--chart-2)", "var(--chart-4)", "var(--chart-3)", "var(--chart-5)"];
// раскладка: до 1024 — столбик (сводки встают между плитками и списком через display: contents).
// От 1024 два режима. side (список длинный): слева список 8/12, справа колонка сводок 4/12, прилипает под верхом при прокрутке, блоки не растягиваются.
// rows (список короткий): ряд «Товары 8 + По местам 4», ряд «Файл/Billz 4 + По категориям 8»; блоки ряда тянутся до общего низа.
const WRAP = "flex flex-col gap-3.5 @min-[640px]/main:gap-4 @min-[1024px]/main:grid @min-[1024px]/main:grid-cols-12 @min-[1024px]/main:items-stretch";
const LAY = {
  side: { left: "order-3 min-w-0 @min-[1024px]/main:order-none @min-[1024px]/main:col-span-8",
    right: "contents @min-[1024px]/main:sticky @min-[1024px]/main:top-4 @min-[1024px]/main:flex @min-[1024px]/main:min-w-0 @min-[1024px]/main:col-span-4 @min-[1024px]/main:flex-col @min-[1024px]/main:gap-4 @min-[1024px]/main:self-start",
    a: "order-1 min-w-0 @min-[1024px]/main:order-none", b: "order-2 @min-[1024px]/main:order-none", z: "order-4 min-w-0 @min-[1024px]/main:order-none" },
  rows: { left: "order-3 min-w-0 @min-[1024px]/main:order-1 @min-[1024px]/main:col-span-8", right: "contents",
    a: "order-1 min-w-0 @min-[1024px]/main:order-2 @min-[1024px]/main:col-span-4", b: "order-2 @min-[1024px]/main:order-3 @min-[1024px]/main:col-span-4", z: "order-4 min-w-0 @min-[1024px]/main:order-4 @min-[1024px]/main:col-span-8" },
} as const;
// для «Перемещений» — всегда колонка справа с ровным низом
const LEFT = LAY.side.left;
const RIGHT = "contents @min-[1024px]/main:flex @min-[1024px]/main:min-w-0 @min-[1024px]/main:col-span-4 @min-[1024px]/main:flex-col @min-[1024px]/main:gap-4";
const ORD = { a: "order-1 @min-[1024px]/main:order-none", z: "order-4 @min-[1024px]/main:order-none" } as const;

type MiniRow = { k: string; icon: typeof Package; title: React.ReactNode; sub?: React.ReactNode; warn?: string; action?: React.ReactNode };
/** маленькая плитка: строки «значок — заголовок · подпись — действие»; растянутая по соседу — строки распределены по высоте */
function Mini({ i, rows, className }: { i: number; rows: MiniRow[]; className?: string }) {
  return (
    <motion.section {...land(i)} className={cn("glass flex min-w-0 flex-col justify-evenly rounded-3xl px-4 py-1.5 @min-[640px]/main:rounded-[28px]", className)}>
      {rows.map(({ k, icon: Ic, title, sub, warn, action }) => (
        <div key={k} className="flex min-h-12 min-w-0 items-center gap-3 border-t border-foreground/8 py-1.5 first:border-t-0">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary"><Ic className="size-4" strokeWidth={1.9} /></span>
          <span className="min-w-0 flex-1 text-[13.5px] leading-snug break-words"><b>{title}</b>{sub && <span className="text-muted-foreground"> · {sub}</span>}{warn && <span className="block text-[11.5px] leading-snug font-normal text-minus">{warn}</span>}</span>
          {action && <span className="shrink-0">{action}</span>}
        </div>))}
    </motion.section>
  );
}

/** строка «Billz»: статус последней выгрузки и кнопка обновления */
function billzRow(ctl: Ctl): MiniRow {
  const cc = collectChip(ctl.cs);
  return { k: "bz", icon: RefreshCw, title: "Billz", warn: cc.tone === "minus" ? cc.title : undefined, sub: <span title={cc.title} className={cc.tone === "minus" ? "text-minus" : undefined}>{cc.tone === "plus" ? "выгружен " + cc.text : cc.text}</span>,
    action: <Button variant="secondary" size="icon" className="size-8 rounded-full" aria-label="Обновить из Billz" title="Обновить из Billz" disabled={ctl.busy} onClick={ctl.refresh}><RefreshCw className={cn(ctl.busy && "animate-spin")} /></Button> };
}

/** «Billz · выгружен …» строкой внизу блока (у «Перемещений») */
function BillzLine({ ctl }: { ctl: Ctl }) {
  const r = billzRow(ctl), Ic = r.icon;
  return (
    <div className="mt-auto flex min-h-10 min-w-0 items-center gap-3 border-t border-foreground/8 pt-1.5">
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary"><Ic className="size-4" strokeWidth={1.9} /></span>
      <span className="min-w-0 flex-1 text-[13.5px] leading-tight"><span className="block truncate"><b>{r.title}</b><span className="text-muted-foreground"> · {r.sub}</span></span>{r.warn && <span className="block text-[11.5px] leading-snug text-minus">{r.warn}</span>}</span>
      <span className="shrink-0">{r.action}</span>
    </div>);
}

/** файл склада: дата загрузки и переход к «Складу из файла» */
export type FileInfo = { date?: string; onOpen: () => void };

export function BzStock({ reg, head, ctl, file }: { reg: Reg; head: Head; ctl: Ctl; file: FileInfo }) {
  const phone = useIsPhone(), reduce = useReducedMotion();
  const [sd, setSd] = useState(""), [cmp, setCmp] = useState(""), [pt, setPtS] = useState(() => ls.get("pt", "all")), [cat, setCat] = useState("all"), [qy, setQ] = useState("");
  const [okSet, setOk] = useState<boolean | null>(null); // «Сходится» раскрыто; null — по умолчанию (раскрыто, если есть расхождения)
  const setPt = (v: string) => { setPtS(v); ls.set("pt", v); setOk(null); };
  const q = useQuery({ queryKey: ["bz", "stock", sd, cmp], queryFn: () => stockData(sd, cmp) });
  const D = q.data?.D || null, lines = D ? stockLines(D) : [];
  const s = qy.trim().toLowerCase(), L = lines.filter((l) => (pt === "all" || l.p === pt) && (cat === "all" || l.c === cat) && (!s || (l.n + " " + l.s).toLowerCase().includes(s)));
  const items = sortItems(L, false), bad = items.filter(hasUn), ok = items.filter((l) => !hasUn(l));
  // выгрузка в Excel — все строки под фильтром (и с расхождением, и «сходится»)
  useEffect(() => { reg.current = D ? async () => { await saveBook("Остатки Billz " + D.cur.d, [["Лист1", items.map((l) => ({ "Место": l.p, "Товар": l.n, "Артикул": l.s, "Категория": l.c, "Цена": l.price, "Было": l.was, "Продано": l.sold, "Пришло": l.tin, "Ушло": l.tout, "Сейчас": l.now, "Расхождение": l.un }))]]); } : null; return () => { reg.current = null; }; });
  let k = 0; const nx = () => Math.min(k++, 8);
  const placeSeg = <Segments aria-label="Место" items={[{ key: "all", label: "Все места" }, ...PLACES.map((p) => ({ key: p, label: p }))]} value={pt} onChange={setPt} />;
  const dateSel = D && (
    <Pop aria="Дата остатков и сравнение" label={<span className="num">{dS(D.cur.d)} · {hm(D.cur.at)}</span>}>
      <Field label="Остатки на"><select className={FIELD} value={D.cur.d} onChange={(e) => { setSd(e.target.value); setCmp(""); }}>{D.dates.slice().reverse().map((x) => <option key={x.d} value={x.d}>{dL(x.d)} · {hm(x.at)}</option>)}</select></Field>
      <Field label="Сравнить с"><select className={FIELD} value={D.cmp && q.data?.cmp ? D.cmp.d : ""} onChange={(e) => setCmp(e.target.value)}>
        <option value="">{D.dates.length > 1 ? "предыдущей выгрузкой" : "—"}</option>{D.dates.filter((x) => x.d < D.cur.d).reverse().map((x) => <option key={x.d} value={x.d}>{dL(x.d)}</option>)}</select></Field>
    </Pop>);
  const H = head(<>{placeSeg}{dateSel}</>);
  if (q.isLoading) return <>{H}{note("Загружаю остатки Billz…")}</>;
  const rb = <Button variant="default" className="rounded-full" disabled={ctl.busy} onClick={ctl.refresh}><RefreshCw className={cn(ctl.busy && "animate-spin")} />{ctl.busy ? "Загружаю из Billz…" : "Обновить из Billz"}</Button>;
  if (q.error) return <>{H}{note("Не удалось загрузить остатки: " + String((q.error as Error).message || q.error), true, rb)}</>;
  if (!D) return <>{H}{note("Остатков Billz ещё нет — нажмите «Обновить из Billz».", false, rb)}</>;

  const cats = [...new Set(lines.map((l) => l.c).filter(Boolean))].sort();
  const Q = sumBy(L, (l) => l.now), V = sumBy(L, (l) => l.now * l.price), C = sumBy(L, (l) => l.now * l.cp), dl = sumBy(L, (l) => l.delta);
  const sold = sumBy(L, (l) => l.sold), tin = sumBy(L, (l) => l.tin), tout = sumBy(L, (l) => l.tout);
  const places = placeRows(lines, cat);
  const catRows = cats.map((c) => ({ c, q: sumBy(lines.filter((l) => l.c === c && (pt === "all" || l.p === pt)), (l) => l.now) })).sort((a, b) => b.q - a.q), cmax = Math.max(1, ...catRows.map((x) => x.q));
  const toUn = () => document.getElementById("bz-un")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });

  // «было → продано/пришло/ушло» одной ячейкой; пустые части (нигде в списке нет движения такого вида) не рисуем
  const mv = [D.cmp ? { k: "was", t: "было", v: (l: Line) => (l.was == null ? "—" : fq(l.was)), c: "" } : null,
    items.some((l) => l.sold) ? { k: "sold", t: "прод.", v: (l: Line) => (l.sold ? "−" + fq(l.sold) : "·"), c: "" } : null,
    items.some((l) => l.tin) ? { k: "tin", t: "приш.", v: (l: Line) => (l.tin ? "+" + fq(l.tin) : "·"), c: "text-plus" } : null,
    items.some((l) => l.tout) ? { k: "tout", t: "ушло", v: (l: Line) => (l.tout ? "−" + fq(l.tout) : "·"), c: "text-warn" } : null].filter(Boolean) as { k: string; t: string; v: (l: Line) => string; c: string }[];
  const mvCell = (l: Line | null) => <span className="num inline-flex justify-end gap-2 text-[12.5px] text-muted-foreground">{mv.map((m) => <span key={m.k} className={cn("min-w-9 text-right", l && m.v(l) !== "·" && m.c)}>{l ? m.v(l) : m.t}</span>)}</span>;
  const unCell = (l: Line) => (l.un == null ? <span className="text-muted-foreground">—</span> : hasUn(l) ? <Chip tone="minus">{sgq(l.un)} шт</Chip> : <span className="inline-flex items-center gap-1 text-[12.5px] text-plus"><Check className="size-3.5" />сходится</span>);
  const ptChip = (p: string) => <span className="inline-flex items-center gap-1.5 text-[13px] font-medium"><i className="size-2 rounded-full" style={{ background: pointColor(PLACES, p) }} />{p}</span>;
  const cols: RowColumn<Line>[] = phone ? [
    { key: "n", title: "Товар", main: true, cell: (l) => <>{l.n}<span className="block text-[12px] font-normal text-muted-foreground">{l.s}</span></> },
    { key: "now", title: "Сейчас", align: "right", cell: (l) => <span className="flex flex-col items-end gap-1"><b className="text-[18px] leading-none">{fq(l.now)}</b>{hasUn(l) && <Chip tone="minus">{sgq(l.un || 0)} шт</Chip>}</span> },
    ...(pt === "all" ? [{ key: "p", title: "Место", sub: true, cell: (l: Line) => ptChip(l.p) }] : []),
    ...(mv.length ? [{ key: "mv", title: "Движение", sub: true, cell: (l: Line) => mv.map((m) => m.t + " " + m.v(l)).join(" · ") }] : []),
  ] : [
    { key: "n", title: "Товар", main: true, cell: (l) => <span className="flex min-w-0 items-baseline gap-2 leading-6"><span className="max-w-[26rem] truncate">{l.n}</span><span className="shrink-0 text-[12px] font-normal text-muted-foreground">{l.s}</span></span> },
    ...(pt === "all" ? [{ key: "p", title: "Место", width: "7.5rem", cell: (l: Line) => ptChip(l.p) }] : []),
    { key: "now", title: "Сейчас", align: "right", width: "5.5rem", cell: (l) => <b className="text-[15px]">{fq(l.now)}</b> },
    { key: "un", title: "Расхождение", align: "right", width: "8.5rem", cell: unCell },
    ...(mv.length ? [{ key: "mv", title: mvCell(null), align: "right" as const, width: "13rem", cell: (l: Line) => mvCell(l) }] : []),
  ];
  // раскрытая строка: категория, цена и движение числами
  const open = (l: Line) => (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 py-0.5">
      {([["Место", l.p], ["Категория", l.c || "—"], ["Цена", l.price > 1 ? fmt(l.price) + " сум" : "—"], ["Было", l.was == null ? "—" : fq(l.was)], ["Продано", fq(l.sold)], ["Пришло", fq(l.tin)], ["Ушло", fq(l.tout)], ["Сейчас", fq(l.now)], ["Расхождение", l.un == null ? "—" : sgq(l.un)]] as [string, string][]).map(([t, v]) => (
        <div key={t} className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">{t}</dt><dd className="num font-semibold">{v}</dd></div>))}
    </dl>);
  const table = (rows: Line[], red?: boolean) => <RowCards columns={cols} rows={rows} rowKey={(l) => l.p + "|" + l.s} expand={open} dense empty="Нет позиций под фильтр" rowClass={red ? () => "bg-minus/8 hover:bg-minus/12" : undefined} />;
    const okQ = sumBy(ok, (l) => l.now);
  const okHead = !D.cmp ? `Без сравнения · ${fmt(ok.length)} ${pl(ok.length, "позиция", "позиции", "позиций")}` : bad.length ? `Сходится · ${fmt(ok.length)} ${pl(ok.length, "позиция", "позиции", "позиций")}` : `Все ${fmt(ok.length)} ${pl(ok.length, "позиция", "позиции", "позиций")} сходятся`;
  const unN = bad.length, okOpen = okSet ?? unN > 0;
  const lay = LAY[(unN + (okOpen ? ok.length : 0)) >= SIDE_MIN ? "side" : "rows"];

  return (
    <>
      {H}
      <Bento>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} hero icon={Package}><TileLabel>{pt === "all" ? "Всего на остатке" : "Остаток · " + pt}</TileLabel>
          <TileBody><TileValue count={Q} suffix=" шт" className={VAL_HERO} /><TileSub>{`${L.filter((l) => l.now).length} поз. · ${dS(D.cur.d)} ${hm(D.cur.at)}`}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={Wallet} tone="brand" glow="brand"><TileLabel><span className="@min-[640px]/main:hidden">В рознице</span><span className="@max-[639px]/main:hidden">В розничных ценах</span></TileLabel>
          <TileBody><TileValue count={V} format="mln" className={VAL} /><TileSub>{C ? `закупка ≈ ${fmtM(C)}` : "закупку Billz не отдаёт"}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={TrendingUp} tone="muted"><TileLabel>{D.cmp ? `Изменение с ${dS(D.cmp.d)}` : "Изменение"}</TileLabel>
          <TileBody><TileValue className={VAL}>{D.cmp ? sgn(dl) + " шт" : "—"}</TileValue>
            <TileSub>{D.cmp ? `продано ${fq(sold)} · пришло ${fq(tin)} · ушло ${fq(tout)}` : "история копится с первой выгрузки"}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} to={unN ? toUn : undefined} label="расхождениям" icon={D.cmp && !unN ? CircleCheck : CircleAlert} tone={!D.cmp ? "muted" : unN ? "minus" : "plus"} glow={!D.cmp ? undefined : unN ? "minus" : "plus"}><TileLabel>Без объяснения</TileLabel>
          <TileBody><TileValue className={cn(VAL, unN && "text-minus")}>{D.cmp ? String(unN) : "—"}</TileValue>
            <TileSub>{D.cmp ? (unN ? <span className="text-minus">к расхождениям ↓</span> : "всё сходится") : ""}</TileSub></TileBody></Tile></Item>
      </Bento>

      <div className={WRAP}>
        <div className={lay.left}><Box i={nx()} title={`Товары · ${fmt(items.length)} ${pl(items.length, "позиция", "позиции", "позиций")}`} info="Было − продано + пришло − ушло = должно быть. Если в Billz другое число — это расхождение. Продажи — из чеков Billz, движение — из перемещений Billz. Нажмите строку — подробности.">
          <FilterBar summary={[cat !== "all" ? cat : "", qy].filter(Boolean).join(" · ") || "Без фильтров"} count={(cat !== "all" ? 1 : 0) + (qy ? 1 : 0)}>
            <label className="relative block sm:w-60"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><input className={cn(FIELD, "pl-8")} aria-label="Поиск" placeholder="Товар или артикул" value={qy} onChange={(e) => { setQ(e.target.value); setOk(null); }} /></label>
            <select className={cn(FIELD, "sm:w-48")} aria-label="Категория" value={cat} onChange={(e) => { setCat(e.target.value); setOk(null); }}><option value="all">Все категории</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
          </FilterBar>
          {unN > 0 && <section id="bz-un" aria-label="Расхождения" className="flex scroll-mt-4 flex-col gap-1">
            <h3 className="flex items-center gap-2 pt-1 text-[14px] font-bold text-minus"><CircleAlert className="size-4" />Расхождения · {unN}</h3>
            {table(bad, true)}
          </section>}
          {ok.length > 0 && (!okOpen ? (
            <button type="button" aria-expanded={false} onClick={() => setOk(true)}
              className="glass-inner flex min-h-[52px] w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-4 py-2.5 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40">
              <span className="flex items-center gap-2 text-[14px] font-bold">{D.cmp ? <CircleCheck className="size-4 text-plus" /> : null}{okHead}</span>
              <span className="num text-[13px] text-muted-foreground">{fmt(okQ)} шт</span>
              <span className="ml-auto inline-flex items-center gap-1 text-[13px] font-semibold text-primary">Показать<ChevronDown className="size-4" /></span>
            </button>
          ) : (
            <section aria-label="Сходится" className="flex flex-col gap-1">
              <h3 className="flex items-center gap-2 pt-1 text-[14px] font-bold">{D.cmp ? <CircleCheck className="size-4 text-plus" /> : null}{okHead}
                <button type="button" aria-expanded onClick={() => setOk(false)} className="ml-auto inline-flex h-8 items-center gap-1 rounded-full px-2.5 max-sm:h-11 text-[13px] font-semibold text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40">Свернуть<ChevronUp className="size-4" /></button></h3>
              {table(ok)}
            </section>))}
          {!items.length && <p className="py-6 text-center text-[13.5px] text-muted-foreground">Нет позиций под фильтр</p>}
          {items.length > 0 && <p className="mt-auto flex flex-wrap items-baseline justify-between gap-x-4 border-t border-foreground/8 pt-2 text-[13px] font-semibold"><span>Итого по фильтру</span><span className="num">{fmt(Q)} шт · {fmt(V)} сум</span></p>}
        </Box></div>

        <div className={lay.right}>
          <div className={lay.a}><Box i={nx()} title="По местам" info="Позиций, штук и стоимость остатка в розничных ценах, штук с расхождением по каждому месту. Нажмите место, чтобы отфильтровать." action={<span className="text-[11.5px] text-muted-foreground">поз. · шт · млн · расх.</span>}>
            <div className="flex flex-1 flex-col justify-around">
              {places.map((o) => {
                const on = pt === o.p;
                return (
                  <button key={o.p} type="button" aria-pressed={on} onClick={() => setPt(on ? "all" : o.p)}
                    className={cn("grid min-h-8 max-sm:min-h-11 grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] items-center gap-x-2.5 rounded-xl border-t border-foreground/8 bg-transparent px-1.5 text-left text-[13.5px] outline-none transition-colors first:border-t-0 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40", on && "bg-primary/10")}>
                    <span className="flex min-w-0 items-center gap-1.5"><i className="size-2 shrink-0 rounded-full" style={{ background: pointColor(PLACES, o.p) }} /><b className="truncate">{o.p}</b></span>
                    <span className="num text-right text-[12.5px] text-muted-foreground">{fmt(o.pos)} поз.</span>
                    <b className="num min-w-10 text-right">{fmt(o.q)}</b>
                    <span className="num min-w-14 text-right text-[12.5px] text-muted-foreground">{fmtM(o.v)}</span>
                    {D.cmp ? (o.un ? <Chip tone="minus">{sgq(o.u)} шт</Chip> : <Chip tone="plus"><Check className="size-3.5" /></Chip>) : <span className="min-w-6 text-center text-muted-foreground">—</span>}
                  </button>);
              })}
            </div>
          </Box></div>

          <Mini i={nx()} className={lay.b} rows={[{ k: "file", icon: FileSpreadsheet, title: file.date ? `Файл склада от ${dS(file.date)}` : "Файла склада нет",
            action: <Button variant="secondary" size="sm" className="h-8 rounded-full" onClick={file.onOpen}>Открыть</Button> },
            // движение за период сравнения — те же числа, что в плитке «Изменение»
            { k: "mv", icon: TrendingUp, title: D.cmp ? `Движение с ${dS(D.cmp.d)}` : "Движение", sub: D.cmp ? `продано ${fq(sold)} · пришло ${fq(tin)} · ушло ${fq(tout)}` : "история копится с первой выгрузки" },
            billzRow(ctl)]} />

          <div className={lay.z}><Box i={nx()} title="По категориям" info="Штук на остатке по категориям. Нажмите категорию, чтобы отфильтровать список." action={<span className="text-[11.5px] text-muted-foreground">штук</span>}>
            {!catRows.length ? <p className="text-[13px] text-muted-foreground">Категорий нет</p> : phone ? (
              <Fold id="bz-cats-phone" rows={catRows} limit={3}>
                {(shown) => <div className="flex flex-col">{shown.map((x, i) => (
                  <button key={x.c} type="button" aria-pressed={cat === x.c} onClick={() => { setCat(cat === x.c ? "all" : x.c); setOk(null); }} className={cn("flex min-h-10 items-center gap-2.5 rounded-xl border-t border-foreground/8 bg-transparent px-1.5 text-left text-[13.5px] first:border-t-0", cat === x.c && "bg-primary/10")}>
                    <i className="size-2.5 shrink-0 rounded-full" style={{ background: CATC[i % CATC.length] }} /><span className="min-w-0 flex-1 truncate">{x.c}</span><b className="num">{fmt(x.q)}</b>
                  </button>))}</div>}
              </Fold>
            ) : (
              <div className="flex min-h-[104px] flex-1 items-stretch gap-2 overflow-x-auto [scrollbar-width:thin]">
                {catRows.map((x, i) => {
                  const on = cat === "all" || cat === x.c, h = `${(x.q / cmax) * 100}%`;
                  return (
                    <button key={x.c} type="button" title={x.c} aria-label={`${x.c}: ${fmt(x.q)} шт`} aria-pressed={cat === x.c} onClick={() => { setCat(cat === x.c ? "all" : x.c); setOk(null); }} className="group flex min-w-11 flex-1 flex-col items-center justify-end gap-1 bg-transparent outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-primary/40">
                      <span className="num text-[13px] font-bold">{fmt(x.q)}</span>
                      <div className="flex min-h-0 w-full flex-1 items-end justify-center">
                        <motion.div className={cn("w-full max-w-12 rounded-t-xl transition-opacity group-hover:opacity-100", on ? "opacity-100" : "opacity-40")} style={{ background: CATC[i % CATC.length], minHeight: x.q ? 4 : 0 }}
                          initial={{ height: reduce ? h : "0%" }} animate={{ height: h }} transition={{ duration: DUR.slow, ease: EASE.expo, delay: DUR.fast + i * STAGGER }} />
                      </div>
                      <span className="line-clamp-2 w-full text-center text-[11px] leading-tight break-words text-muted-foreground">{x.c}</span>
                    </button>);
                })}
              </div>)}
          </Box></div>
        </div>
      </div>
    </>
  );
}

export function BzTransfers({ reg, head, ctl }: { reg: Reg; head: Head; ctl: Ctl }) {
  const phone = useIsPhone();
  const [per, setPerS] = useState(() => ls.get("tper", "month")), [cf, setCf] = useState(""), [ct, setCt] = useState(""), [pt, setPt] = useState("all");
  const [f, t] = per === "all" ? ["2000-01-01", "2999-12-31"] : periodOf(per, cf, ct);
  const q = useQuery({ queryKey: ["bz", "transfers"], queryFn: loadTransfers });
  const L: Transfer[] = (q.data || []).filter((x) => x.d >= f && x.d <= t && (pt === "all" || x.from_point === pt || x.to_point === pt));
  const pg = usePaging(L.length, "bz-transfers", -1, f + t + pt);
  useEffect(() => { reg.current = async () => { const rows: Record<string, unknown>[] = []; L.forEach((x) => (x.items || []).forEach((i) => rows.push({ "Дата": dtm(x.accepted || x.created), "№": x.num, "Откуда": x.from_point, "Куда": x.to_point, "Статус": x.status, "Товар": i.n, "Артикул": i.sku, "Отправлено": i.sent, "Принято": i.arr, "Цена": i.price }))); if (!rows.length) throw new Error("нечего выгружать"); await saveBook("Перемещения Billz", [["Лист1", rows]]); }; return () => { reg.current = null; }; });
  let k = 0; const nx = () => Math.min(k++, 8);
  const diff = (x: Transfer) => x.status === "принят" && +(x.sent || 0) !== +(x.arrived || 0);
  const sent = L.reduce((a, x) => a + (+(x.sent || 0)), 0), arr = L.reduce((a, x) => a + (+(x.arrived || 0)), 0), way = L.filter((x) => x.status === "в пути"), bad = L.filter(diff);
  const done = L.filter((x) => x.status === "принят").length, draft = L.length - done - way.length;
  const periods = [...PER.filter((p) => p[0] !== "today" && p[0] !== "yday"), ["all", "Все"]] as [string, string][];
  const grp = (key: (x: Transfer) => string) => { const m = new Map<string, { n: number; s: number }>(); L.forEach((x) => { const o = m.get(key(x)) || { n: 0, s: 0 }; o.n++; o.s += +(x.sent || 0); m.set(key(x), o); }); return [...m].map(([name, o]) => ({ name, ...o })).sort((a, b) => b.n - a.n); };
  const routes = grp((x) => `${x.from_point} → ${x.to_point}`), who = grp((x) => x.by_name || "—");
  const setPer = (v: string) => { if (v === "custom") { setCf(f); setCt(t); } setPerS(v); ls.set("tper", v); };
  const stChip = (x: Transfer) => (x.status === "принят" ? <Chip tone="plus">принят</Chip> : x.status === "в пути" ? <Chip tone="warn">в пути</Chip> : <Chip tone="muted">{x.status || "черновик"}</Chip>);
  const qty = (x: Transfer) => <b className={cn("num", diff(x) && "text-minus")}>{fmt(x.sent || 0)} → {fmt(x.arrived || 0)}</b>;
  const cols: RowColumn<Transfer>[] = [
    { key: "r", title: "Откуда → куда", main: true, cell: (x) => <>{x.from_point} → {x.to_point}</> },
    ...(phone ? [{ key: "q", title: "Отправлено → принято", align: "right" as const, cell: qty }] : []),
    { key: "d", title: "Дата", sub: true, cell: (x) => dtm(x.accepted || x.created) },
    { key: "st", title: "Статус", sub: true, cell: stChip },
    ...(phone ? [] : [{ key: "q", title: "Отправлено → принято", align: "right" as const, cell: qty }]),
    { key: "by", title: "Кто", sub: true, cell: (x) => <span className="text-[12.5px] text-muted-foreground">{x.by_name || "—"}</span> },
  ];
  // раскрытое перемещение: номер, сумма в розничных ценах и товары
  const open = (x: Transfer) => (
    <div className="flex flex-col gap-2">
      <p className="num flex flex-wrap gap-x-5 text-muted-foreground"><span>№ <b className="text-foreground">{x.num}</b></span><span>В розничных ценах: <b className="text-foreground">{fmt(x.retail || 0)}</b></span></p>
      {(x.items || []).length ? <ul className="flex flex-col gap-1.5">
        {(x.items || []).map((i, j) => (
          <li key={j} className="flex items-baseline justify-between gap-3 border-t border-border/60 pt-1.5">
            <span className="min-w-0 break-words">{i.n} <span className="text-[12px] text-muted-foreground">{i.sku}</span></span>
            <span className={cn("num shrink-0 text-right", x.status === "принят" && +(i.sent || 0) !== +(i.arr || 0) && "text-minus")}>{fq(i.sent)} → {fq(i.arr)}{i.price ? <span className="ml-2 text-[12px] text-muted-foreground">{fmt(i.price)}</span> : null}</span>
          </li>))}
      </ul> : <p className="text-muted-foreground">Товаров нет</p>}
    </div>);
  const placeSeg = <Segments aria-label="Место" items={[{ key: "all", label: "Все места" }, ...PLACES.map((p) => ({ key: p, label: p }))]} value={pt} onChange={setPt} />;
  const perSeg = <Segments aria-label="Период" items={periods.map(([key, label]) => ({ key, label }))} value={per} onChange={setPer} />;
  const dates = per === "custom" ? (
    <Pop aria="Свои даты" label={<span className="num">{dS(f)} — {dS(t)}</span>}>
      <Field label="С"><input type="date" className={FIELD} value={f} max={t} onChange={(e) => setCf(e.target.value)} /></Field>
      <Field label="По"><input type="date" className={FIELD} value={t} min={f} onChange={(e) => setCt(e.target.value)} /></Field>
    </Pop>) : null;
  const H = head(<>{perSeg}{dates}{placeSeg}</>);
  if (q.isLoading) return <>{H}{note("Загружаю перемещения…")}</>;
  if (q.error) return <>{H}{note("Не удалось загрузить перемещения: " + String((q.error as Error).message || q.error), true)}</>;
  const list = (rows: { name: string; n: number; s: number }[], empty: string) => rows.length ? rows.map((o) => (
    <div key={o.name} className="flex min-h-8 items-center justify-between gap-2.5 border-t border-foreground/8 text-[13.5px] first:border-t-0">
      <span className="min-w-0 flex-1 truncate font-semibold">{o.name}</span>
      <span className="num shrink-0 text-muted-foreground">{fmt(o.n)} {pl(o.n, "раз", "раза", "раз")} · {fmt(o.s)} шт</span>
    </div>)) : <p className="text-[13px] text-muted-foreground">{empty}</p>;

  return (
    <>
      {H}
      <Bento>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} hero icon={ArrowLeftRight}><TileLabel>Перемещений</TileLabel>
          <TileBody><TileValue count={L.length} className={VAL_HERO} /><TileSub>{per === "all" ? "за всё время" : `${dS(f)} — ${dS(t)}`}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={ArrowUpFromLine} tone="info" glow="info"><TileLabel>Отправлено</TileLabel>
          <TileBody><TileValue count={sent} suffix=" шт" className={VAL} /><TileSub>{`принято ${fmt(arr)} шт`}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={Truck} tone={way.length ? "warn" : "muted"} glow={way.length ? "warn" : undefined}><TileLabel>В пути</TileLabel>
          <TileBody><TileValue count={way.length} className={VAL} /><TileSub>{way.length ? "ещё не приняты" : "всё принято"}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={bad.length ? CircleAlert : CircleCheck} tone={bad.length ? "minus" : "plus"} glow={bad.length ? "minus" : "plus"}><TileLabel><span className="@min-[640px]/main:hidden">Не сошлось</span><span className="@max-[639px]/main:hidden">С расхождением</span></TileLabel>
          <TileBody><TileValue count={bad.length} className={VAL} /><TileSub>{bad.length ? "принято меньше" : "отправлено = принято"}</TileSub></TileBody></Tile></Item>
      </Bento>

      <div className={WRAP}>
        <div className={LEFT}><Box i={nx()} title={`Перемещения · ${fmt(L.length)}`} sub="Из Billz. Нажмите строку — номер, сумма и товары." info="Из Billz, обновляются каждый день. Красным — принято не столько, сколько отправлено.">
          <RowCards columns={cols} rows={L.slice(pg.from, pg.to)} rowKey={(x) => x.id} expand={open} empty="Перемещений за период нет" dense rowClass={(x) => (diff(x) ? "bg-minus/8 hover:bg-minus/12" : undefined)} />
          <div className="mt-auto">
            {L.length > 0 && <div className="num flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-foreground/8 pt-2 text-[13px] font-semibold">
              {/* статусы за период — чипами в строке итога (правая колонка короче, низ ровный с таблицей) */}
              <span className="flex flex-wrap items-center gap-1.5"><span className="mr-1.5">Итого за период</span>
                <Chip tone="plus">принято {fmt(done)}</Chip><Chip tone={way.length ? "warn" : "muted"}>в пути {fmt(way.length)}</Chip>
                <Chip tone="muted">черновики {fmt(draft)}</Chip><Chip tone={bad.length ? "minus" : "muted"}>с расхождением {fmt(bad.length)}</Chip></span>
              <span>отправлено {fmt(sent)} · принято {fmt(arr)} шт</span></div>}
            {pg.bar}
          </div>
        </Box></div>

        <div className={RIGHT}>
          <div className={cn("min-w-0", ORD.a)}><Box i={nx()} title="По направлениям" info="Откуда → куда: сколько раз и сколько штук за период.">
            <div className="flex flex-col">{list(routes, "Перемещений за период нет")}</div>
          </Box></div>
          <div className={cn("min-w-0 @min-[1024px]/main:flex @min-[1024px]/main:flex-1 @min-[1024px]/main:flex-col", ORD.z)}><Box i={nx()} className="@min-[1024px]/main:flex-1" title="Кто оформил" info="Кто создал перемещения в Billz за период: сколько раз и сколько штук отправил.">
            <div className="flex flex-col">{list(who, "Нет данных")}</div>
            <BillzLine ctl={ctl} />
          </Box></div>
        </div>
      </div>
    </>
  );
}
