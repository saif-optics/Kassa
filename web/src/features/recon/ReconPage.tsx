// Раздел «Сверка»: чеки Billz против записей Кассы по дням и точкам; фискальные модули против Кассы; блок автозагрузки Billz.
// Раскладка эскиза 3–4: полоса плиток, слева крупный блок «По дням и точкам», справа два узких столбика (точки и разница по дням; чеки Billz и состояние Billz).
import { useState } from "react";
import { motion } from "motion/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, CalendarX2, CheckCircle2, FileSpreadsheet, RefreshCw, ShoppingBag, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/Card";
import { Fold } from "@/components/Fold";
import { PageHead } from "@/components/PageHead";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { Bento, Item } from "@/components/Grid";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { cn } from "@/lib/utils";
import { DUR, EASE, useReducedMotion } from "@/lib/motion";
import { go } from "@/lib/go";
import { useIsPhone } from "@/lib/useMedia";
import type { Data } from "@/lib/types";
import { Field, FIELD, saveBook, usePaging } from "../report/ui";
import { Blk, VAL, VAL_HERO } from "../report/blocks";
import { pointColor } from "../analytics/base";
import { BillzPanel } from "./BillzPanel";
import { StockPanel } from "./StockPanel";
import { Controls, useFilters, type Filters } from "./Controls";
import { FmRecon, fmRcExport } from "./FmRecon";
import { AT, NOTE, Dot, OnlySwitch, SCROLL, SEC, dash, mln, ord, useHint, useRowH, useWide } from "./parts";
import { AUTO, POINTS, bzQty, bzRefresh, bzSum, collectState, dL, dS, dayTable, dtm, flatItems, fmt, fq, hm, isLens, isRet, kSum, kassaRows, loadChecks, matchDay, pl, sgn, sgq, wd, type BzCheck, type DayRow, type KSale } from "./logic";

const SUB = { bz: "Billz и Касса: что продано и сходится ли", fm: "Фискальные модули и Касса: сколько пробито и сходится ли" } as const;
const ls = { get: (k: string, d: string) => { try { return localStorage.getItem("kassa-web.recon." + k) ?? d; } catch { return d; } }, set: (k: string, v: string) => { try { localStorage.setItem("kassa-web.recon." + k, v); } catch { /* нет хранилища */ } } };
/** ячейка раскладки: растягивает блок на всю ячейку */
const CELL = "min-h-0 min-w-0 [&>*]:h-full";

export function ReconPage({ d }: { d: Data }) {
  const [view, setView] = useState<"bz" | "fm">(() => (ls.get("view", "bz") === "fm" ? "fm" : "bz"));
  const bz = useFilters("bz"), fm = useFilters("fm"), qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const pick = (v: "bz" | "fm") => { setView(v); ls.set("view", v); };
  const refresh = async () => {
    setBusy(true); const r = await bzRefresh(); setBusy(false);
    if (r.ok) toast.success("Данные Billz обновлены"); else toast.error("Billz: не удалось обновить — " + r.error);
    qc.invalidateQueries({ queryKey: ["bz"] }); qc.invalidateQueries({ queryKey: ["kassa-data"] });
  };
  const xlsx = async () => {
    try {
      if (view === "fm") { await fmRcExport(d, fm); toast.success("Файл скачан"); return; }
      const ch = await loadChecks(bz.f, bz.t), pc = ch.filter((c) => bz.pt === "all" || c.point === bz.pt), ks = kassaRows(d, bz.f, bz.t).filter((s) => bz.pt === "all" || s.point === bz.pt);
      await saveBook(`Сверка ${bz.f}—${bz.t}`, [
        ["По дням", dayTable(pc, ks).map((o) => ({ "День": o.d, "Точка": o.p, "Billz чеков": o.bn, "Billz шт": o.bq, "Billz сумма": o.bs, "Касса шт": o.nodet ? null : o.kq, "Касса сумма": o.ks, "Разница сумма": o.ds, "Сходится": o.ok ? "да" : "нет" }))],
        ["Что продалось", flatItems(pc).map((i) => ({ "Когда": dtm(i.t), "Точка": i.p, "Чек": i.num, "Товар": i.n, "Артикул": i.sku, "Категория": i.c, "Кол-во": i.q, "Сумма": i.sum, "Продавец": i.seller }))],
      ]);
      toast.success("Файл скачан");
    } catch (e) { toast.error("Не удалось выгрузить: " + String(e)); }
  };
  const F = view === "fm" ? fm : bz;
  return (
    <div className="solid flex flex-col gap-3.5 @min-[640px]/main:gap-4">
      <PageHead title="Сверка" sub={SUB[view]}
        mid={<Segments aria-label="Сверка" items={[{ key: "bz", label: "Billz ↔ Касса" }, { key: "fm", label: "Фискальные ↔ Касса" }]} value={view} onChange={(v) => pick(v as "bz" | "fm")} />}
        actions={<><Controls F={F} points={view === "fm" ? d.points : POINTS} /><Button variant="secondary" size="lg" onClick={xlsx}><FileSpreadsheet />Excel</Button></>} />
      {view === "fm" ? <FmRecon d={d} F={fm} /> : <>
        <BzRecon d={d} F={bz} busy={busy} refresh={refresh} />
        <BillzPanel d={d} i={7} />
        <StockPanel d={d} i={8} />
      </>}
    </div>
  );
}

/** «Billz»: время выгрузки, какие точки сверяются, кнопка обновления; предупреждение об инвентаризации — под значком i */
function BillzBlock({ d, busy, refresh, i }: { d: Data; busy: boolean; refresh: () => void; i: number }) {
  const s = collectState(d), h = useHint(NOTE);
  return (
    <Blk i={i} title="Billz">
      <div className={cn("flex min-w-0 flex-col gap-2", SCROLL)}>
        <div><Chip tone={s.cls === "err" ? "minus" : s.cls === "ok" ? "plus" : "muted"} className="h-auto max-w-full whitespace-normal py-1 leading-tight">{s.t}</Chip></div>
        {s.last && <span className="text-[12px] text-muted-foreground">{s.last}</span>}
        <div className="flex items-center justify-between gap-2 text-[12.5px] text-muted-foreground"><span>сверяются Сергели и C1</span>{h.btn}</div>
        {h.body}
      </div>
      <Button className="mt-auto w-full" disabled={busy} onClick={refresh}><RefreshCw className={cn(busy && "animate-spin")} />{busy ? "Загружаю…" : "Обновить из Billz"}</Button>
    </Blk>
  );
}

function BzRecon({ d, F, busy, refresh }: { d: Data; F: Filters; busy: boolean; refresh: () => void }) {
  const q = useQuery({ queryKey: ["bz", "checks", F.f, F.t], queryFn: () => loadChecks(F.f, F.t) });
  const rh = useRowH(), [root, wide] = useWide(), reduce = !!useReducedMotion();
  const sec = { "--rr": rh + "px" } as React.CSSProperties;
  if (q.isLoading) return <Card title="Загружаю чеки Billz…"><p className="text-[13.5px] text-muted-foreground">Подождите несколько секунд.</p></Card>;
  if (q.error) return <Card title="Не удалось загрузить данные Billz"><p className="text-[13.5px] text-minus">{String((q.error as Error).message || q.error)}</p></Card>;
  const ch = (q.data || []).filter((c) => POINTS.includes(c.point) && (F.pt === "all" || c.point === F.pt));
  const ks = kassaRows(d, F.f, F.t).filter((s) => F.pt === "all" || s.point === F.pt);
  const days = dayTable(ch, ks), bad = days.filter((x) => !x.ok), list = F.only ? bad : days;
  const B = { n: ch.length, q: ch.reduce((a, c) => a + bzQty(c), 0), s: ch.reduce((a, c) => a + bzSum(c), 0) };
  const K = { q: ks.reduce((a, s) => a + (+(s.qty || 0)), 0), s: ks.reduce((a, s) => a + kSum(s), 0), nodet: ks.some((s) => s.cat === "Без детализации") };
  const diff = K.s - B.s, same = Math.abs(diff) < 1, nDays = new Set(days.map((x) => x.d)).size;
  let k = 0; const nx = () => Math.min(k++, 8); // сквозной номер посадки сверху вниз
  const C3 = "col-span-2 @min-[640px]/main:col-span-3";
  return (
    <div ref={root} className="flex flex-col gap-3.5 @min-[640px]/main:gap-4">
      <Bento>
        <Item c={C3}><Tile i={nx()} hero icon={ShoppingBag}><TileLabel>Billz · продано</TileLabel>
          <TileBody><TileValue count={B.s} className={VAL_HERO} /><TileSub>{`${B.n} ${pl(B.n, "чек", "чека", "чеков")} · ${fq(B.q)} шт`}</TileSub></TileBody></Tile></Item>
        <Item c={C3}><Tile i={nx()} icon={Wallet} tone="muted"><TileLabel>Касса · записано</TileLabel>
          <TileBody><TileValue count={K.s} className={VAL} /><TileSub>{`${fq(K.q)} шт${K.nodet ? " · есть дни без детализации" : ""}`}</TileSub></TileBody></Tile></Item>
        <Item c={C3}><Tile i={nx()} icon={same ? CheckCircle2 : AlertCircle} tone={same ? "plus" : "minus"} glow={same ? "plus" : "minus"}><TileLabel>Разница</TileLabel>
          <TileBody><TileValue className={VAL}>{sgn(diff)}</TileValue><TileSub><Chip tone={same ? "plus" : "minus"}>Касса − Billz</Chip><span>{same ? "сходится" : "расхождение"}</span></TileSub></TileBody></Tile></Item>
        <Item c={C3}><Tile i={nx()} icon={CalendarX2} tone={bad.length ? "warn" : "plus"} glow={bad.length ? "warn" : "plus"}><TileLabel>Дни с расхождением</TileLabel>
          <TileBody><TileValue count={bad.length} className={VAL} /><TileSub>{`из ${nDays} ${pl(nDays, "дня", "дней", "дней")} периода`}</TileSub></TileBody></Tile></Item>
      </Bento>
      <div className={SEC} style={sec}>
        <div className={cn(CELL, AT.main)}><DaysTable i={nx()} d={d} wide={wide} list={list} ch={ch} ks={ks} only={!!F.only} setOnly={F.setOnly} reset={F.f + F.t + F.pt + String(F.only)} /></div>
        <div className={cn(CELL, AT.pts)}><PointsBlock i={nx()} d={d} ch={ch} ks={ks} reduce={reduce} /></div>
        <div className={cn(CELL, AT.diff)}><DiffBlock i={nx()} days={days} reduce={reduce} /></div>
        <div className={cn(CELL, AT.chk)}><ChecksBlock i={nx()} ch={ch} wide={wide} reset={F.f + F.t + F.pt} /></div>
        <div className={cn(CELL, AT.bz)}><BillzBlock i={nx()} d={d} busy={busy} refresh={refresh} /></div>
      </div>
    </div>
  );
}

const stChip = (o: DayRow) => o.ok ? <Chip tone="plus">сходится</Chip> : !o.bn ? <Chip tone="warn">нет в Billz</Chip> : !o.kn ? <Chip tone="warn">нет в Кассе</Chip> : <Chip tone="minus">≠</Chip>;

/** слева, крупный: день, точка, Billz, Касса, разница, статус; клик по строке раскрывает чеки и записи дня */
function DaysTable({ i, d: dd, wide, list, ch, ks, only, setOnly, reset }: { i: number; d: Data; wide: boolean; list: DayRow[]; ch: BzCheck[]; ks: KSale[]; only: boolean; setOnly: (v: boolean) => void; reset: string }) {
  const phone = useIsPhone(), pg = usePaging(list.length, "recon-days", -1, reset);
  const h = useHint("Красная точка — суммы не совпали, оранжевая — продажи есть только в одной системе. Нажмите строку, чтобы увидеть чеки Billz и записи Кассы за этот день. Долги в сверке не учитываются: только оплаченное (и в Кассе, и в Billz), погашения долгов не входят. Линзы считаются парами.");
  const tn = (o: DayRow) => (o.ok ? undefined : !o.bn || !o.kn ? ("warn" as const) : ("minus" as const));
  const sub = (t: React.ReactNode) => <span className="block text-[12px] font-normal text-muted-foreground">{t}</span>;
  const cols: RowColumn<DayRow>[] = [
    { key: "d", title: "День", main: true, cell: (o) => <><Dot tone={tn(o)} />{dS(o.d)} <span className="ml-1 text-[12px] font-normal text-muted-foreground">{wd(o.d)}</span></> },
    { key: "p", title: "Точка", sub: true, cell: (o) => <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2.5 py-0.5 text-[13px] font-semibold"><i className="size-2 rounded-full" style={{ background: pointColor(dd.points, o.p) }} />{o.p}{AUTO.has(o.p) && <span className="text-[10.5px] font-semibold text-primary">авто</span>}</span> },
    { key: "bs", title: "Billz", align: "right", cell: (o) => (o.bn ? <>{fmt(o.bs)}{sub(`${o.bn} ${pl(o.bn, "чек", "чека", "чеков")} · ${fq(o.bq)} шт`)}</> : dash) },
    { key: "ks", title: "Касса", align: "right", cell: (o) => (o.kn ? <>{fmt(o.ks)}{sub(<>{o.nodet ? <span title="есть строки без детализации">— шт</span> : fq(o.kq) + " шт"}</>)}</> : dash) },
    { key: "ds", title: "Разница", align: "right", cell: (o) => (Math.abs(o.ds) < 1 ? "0" : <><b className="num text-minus">{sgn(o.ds)}</b>{o.dq != null && Math.abs(o.dq) >= 0.01 ? sub(sgq(o.dq) + " шт") : null}</>) },
    { key: "st", title: "", sub: true, cell: stChip },
  ];
  const T = list.reduce((a, o) => ({ bs: a.bs + o.bs, ks: a.ks + o.ks, ds: a.ds + o.ds }), { bs: 0, ks: 0, ds: 0 });
  return (
    <Card i={i} title="По дням и точкам" action={<span className="flex items-center gap-1"><OnlySwitch on={only} set={setOnly} />{h.btn}</span>}>
      {h.body}
      <div className={SCROLL}>
        <RowCards columns={ord(cols, "ds", phone)} rows={wide ? list : list.slice(pg.from, pg.to)} rowKey={(o) => o.d + "|" + o.p} rowClass={(o) => (o.ok ? undefined : "bg-minus-soft/40")} empty={only ? "Расхождений нет" : "Продаж за период нет"}
          expand={(o) => <Detail ch={ch.filter((c) => c.d === o.d && c.point === o.p)} ks={ks.filter((s) => s.date === o.d && s.point === o.p)} d={o.d} p={o.p} />} />
      </div>
      {!wide && pg.bar}
      {list.length > 0 && <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-foreground/8 pt-2.5 text-[14px] font-semibold"><span>Итого за период</span>
        <span className="num flex flex-wrap gap-x-4"><span><span className="font-normal text-muted-foreground">Billz </span>{fmt(T.bs)}</span><span><span className="font-normal text-muted-foreground">Касса </span>{fmt(T.ks)}</span><span><span className="font-normal text-muted-foreground">Разница </span>{sgn(T.ds)}</span></span></div>}
    </Card>
  );
}

/** справа, узкий: по каждой точке разница и две полоски Billz / Касса */
function PointsBlock({ i, d, ch, ks, reduce }: { i: number; d: Data; ch: BzCheck[]; ks: KSale[]; reduce: boolean }) {
  const L = POINTS.map((p) => ({ p, b: ch.filter((c) => c.point === p).reduce((a, c) => a + bzSum(c), 0), k: ks.filter((s) => s.point === p).reduce((a, s) => a + kSum(s), 0), on: ch.some((c) => c.point === p) || ks.some((s) => s.point === p) })).filter((x) => x.on);
  const mx = Math.max(1, ...L.flatMap((x) => [x.b, x.k]));
  const bar = (v: number, c: string) => <span className="h-[5px] overflow-hidden rounded-full bg-muted"><motion.i className="block h-full rounded-full" style={{ background: c }} initial={{ width: reduce ? `${(v / mx) * 100}%` : 0 }} animate={{ width: `${(v / mx) * 100}%` }} transition={{ duration: DUR.slow, ease: EASE.expo }} /></span>;
  return (
    <Blk i={i} title="По точкам">
      <div className={cn("flex flex-col gap-2", SCROLL)}>
        {L.map((x) => { const df = x.k - x.b; return (
          <div key={x.p} className="grid grid-cols-[2.6rem_1fr_3.7rem] items-center gap-x-2 gap-y-[2px] text-[11px] text-muted-foreground">
            <span className="col-span-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 text-[14px] font-bold text-foreground"><span className="flex min-w-0 items-center gap-1.5"><i className="size-2 shrink-0 rounded-full" style={{ background: pointColor(d.points, x.p) }} /><span className="truncate">{x.p}</span></span>
              <b className={cn("num shrink-0 text-[13px] whitespace-nowrap", Math.abs(df) < 1 ? "text-plus" : "text-minus")}>{(df > 0 ? "+" : df < 0 ? "−" : "") + mln(Math.abs(df))}</b></span>
            <span>Billz</span>{bar(x.b, "var(--primary)")}<span className="num text-right">{mln(x.b)}</span>
            <span>Касса</span>{bar(x.k, "var(--chart-3)")}<span className="num text-right">{mln(x.k)}</span>
          </div>); })}
        {!L.length && <p className="text-[13px] text-muted-foreground">Продаж за период нет.</p>}
      </div>
    </Blk>
  );
}

/** справа, узкий: столбики разницы по дням от нуля (вверх — Касса больше, вниз — меньше); нажатие выбирает день */
function DiffBlock({ i, days, reduce }: { i: number; days: DayRow[]; reduce: boolean }) {
  const by = new Map<string, number>(); days.forEach((o) => by.set(o.d, (by.get(o.d) || 0) + o.ds));
  const L = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])), mx = Math.max(1, ...L.map(([, v]) => Math.abs(v)));
  const P = Math.max(0, ...L.map(([, v]) => v)), N = Math.max(0, ...L.map(([, v]) => -v));
  const [sel, setSel] = useState<string | null>(null), cur = L.find(([dd]) => dd === sel) ?? L[L.length - 1];
  const col = (v: number) => (Math.abs(v) < 1 ? "var(--plus)" : Math.abs(v) >= mx * 0.25 ? "var(--minus)" : "var(--warn)");
  const bar = (v: number, j: number, up: boolean) => <motion.i className={cn("block w-full", up ? "rounded-t-md" : "rounded-b-md")} style={{ background: col(v) }}
    initial={{ height: reduce ? "100%" : 0 }} animate={{ height: Math.max(2, (Math.abs(v) / (up ? P : N)) * 100) + "%" }} transition={{ duration: DUR.slow, ease: EASE.expo, delay: reduce ? 0 : j * 0.02 }} />;
  return (
    <Blk i={i} title="Разница по дням" sub={cur ? <span className="num"><b className={Math.abs(cur[1]) < 1 ? "text-plus" : "text-minus"}>{sgn(cur[1])}</b> · {dL(cur[0])}</span> : "Касса − Billz"}>
      <div className="flex min-h-[170px] flex-1 items-stretch gap-1 pt-1" role="group" aria-label="Разница по дням, Касса − Billz">
        {L.map(([dd, v], j) => (
          <button key={dd} type="button" title={`${dL(dd)}: ${sgn(v)} сум`} aria-label={`${dL(dd)}: ${sgn(v)} сум`} aria-pressed={cur?.[0] === dd} onClick={() => setSel(dd)}
            className={cn("flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-md px-px outline-none focus-visible:ring-2 focus-visible:ring-primary/50", cur?.[0] === dd ? "bg-foreground/10" : "hover:bg-foreground/5")}>
            <div className="flex min-h-0 w-full items-end" style={{ flexGrow: P || 1, flexBasis: 0 }}>{v >= 0 && (P > 0 ? bar(v, j, true) : <i className="h-0.5 w-full rounded-full" style={{ background: col(v) }} />)}</div>
            {N > 0 && <div className="h-px w-full shrink-0 bg-foreground/25" />}
            {N > 0 && <div className="flex min-h-0 w-full items-start" style={{ flexGrow: N, flexBasis: 0 }}>{v < 0 && bar(v, j, false)}</div>}
            <span className="num text-[11px] text-muted-foreground">{dd.slice(8)}</span>
          </button>))}
        {!L.length && <p className="m-auto text-[13px] text-muted-foreground">Нет данных за период</p>}
      </div>
    </Blk>
  );
}

/** справа, узкий: список чеков Billz за период; таблица «Что продалось по Billz» — в листе «все N →» */
function ChecksBlock({ i, ch, wide, reset }: { i: number; ch: BzCheck[]; wide: boolean; reset: string }) {
  const [open, setOpen] = useState(false);
  const L = ch.slice().sort((a, b) => String(b.t).localeCompare(String(a.t)));
  const nm = (c: BzCheck) => { const it = (c.items || []).filter((x) => !x.ret || isRet(c.type)); return (it[0]?.n || "Чек") + (it.length > 1 ? ` · +${it.length - 1}` : ""); };
  return (
    <Blk i={i} title="Чеки Billz" sub={`${L.length} ${pl(L.length, "чек", "чека", "чеков")}`}>
      <Fold id="recon-checks" rows={L.slice(0, 60)} limit={wide ? 99 : 6} className={SCROLL}>
        {(shown) => <ul className="flex flex-col">{shown.map((c, j) => (
          <li key={String(c.num) + "|" + j} className="flex items-baseline justify-between gap-2 border-t border-foreground/8 py-1.5 first:border-t-0 first:pt-0">
            <span className="min-w-0"><span className="line-clamp-2 text-[13px] leading-tight font-semibold">{nm(c)}</span><span className="num block text-[11.5px] leading-tight text-muted-foreground">{dtm(c.t)} · {c.point} · {String(c.num).slice(-3)}{isRet(c.type) ? " · возврат" : ""}</span></span>
            <b className="num shrink-0 text-[13px]">{fmt(bzSum(c))}</b>
          </li>))}</ul>}
      </Fold>
      {!L.length && <p className="text-[13px] text-muted-foreground">Чеков за период нет.</p>}
      <button type="button" onClick={() => setOpen(true)} className="mt-auto flex shrink-0 items-center gap-1 self-start rounded text-[13px] font-semibold text-primary outline-none hover:underline max-sm:min-h-11 focus-visible:ring-2 focus-visible:ring-primary/50">все {L.length} · по товарам<ArrowRight className="size-3.5" /></button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-4 sm:max-w-[min(960px,calc(92vw/var(--ui-z)))] sm:p-6">
          <SheetTitle className="mb-1 text-[18px] font-bold">Что продалось по Billz</SheetTitle>
          <SheetDescription className="sr-only">Строки чеков Billz за период, по чекам или по товарам, с поиском</SheetDescription>
          <ItemsBody ch={ch} reset={reset} />
        </SheetContent>
      </Sheet>
    </Blk>
  );
}

const iv = { get: (): "list" | "prod" => { try { return localStorage.getItem("kassa-web.recon.iview") === "prod" ? "prod" : "list"; } catch { return "list"; } }, set: (v: string) => { try { localStorage.setItem("kassa-web.recon.iview", v); } catch { /* нет хранилища */ } } };

function Detail({ ch, ks, d, p }: { ch: BzCheck[]; ks: KSale[]; d: string; p: string }) {
  const { G, B } = matchDay(ch, ks);
  const items = (c: BzCheck) => (c.items || []).filter((i) => !i.ret || isRet(c.type)).map((i, k) => {
    const q = isLens(i.c) ? ((+(i.q || 0)) || +(i.rq || 0)) / 2 : (+(i.q || 0)) || +(i.rq || 0);
    return <div key={k} className="text-left">{i.n} <span className="text-[12px] text-muted-foreground">{i.sku}</span> × {fq(q)}{isLens(i.c) ? " пар" : ""} — {fmt(i.sum || 0)}{i.disc ? <span className="text-[12px] text-muted-foreground"> (скидка {fmt(i.disc)})</span> : null}</div>;
  });
  type BR = (typeof B)[number] & { k: string };
  type GR = (typeof G)[number];
  const bc: RowColumn<BR>[] = [
    { key: "t", title: "Время", main: true, cell: (b) => <><Dot tone={b.m ? undefined : "minus"} />{hm(b.c.t)}</> },
    { key: "n", title: "Чек", sub: true, cell: (b) => <>№ {String(b.c.num).slice(-3)}{b.c.type ? " · " + b.c.type : ""}</> },
    { key: "i", title: "Товары", cell: (b) => <div className="flex flex-col gap-0.5">{items(b.c)}</div> },
    { key: "s", title: "Сумма", align: "right", cell: (b) => <><b>{fmt(b.sum)}</b>{+(b.c.debt || 0) ? <><br /><span className="text-[12px] text-muted-foreground">долг {fmt(b.c.debt || 0)} — не в сверке</span></> : null}</> },
    { key: "pay", title: "Оплата", cell: (b) => <span className="text-[12.5px] text-muted-foreground">{(b.c.pays || []).map((x, k) => <div key={k}>{x.n} {fmt(x.s)}</div>)}</span> },
    { key: "st", title: "", sub: true, cell: (b) => (b.m ? <Chip tone="plus">есть в Кассе</Chip> : <Chip tone="minus">нет в Кассе</Chip>) },
  ];
  const gc: RowColumn<GR>[] = [
    { key: "c", title: "Чек", main: true, cell: (g) => <><Dot tone={g.m ? undefined : "minus"} />№ {g.check || "—"}</> },
    { key: "r", title: "Записи", cell: (g) => <div className="flex flex-col gap-0.5">{g.rows.map((s, i) => <div key={i} className="text-left">{s.product || s.cat} × {fq(s.qty)} — {fmt(kSum(s))}{+(s.debt || 0) ? <span className="text-[12px] text-muted-foreground"> (долг {fmt(s.debt || 0)} — не в сверке)</span> : null}<span className="text-[12px] text-muted-foreground"> · {s.pay || ""}</span></div>)}</div> },
    { key: "s", title: "Сумма", align: "right", cell: (g) => <b>{fmt(g.sum)}</b> },
    { key: "st", title: "", sub: true, cell: (g) => (g.m ? <Chip tone="plus">есть в Billz</Chip> : <Chip tone="minus">нет в Billz</Chip>) },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div><Button type="button" variant="secondary" size="sm" className="rounded-full" aria-label={`Открыть ${dL(d)}, ${p} в продажах`} onClick={() => go("sales", { day: d, point: p })}>Открыть день в «Продажах»<ArrowRight /></Button></div>
      <div className="grid min-w-0 gap-4">
        <div className="min-w-0"><h3 className="mb-1 text-[14.5px] font-semibold">Billz · {p} · {dL(d)}</h3>
          <RowCards dense columns={bc} rows={B.map((b, j) => ({ ...b, k: String(j) }))} rowKey={(b) => b.k} empty="Чеков в Billz нет" /></div>
        <div className="min-w-0"><h3 className="mb-1 text-[14.5px] font-semibold">Касса · {p} · {dL(d)}</h3>
          <RowCards dense columns={gc} rows={G} rowKey={(g) => g.k} empty="Записей в Кассе нет" /></div>
      </div>
      <p className="text-[12.5px] text-muted-foreground">Чеки сопоставляются по номеру из Billz (для автозагрузки), иначе по одинаковой сумме. Красным — то, чему не нашлась пара.</p>
    </div>
  );
}

type Flat = ReturnType<typeof flatItems>[number] & { k: string };
type Prod = { n: string; sku: string; c?: string; q: number; s: number; pts: Record<string, number>; last: string; k: string };

function ItemsBody({ ch, reset }: { ch: BzCheck[]; reset: string }) {
  const phone = useIsPhone();
  const [view, setV] = useState<"list" | "prod">(iv.get), [qy, setQ] = useState("");
  const all = flatItems(ch), s = qy.trim().toLowerCase(), L = all.filter((x) => !s || (x.n + " " + x.sku).toLowerCase().includes(s));
  const prod = (() => {
    const m = new Map<string, Prod>();
    L.forEach((x) => { const k = x.sku || x.n; let o = m.get(k); if (!o) m.set(k, (o = { n: x.n, sku: x.sku, c: x.c, q: 0, s: 0, pts: {}, last: "", k })); o.q += x.q; o.s += x.sum; o.pts[x.p] = (o.pts[x.p] || 0) + x.q; if (!o.last || x.t > o.last) o.last = x.t; });
    return [...m.values()].sort((a, b) => b.q - a.q || b.s - a.s);
  })();
  const flat: Flat[] = L.slice().sort((a, b) => String(b.t).localeCompare(String(a.t))).map((x, j) => ({ ...x, k: String(j) }));
  const total = view === "prod" ? prod.length : flat.length;
  const pg = usePaging(total, "recon-items-" + view, -1, reset + qy);
  const pc: RowColumn<Prod>[] = [
    { key: "n", title: "Товар", main: true, cell: (o) => o.n },
    { key: "sku", title: "Артикул", sub: true, cell: (o) => o.sku },
    { key: "c", title: "Категория", cell: (o) => <span className="text-[12.5px] text-muted-foreground">{o.c}</span> },
    ...POINTS.map((p): RowColumn<Prod> => ({ key: "p" + p, title: p, align: "right", cell: (o) => (o.pts[p] ? fq(o.pts[p]) : dash) })),
    { key: "q", title: "Всего, шт", align: "right", cell: (o) => <b>{fq(o.q)}</b> },
    { key: "s", title: "Сумма", align: "right", cell: (o) => fmt(o.s) },
    { key: "l", title: "Последняя продажа", align: "right", cell: (o) => dtm(o.last) },
  ];
  const lc: RowColumn<Flat>[] = [
    { key: "t", title: "Когда", sub: true, cell: (x) => dtm(x.t) },
    { key: "p", title: "Точка", sub: true, cell: (x) => x.p },
    { key: "num", title: "Чек", cell: (x) => <>{String(x.num).slice(-3)}{isRet(x.type) && <span className="ml-1 text-minus">возврат</span>}</> },
    { key: "n", title: "Товар", main: true, cell: (x) => <>{x.n}<br /><span className="text-[12px] font-normal text-muted-foreground">{x.sku} · {x.c}</span></> },
    { key: "q", title: "Кол-во", align: "right", cell: (x) => fq(x.q) },
    { key: "s", title: "Сумма", align: "right", cell: (x) => fmt(x.sum) },
    { key: "sl", title: "Продавец", cell: (x) => <span className="text-[12.5px] text-muted-foreground">{x.seller || ""}</span> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2.5"><p className="text-[13px] font-semibold">{view === "prod" ? `${prod.length} ${pl(prod.length, "товар", "товара", "товаров")}` : `${flat.length} ${pl(flat.length, "строка", "строки", "строк")}`}</p>
      <p className="text-[12.5px] text-muted-foreground">{view === "prod" ? `${fq(L.reduce((a, x) => a + x.q, 0))} шт по товарам (линзы — в штуках линз)` : "Строки из чеков Billz за период."}</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Segments aria-label="Вид" items={[{ key: "list", label: "По чекам" }, { key: "prod", label: "По товарам" }]} value={view} onChange={(v) => { setV(v as "list" | "prod"); iv.set(v); }} />
        <Field label="Поиск" className="w-full sm:w-52"><input className={FIELD} placeholder="Товар или артикул" value={qy} onChange={(e) => setQ(e.target.value)} /></Field>
      </div>
      {view === "prod"
        ? <RowCards dense columns={ord(pc, "q", phone)} rows={prod.slice(pg.from, pg.to)} rowKey={(o) => o.k} empty="Нет продаж" />
        : <RowCards dense columns={ord(lc, "s", phone)} rows={flat.slice(pg.from, pg.to)} rowKey={(x) => x.k} empty="Нет продаж" />}
      {pg.bar}
    </div>
  );
}
