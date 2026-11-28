// «Склад» → остатки Billz по местам (Склад / Сергели / C1) со сравнением выгрузок и перемещения между точками.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card } from "@/components/Card";
import { FilterBar } from "@/components/FilterSheet";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { Bento, Item } from "@/components/Grid";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { TONE_VAR, type Tone } from "@/components/TileDeco";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Check, CircleAlert, CircleCheck, Clock, Package, RefreshCw, Search, ShoppingBag, TrendingUp, Truck, Wallet, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { DUR, EASE, useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { fmtM } from "../plan/logic";
import { pointColor } from "../analytics/base";
import { SECTION, VAL, VAL_HERO } from "../report/blocks";
import { Box, Pop } from "./parts";
import { Switch } from "@/components/ui/switch";
import { useIsPhone } from "@/lib/useMedia";
import type { Data } from "@/lib/types";
import { Dash, Field, FIELD, saveBook, usePaging } from "../report/ui";
import { collectState, bzRefresh } from "../recon/logic";
import { phoneFirst } from "../stock/cols";
import { AUTO, PER, PLACES, dL, dS, dtm, fmt, fq, hasUn, hm, loadTransfers, pl, periodOf, placeRows, sgn, sgq, sortItems, stockData, stockLines, sumBy, type Line, type PlaceRow, type Transfer } from "./logic";

const ls = { get: (k: string, d: string) => { try { return localStorage.getItem("kassa-web.bzs." + k) ?? d; } catch { return d; } }, set: (k: string, v: string) => { try { localStorage.setItem("kassa-web.bzs." + k, v); } catch { /* нет хранилища */ } } };

export type Exp = (() => Promise<void>) | null;
export type Reg = React.MutableRefObject<Exp>;
export const bzView = { get: (): "st" | "tr" => (ls.get("view", "st") === "tr" ? "tr" : "st"), set: (v: string) => ls.set("view", v) };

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

// раскладка по ширине контента: от 1400 — шаблон 3–4 (12 колонок, слева «Товары» на 4 ряда, справа «По местам», категории, «Движение», «Billz»);
// 1024–1399 — «Товары» на всю ширину, четыре малых блока рядом под ними (в узких столбиках таблица не помещалась); уже 1024 — столбиком
export const SP = {
  tb: "@min-[1024px]/main:col-span-12 @min-[1024px]/main:col-start-1 @min-[1024px]/main:row-start-1 @min-[1024px]/main:row-span-4 @min-[1400px]/main:col-span-8 @min-[1400px]/main:row-span-5",
  pl: "@min-[1024px]/main:col-span-4 @min-[1024px]/main:col-start-1 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-2 @min-[1400px]/main:col-span-4 @min-[1400px]/main:col-start-9 @min-[1400px]/main:row-start-1 @min-[1400px]/main:row-span-2",
  ct: "@min-[1024px]/main:col-span-3 @min-[1024px]/main:col-start-8 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-2 @min-[1400px]/main:col-span-2 @min-[1400px]/main:col-start-9 @min-[1400px]/main:row-start-3 @min-[1400px]/main:row-span-3",
  mv: "@min-[1024px]/main:col-span-3 @min-[1024px]/main:col-start-5 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-2 @min-[1400px]/main:col-span-2 @min-[1400px]/main:col-start-11 @min-[1400px]/main:row-start-3 @min-[1400px]/main:row-span-2",
  bz: "@min-[1024px]/main:col-span-2 @min-[1024px]/main:col-start-11 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-2 @min-[1400px]/main:col-span-2 @min-[1400px]/main:col-start-11 @min-[1400px]/main:row-start-5 @min-[1400px]/main:row-span-1",
} as const;
const AT = "@min-[1024px]/main:";
export const CELL = "min-h-0 min-w-0 [&>*]:h-full @min-[1024px]/main:overflow-hidden @min-[1024px]/main:rounded-[28px]";
export const SCROLL = "@min-[1024px]/main:min-h-0 @min-[1024px]/main:flex-1 @min-[1024px]/main:overflow-y-auto @min-[1024px]/main:[scrollbar-width:thin]";
const CATC = ["var(--chart-1)", "var(--chart-2)", "var(--chart-4)", "var(--chart-3)", "var(--chart-5)"];

/** состояние выгрузки Billz для значка в блоке «Billz» */
function collectChip(cs: ReturnType<typeof useBzRefresh>["cs"]): { tone: "plus" | "minus" | "muted"; text: string; title: string } {
  if (cs.cls === "ok") return { tone: "plus", text: cs.t.replace("Billz выгружен ", ""), title: cs.t };
  if (cs.cls === "err") return { tone: "minus", text: "ошибка выгрузки", title: cs.t + (cs.last ? ". " + cs.last : "") };
  return { tone: "muted", text: "не запускалась", title: cs.t };
}

/** head — шапка раздела (общая для трёх видов): сюда передаём место и дату остатков */
export function BzStock({ reg, head, ctl }: { reg: Reg; head: (extra: React.ReactNode) => React.ReactNode; ctl: ReturnType<typeof useBzRefresh> }) {
  const phone = useIsPhone(), reduce = useReducedMotion();
  const [sd, setSd] = useState(""), [cmp, setCmp] = useState(""), [pt, setPtS] = useState(() => ls.get("pt", "all")), [cat, setCat] = useState("all"), [qy, setQ] = useState(""), [only, setOnly] = useState(false);
  const setPt = (v: string) => { setPtS(v); ls.set("pt", v); };
  const q = useQuery({ queryKey: ["bz", "stock", sd, cmp], queryFn: () => stockData(sd, cmp) });
  const D = q.data?.D || null, lines = D ? stockLines(D) : [];
  const s = qy.trim().toLowerCase(), L = lines.filter((l) => (pt === "all" || l.p === pt) && (cat === "all" || l.c === cat) && (!s || (l.n + " " + l.s).toLowerCase().includes(s)));
  const items = sortItems(L, only), pg = usePaging(items.length, "bz-stock", -1, (D?.cur.d || "") + pt + cat + qy + only);
  // выгрузка в Excel — то, что видно в таблице «Товары»
  useEffect(() => { reg.current = D ? async () => { await saveBook("Остатки Billz " + D.cur.d, [["Лист1", items.map((l) => ({ "Место": l.p, "Товар": l.n, "Артикул": l.s, "Категория": l.c, "Цена": l.price, "Было": l.was, "Продано": l.sold, "Пришло": l.tin, "Ушло": l.tout, "Сейчас": l.now, "Расхождение": l.un }))]]); } : null; return () => { reg.current = null; }; });
  let k = 0; const nx = () => Math.min(k++, 8); // сквозной номер посадки сверху вниз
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
  const Q = sumBy(L, (l) => l.now), V = sumBy(L, (l) => l.now * l.price), C = sumBy(L, (l) => l.now * l.cp), unN = L.filter(hasUn), dl = sumBy(L, (l) => l.delta);
  const sold = sumBy(L, (l) => l.sold), tin = sumBy(L, (l) => l.tin), tout = sumBy(L, (l) => l.tout), unQ = sumBy(L, (l) => l.un);
  const cmpTxt = D.cmp ? `с ${dS(D.cmp.d)}` : "";
  const places = placeRows(lines, cat);
  const catRows = cats.map((c) => ({ c, q: sumBy(lines.filter((l) => l.c === c && (pt === "all" || l.p === pt)), (l) => l.now) })).sort((a, b) => b.q - a.q), cmax = Math.max(1, ...catRows.map((x) => x.q));
  const cc = collectChip(ctl.cs);

  const lineCols: RowColumn<Line>[] = [
    { key: "n", title: "Товар", main: true, cell: (l) => <>{l.n}<span className="block text-[12px] font-normal text-muted-foreground">{l.s}<span className="hidden @min-[1400px]/main:@max-[1699px]/main:inline">{l.c ? " · " + l.c : ""}</span></span></> },
    { key: "c", title: "Категория", sub: true, cell: (l) => l.c || null },
    ...(pt === "all" ? [{ key: "p", title: "Место", sub: true, cell: (l: Line) => <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1 text-[12.5px] font-semibold"><i className="size-2 rounded-full" style={{ background: pointColor(PLACES, l.p) }} />{l.p}</span> } as RowColumn<Line>] : []),
    { key: "price", title: "Цена", align: "right", cell: (l) => (l.price > 1 ? fmt(l.price) : "—") },
    { key: "was", title: "Было", align: "right", cell: (l) => (l.was == null ? "—" : fq(l.was)) },
    { key: "sold", title: "Продано", align: "right", cell: (l) => (l.sold ? fq(l.sold) : <Dash />) },
    { key: "tin", title: "Пришло", align: "right", cell: (l) => (l.tin ? <span className="text-plus">+{fq(l.tin)}</span> : <Dash />) },
    { key: "tout", title: "Ушло", align: "right", cell: (l) => (l.tout ? <span className="text-minus">−{fq(l.tout)}</span> : <Dash />) },
    { key: "now", title: "Сейчас", align: "right", cell: (l) => <b>{fq(l.now)}</b> },
    { key: "un", title: "Расхождение", align: "right", sub: true, cell: (l) => (l.un == null ? (phone ? null : "—") : hasUn(l) ? <Chip tone="minus">{sgq(l.un)} шт</Chip> : phone ? null : <Chip tone="plus"><Check className="mr-1 size-3.5" />сходится</Chip>) },
  ];
  const mvRows: [string, React.ReactNode, LucideIcon, Tone][] = [
    ["Продано", D.cmp ? fq(sold) + " шт" : "—", ShoppingBag, "info"], ["Пришло", D.cmp ? (tin ? "+" : "") + fq(tin) + " шт" : "—", ArrowDownToLine, "plus"],
    ["Ушло", D.cmp ? (tout ? "−" : "") + fq(tout) + " шт" : "—", ArrowUpFromLine, "warn"], ["Без объяснения", D.cmp ? sgq(unQ) + " шт" : "—", CircleAlert, D.cmp && unN.length ? "minus" : "muted"],
  ];

  return (
    <>
      {H}
      <Bento>
        <Item c="col-span-2 @min-[640px]/main:col-span-3"><Tile i={nx()} hero icon={Package}><TileLabel>{pt === "all" ? "Всего на остатке" : "Остаток · " + pt}</TileLabel>
          <TileBody><TileValue count={Q} suffix=" шт" className={VAL_HERO} /><TileSub>{`${L.filter((l) => l.now).length} позиций · ${dL(D.cur.d)} ${hm(D.cur.at)}`}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-2 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={Wallet} tone="brand" glow="brand"><TileLabel>В розничных ценах</TileLabel>
          <TileBody><TileValue count={V} format="mln" className={VAL} /><TileSub>{C ? `закупка ≈ ${fmtM(C)}` : "закупочные цены Billz не отдаёт"}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={TrendingUp} tone="muted"><TileLabel>{"Изменение " + cmpTxt}</TileLabel>
          <TileBody><TileValue className={VAL}>{D.cmp ? sgn(dl) + " шт" : "—"}</TileValue>
            <TileSub>{D.cmp ? `продано ${fq(sold)} · пришло ${fq(tin)} · ушло ${fq(tout)}` : "история копится с первой выгрузки"}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={D.cmp && !unN.length ? CircleCheck : CircleAlert} tone={!D.cmp ? "muted" : unN.length ? "minus" : "plus"} glow={!D.cmp ? undefined : unN.length ? "minus" : "plus"}><TileLabel>Без объяснения</TileLabel>
          <TileBody><TileValue className={VAL}>{D.cmp ? String(unN.length) : "—"}</TileValue>
            <TileSub>{D.cmp ? (unN.length ? <Chip tone="minus" className="min-w-0 shrink truncate">без продажи</Chip> : "всё сходится") : ""}</TileSub></TileBody></Tile></Item>
      </Bento>

      <div className={SECTION}>
        <div className={cn(CELL, SP.pl)}><Box i={nx()} className="" title="По местам" sub="нажмите место, чтобы отфильтровать" info="Было − продано + пришло − ушло = должно быть. Если в Billz другое число — место отмечено. Продажи берутся из чеков Billz, движение — из перемещений Billz. Нажмите место, чтобы отфильтровать." action={<span className="text-[11.5px] text-muted-foreground">штук · в розничных ценах</span>}>
          <div className={cn("flex min-h-0 flex-1 flex-col justify-around", SCROLL)}>
            {places.map((o) => {
              const on = pt === o.p;
              return (
                <button key={o.p} type="button" aria-pressed={on} onClick={() => setPt(on ? "all" : o.p)}
                  className={cn("grid min-h-[26px] grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-2.5 rounded-xl border-t border-foreground/8 bg-transparent px-1.5 py-0.5 text-left text-[13.5px] outline-none transition-colors first:border-t-0 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40", on && "bg-primary/10")}>
                  <span className="flex min-w-0 items-baseline gap-1.5"><i className="size-2 shrink-0 self-center rounded-full" style={{ background: pointColor(PLACES, o.p) }} /><b className="truncate">{o.p}</b><span className="shrink-0 text-[12px] text-muted-foreground">{o.pos} поз.</span></span>
                  <b className="num text-right">{fmt(o.q)}</b>
                  <span className="num min-w-[4.2rem] text-right text-muted-foreground">{fmtM(o.v)}</span>
                  {D.cmp ? (o.un ? <Chip tone="minus">{sgq(o.u)} шт</Chip> : <Chip tone="plus">сходится</Chip>) : <span className="min-w-6" />}
                  {D.cmp && <span className="num col-span-4 pl-4 text-[11.5px] text-muted-foreground">изм. {sgq(o.d)} · продано {fq(o.s)} · пришло {fq(o.i)} · ушло {fq(o.o)}</span>}
                </button>);
            })}
          </div>
        </Box></div>

        <div className={cn(CELL, SP.tb)}><Box i={nx()} title={`Товары · ${fmt(items.length)} ${pl(items.length, "строка", "строки", "строк")}`} sub={phone ? "Сначала с расхождением, затем с движением. Нажмите строку — детали." : "Сначала с расхождением, затем с движением"} info="Сначала — с расхождением, затем с движением. Нажмите строку на телефоне, чтобы увидеть детали.">
          <FilterBar summary={[dL(D.cur.d), cat !== "all" ? cat : "", qy, only ? "с движением" : ""].filter(Boolean).join(" · ")} count={(cat !== "all" ? 1 : 0) + (qy ? 1 : 0) + (only ? 1 : 0)}>
            <label className="relative block sm:w-56"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><input className={cn(FIELD, "pl-8")} aria-label="Поиск" placeholder="Товар или артикул" value={qy} onChange={(e) => setQ(e.target.value)} /></label>
            <select className={cn(FIELD, "sm:w-48")} aria-label="Категория" value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">Все категории</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
            <label className="flex h-9 items-center gap-2 text-[13.5px]"><Switch checked={only} onCheckedChange={setOnly} aria-label="Только с движением или расхождением" />Только с движением или расхождением</label>
          </FilterBar>
          <div className={cn(SCROLL, "@min-[1400px]/main:@max-[1699px]/main:[&_td:nth-child(2)]:hidden @min-[1400px]/main:@max-[1699px]/main:[&_th:nth-child(2)]:hidden")}>
            <RowCards columns={phoneFirst(lineCols, "now", phone)} rows={items.slice(pg.from, pg.to)} rowKey={(l) => l.p + l.s} empty="Нет позиций под фильтр" dense
              rowClass={(l) => (hasUn(l) ? "bg-minus/8 hover:bg-minus/12" : undefined)} />
          </div>
          <div className="mt-auto">
            {items.length > 0 && <p className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-foreground/8 pt-2 text-[13.5px] font-semibold"><span>Итого по фильтру</span><span className="num">{fmt(Q)} шт · {fmt(V)} сум</span></p>}
            {pg.bar}
          </div>
        </Box></div>

        <div className={cn(CELL, SP.ct)}><Box i={nx()} title="По категориям" sub="штук на остатке" info="Нажмите столбик, чтобы оставить в таблице только эту категорию.">
          {catRows.length ? (
            <div className="flex h-[220px] min-h-0 items-stretch gap-2 overflow-x-auto @min-[1024px]/main:h-auto @min-[1024px]/main:flex-1 [scrollbar-width:thin]">
              {catRows.map((x, i) => {
                const on = cat === "all" || cat === x.c, h = `${(x.q / cmax) * 100}%`;
                return (
                  <button key={x.c} type="button" title={x.c} aria-label={`${x.c}: ${fmt(x.q)} шт`} aria-pressed={cat === x.c} onClick={() => setCat(cat === x.c ? "all" : x.c)} className="group flex min-w-9 flex-1 flex-col items-center justify-end gap-1 bg-transparent outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-primary/40">
                    <span className="num text-[13px] font-bold">{fmt(x.q)}</span>
                    <div className="flex min-h-0 w-full flex-1 items-end justify-center">
                      <motion.div className={cn("w-full max-w-12 rounded-t-xl transition-opacity group-hover:opacity-100", on ? "opacity-100" : "opacity-40")} style={{ background: CATC[i % CATC.length], minHeight: x.q ? 4 : 0 }}
                        initial={{ height: reduce ? h : "0%" }} animate={{ height: h }} transition={{ duration: DUR.slow, ease: EASE.expo, delay: 0.15 + i * 0.07 }} />
                    </div>
                    <span className="w-full truncate text-center text-[10.5px] leading-tight text-muted-foreground">{x.c}</span>
                  </button>);
              })}
            </div>) : <p className="text-[13px] text-muted-foreground">Категорий нет</p>}
        </Box></div>

        <div className={cn(CELL, SP.mv)}><Box i={nx()} title={D.cmp ? `Движение с ${dS(D.cmp.d)}` : "Движение"} sub="было − продано + пришло − ушло = должно быть" info="Было − продано + пришло − ушло = должно быть. Разница с остатком в Billz — «без объяснения». Продажи берутся из чеков Billz, движение — из перемещений Billz.">
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-1">
            {mvRows.map(([t, v, Ic, tn]) => (
              <div key={t} className="flex min-h-9 items-center gap-2.5 border-t border-foreground/8 pt-1.5 first:border-t-0 first:pt-0">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${TONE_VAR[tn]} 16%, transparent)`, color: TONE_VAR[tn] }}><Ic className="size-4" /></span>
                <span className="min-w-0 flex-1 text-[13px] leading-tight">{t}</span><b className="num shrink-0 text-[14px]">{v}</b>
              </div>))}
          </div>
        </Box></div>

        <div className={cn(CELL, SP.bz)}><Box i={nx()} title="Billz" action={<span title={cc.title}><Chip tone={cc.tone} className="max-w-[9rem] truncate">{cc.text}</Chip></span>}>
          <div className={cn("flex min-h-0 flex-col gap-1.5", SCROLL)}>
            {ctl.cs.cls === "err" && <p className="text-[12px] leading-snug text-minus">{ctl.cs.t}{ctl.cs.last ? ". " + ctl.cs.last : ""}</p>}
            <p className="flex items-start gap-1.5 text-[12px] leading-snug text-muted-foreground"><Clock className="mt-0.5 size-3.5 shrink-0 text-warn" /><span>раздел в доработке: считаются Склад, Сергели и C1</span></p>
          </div>
          <Button variant="secondary" size="sm" className="mt-auto shrink-0 h-9 w-full rounded-full" disabled={ctl.busy} onClick={ctl.refresh}><RefreshCw className={cn(ctl.busy && "animate-spin")} />{ctl.busy ? "Загружаю…" : "Обновить из Billz"}</Button>
        </Box></div>
      </div>
    </>
  );
}

export function BzTransfers({ reg, head, ctl }: { reg: Reg; head: (extra: React.ReactNode) => React.ReactNode; ctl: ReturnType<typeof useBzRefresh> }) {
  const phone = useIsPhone();
  const [per, setPerS] = useState(() => ls.get("tper", "month")), [cf, setCf] = useState(""), [ct, setCt] = useState(""), [pt, setPt] = useState("all");
  const [f, t] = per === "all" ? ["2000-01-01", "2999-12-31"] : periodOf(per, cf, ct);
  const q = useQuery({ queryKey: ["bz", "transfers"], queryFn: loadTransfers });
  const L: Transfer[] = (q.data || []).filter((x) => x.d >= f && x.d <= t && (pt === "all" || x.from_point === pt || x.to_point === pt));
  const pg = usePaging(L.length, "bz-transfers", -1, f + t + pt);
  useEffect(() => { reg.current = async () => { const rows: Record<string, unknown>[] = []; L.forEach((x) => (x.items || []).forEach((i) => rows.push({ "Дата": dtm(x.accepted || x.created), "№": x.num, "Откуда": x.from_point, "Куда": x.to_point, "Статус": x.status, "Товар": i.n, "Артикул": i.sku, "Отправлено": i.sent, "Принято": i.arr, "Цена": i.price }))); if (!rows.length) throw new Error("нечего выгружать"); await saveBook("Перемещения Billz", [["Лист1", rows]]); }; return () => { reg.current = null; }; });
  let k = 0; const nx = () => Math.min(k++, 8);
  const sent = L.reduce((a, x) => a + (+(x.sent || 0)), 0), arr = L.reduce((a, x) => a + (+(x.arrived || 0)), 0), way = L.filter((x) => x.status === "в пути"), bad = L.filter((x) => x.status === "принят" && +(x.sent || 0) !== +(x.arrived || 0));
  const done = L.filter((x) => x.status === "принят").length, draft = L.length - done - way.length;
  const periods = [...PER.filter((p) => p[0] !== "today" && p[0] !== "yday"), ["all", "Все"]] as [string, string][];
  const diff = (x: Transfer) => x.status === "принят" && +(x.sent || 0) !== +(x.arrived || 0);
  // направления и исполнители за период — для узких блоков справа
  const grp = (key: (x: Transfer) => string) => { const m = new Map<string, { n: number; s: number; a: number }>(); L.forEach((x) => { const o = m.get(key(x)) || { n: 0, s: 0, a: 0 }; o.n++; o.s += +(x.sent || 0); o.a += +(x.arrived || 0); m.set(key(x), o); }); return [...m].map(([name, o]) => ({ name, ...o })).sort((a, b) => b.n - a.n); };
  const routes = grp((x) => `${x.from_point} → ${x.to_point}`), who = grp((x) => x.by_name || "—");
  const setPer = (v: string) => { if (v === "custom") { setCf(f); setCt(t); } setPerS(v); ls.set("tper", v); };
  const cols: RowColumn<Transfer>[] = [
    { key: "r", title: "Откуда → куда", main: true, cell: (x) => <>{x.from_point} → {x.to_point}</> },
    { key: "d", title: "Дата", sub: true, cell: (x) => dtm(x.accepted || x.created) },
    { key: "n", title: "№", sub: true, cell: (x) => "№ " + x.num },
    { key: "st", title: "Статус", sub: true, cell: (x) => (x.status === "принят" ? <span className="text-plus">принят</span> : x.status === "в пути" ? <Chip tone="warn">в пути</Chip> : <span className="text-muted-foreground">черновик</span>) },
    { key: "sent", title: "Отправлено", align: "right", cell: (x) => <b>{fmt(x.sent || 0)}</b> },
    { key: "arr", title: "Принято", align: "right", cell: (x) => (diff(x) ? <b className="text-minus">{fmt(x.arrived || 0)}</b> : fmt(x.arrived || 0)) },
    { key: "ret", title: "В розничных ценах", align: "right", cell: (x) => fmt(x.retail || 0) },
    { key: "by", title: "Кто", cell: (x) => <span className="text-[12.5px] text-muted-foreground">{x.by_name || "—"}</span> },
  ];
  // раскрытое перемещение: товары с отправленным и принятым количеством
  const open = (x: Transfer) => (x.items || []).length ? (
    <ul className="flex flex-col gap-2">
      {(x.items || []).map((i, j) => (
        <li key={j} className="flex items-start justify-between gap-3 border-b border-border/60 pb-2 last:border-0 last:pb-0">
          <span className="min-w-0 break-words">{i.n}<span className="block text-[12px] text-muted-foreground">{i.sku}</span></span>
          <span className={"num shrink-0 text-right " + (x.status === "принят" && +(i.sent || 0) !== +(i.arr || 0) ? "text-minus" : "")}>{fq(i.sent)} → {fq(i.arr)}{i.price ? <span className="block text-[12px] text-muted-foreground">{fmt(i.price)}</span> : null}</span>
        </li>))}
    </ul>) : <p className="text-muted-foreground">Товаров нет</p>;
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
  const stRows: [string, React.ReactNode, LucideIcon, Tone][] = [
    ["Принято", fmt(done), CircleCheck, "plus"], ["В пути", fmt(way.length), Truck, way.length ? "warn" : "muted"],
    ["Черновики", fmt(draft), Clock, "muted"], ["С расхождением", fmt(bad.length), CircleAlert, bad.length ? "minus" : "muted"],
  ];
  const cc = collectChip(ctl.cs);
  const list = (rows: { name: string; n: number; s: number; a: number }[], empty: string) => rows.length ? rows.map((o) => (
    <div key={o.name} className="flex min-h-9 items-center justify-between gap-2.5 border-t border-foreground/8 py-1 text-[13.5px] first:border-t-0">
      <span className="min-w-0 flex-1 truncate font-semibold">{o.name}</span>
      <span className="num shrink-0 text-muted-foreground">{fmt(o.n)} {pl(o.n, "раз", "раза", "раз")} · {fmt(o.s)} шт</span>
    </div>)) : <p className="text-[13px] text-muted-foreground">{empty}</p>;

  return (
    <>
      {H}
      <Bento>
        <Item c="col-span-2 @min-[640px]/main:col-span-3"><Tile i={nx()} hero icon={ArrowLeftRight}><TileLabel>Перемещений</TileLabel>
          <TileBody><TileValue count={L.length} className={VAL_HERO} /><TileSub>{`${dS(f)} — ${dS(t)}`}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-2 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={ArrowUpFromLine} tone="info" glow="info"><TileLabel>Отправлено</TileLabel>
          <TileBody><TileValue count={sent} suffix=" шт" className={VAL} /><TileSub>{`принято ${fmt(arr)} шт`}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={Truck} tone={way.length ? "warn" : "muted"} glow={way.length ? "warn" : undefined}><TileLabel>В пути</TileLabel>
          <TileBody><TileValue count={way.length} className={VAL} /><TileSub>{way.length ? "ещё не приняты" : "всё принято"}</TileSub></TileBody></Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} icon={bad.length ? CircleAlert : CircleCheck} tone={bad.length ? "minus" : "plus"} glow={bad.length ? "minus" : "plus"}><TileLabel>С расхождением</TileLabel>
          <TileBody><TileValue count={bad.length} className={VAL} /><TileSub>{bad.length ? "принято не столько, сколько отправлено" : "отправлено = принято"}</TileSub></TileBody></Tile></Item>
      </Bento>

      <div className={SECTION}>
        <div className={cn(CELL, SP.pl)}><Box i={nx()} title="По направлениям" sub="откуда → куда, за период" info="Сколько перемещений и штук ушло по каждому направлению за выбранный период.">
          <div className={cn("flex min-h-0 flex-1 flex-col", SCROLL)}>{list(routes, "Перемещений за период нет")}</div>
        </Box></div>

        <div className={cn(CELL, SP.tb)}><Box i={nx()} title={`Перемещения · ${fmt(L.length)} ${pl(L.length, "строка", "строки", "строк")}`} sub="Из Billz, обновляются каждый день. Нажмите строку — товары." info="Из Billz, обновляются каждый день. Нажмите строку, чтобы увидеть товары: отправлено → принято.">
          <div className={SCROLL}>
            <RowCards columns={phoneFirst(cols, "sent", phone)} rows={L.slice(pg.from, pg.to)} rowKey={(x) => x.id} expand={open} empty="Перемещений за период нет" dense />
          </div>
          <div className="mt-auto">{pg.bar}</div>
        </Box></div>

        <div className={cn(CELL, SP.ct)}><Box i={nx()} title="Кто оформил" sub="за период" info="Кто создал перемещения в Billz и сколько штук отправил.">
          <div className={cn("flex min-h-0 flex-1 flex-col", SCROLL)}>{list(who, "Нет данных")}</div>
        </Box></div>

        <div className={cn(CELL, SP.mv)}><Box i={nx()} title="Статусы" sub="перемещений за период" info="Принято — приняты на точке; в пути — ещё не приняты; с расхождением — принято не столько, сколько отправлено.">
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-1">
            {stRows.map(([tt, v, Ic, tn]) => (
              <div key={tt} className="flex min-h-9 items-center gap-2.5 border-t border-foreground/8 pt-1.5 first:border-t-0 first:pt-0">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${TONE_VAR[tn]} 16%, transparent)`, color: TONE_VAR[tn] }}><Ic className="size-4" /></span>
                <span className="min-w-0 flex-1 text-[13px] leading-tight">{tt}</span><b className="num shrink-0 text-[14px]">{v}</b>
              </div>))}
          </div>
        </Box></div>

        <div className={cn(CELL, SP.bz)}><Box i={nx()} title="Billz" action={<Chip tone={cc.tone} className="max-w-[9rem] truncate">{cc.text}</Chip>} info={cc.title + ". Раздел в доработке: считаются Склад, Сергели и C1."}>
          <p className={cn("text-[12px] leading-snug", ctl.cs.cls === "err" ? "text-minus" : "text-muted-foreground")}>{ctl.cs.cls === "ok" ? "Собрано: " + ctl.cs.t.replace("Billz выгружен ", "") : ctl.cs.t}{ctl.cs.cls === "err" && ctl.cs.last ? ". " + ctl.cs.last : ""}</p>
          <Button variant="secondary" size="sm" className="mt-auto h-9 w-full shrink-0 rounded-full" disabled={ctl.busy} onClick={ctl.refresh}><RefreshCw className={cn(ctl.busy && "animate-spin")} />{ctl.busy ? "Загружаю…" : "Обновить из Billz"}</Button>
        </Box></div>
      </div>
    </>
  );
}
