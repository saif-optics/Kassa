// «Отчёт по расчётному счёту»: остаток, поступления и списания со счёта по дням и месяцам (report/<день>: rsStart, rsEnd, bank[]).
// Раскладка: полоса плиток, «Движение по дням» + два узких столбика, «Списания по статьям» + «По дням» + «Средний день» и «Отчёт оптика».
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownToLine, ArrowUpFromLine, CalendarDays, FileSpreadsheet, TrendingUp, Wallet } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Card } from "@/components/Card";
import { Fold } from "@/components/Fold";
import { Segments } from "@/components/Segments";
import { Bento, Item } from "@/components/Grid";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { cn } from "@/lib/utils";
import { DUR, EASE, useReducedMotion } from "@/lib/motion";
import type { Data } from "@/lib/types";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import { Blk, SECTION, SPAN, VAL, VAL_HERO } from "./blocks";
import { DayReport } from "./DayReport";
import { CAT_NAMES, RP_MF, catOf, dShort, fmt, pl, repDocs, rsCalc, wdOf, type RsDay, type rsByMonth } from "./logic";

export const mn = (m: string) => RP_MF[+m.slice(5, 7) - 1];
const mn3 = (m: string) => mn(m).slice(0, 3);
/** «98,4 млн» от миллиона, иначе целое с пробелами */
const mln = (v: number) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(".", ",") + " млн" : fmt(v) + " сум");
const m1 = (v: number) => (v / 1e6).toFixed(1).replace(".", ",");
const fm1 = (v: number) => (Math.abs(v) >= 1e6 ? m1(v) + " млн" : fmt(v));
const dash = <span className="text-muted-foreground">—</span>;
// цвета статей — по номеру статьи, только через палитру темы
const CAT_COL = ["var(--chart-1)", "var(--chart-2)", "var(--chart-4)", "var(--minus)", "var(--chart-3)", "var(--chart-5)"];
const catCol = (c: string) => CAT_COL[Math.max(0, CAT_NAMES.indexOf(c)) % CAT_COL.length];

/** ширина области контента ≥ 1024 — включается раскладка с рядами фиксированной высоты */
function useWide(ref: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const upd = () => setW(el.clientWidth >= 1024);
    upd(); const ro = new ResizeObserver(upd); ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function Chart({ L }: { L: RsDay[] }) {
  const phone = useIsPhone(), reduce = useReducedMotion();
  const rows = L.filter((x) => x.e != null || x.out || x.in);
  if (rows.length < 2) {
    const x = rows[0];
    return (
      <div className="flex min-h-[120px] flex-col justify-start gap-2">
        <p className="text-[13px] text-muted-foreground">Для графика нужно хотя бы два дня с выпиской.</p>
        {x && <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-foreground/8 pt-2 text-[13.5px]">
          <b>{dShort(x.d)}</b>
          <span>поступило <b className="num text-plus">{x.in != null && x.in > 0.5 ? "+" + fmt(x.in) : "—"}</b></span>
          <span>списано <b className="num text-minus">{x.out ? "−" + fmt(x.out) : "—"}</b></span>
          <span>остаток <b className="num">{x.e != null ? fmt(x.e) : "—"}</b></span>
        </div>}
      </div>);
  }
  const data = rows.map((x) => ({ d: x.d.slice(8), full: dShort(x.d), in: x.in != null && x.in > 0 ? x.in : 0, out: -x.out, e: x.e }));
  return (
    <div className="h-[260px] min-h-[200px] w-full max-w-full @min-[1024px]/main:h-auto @min-[1024px]/main:flex-1" role="img" aria-label="Движение по счёту">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="14%">
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="d" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" interval="preserveStartEnd" minTickGap={phone ? 24 : 8} />
          <YAxis yAxisId="m" tickFormatter={(v) => (v < 0 ? "−" : "") + (Math.abs(v) >= 1e6 ? m1(Math.abs(v)) : fmt(Math.abs(v)))} width={phone ? 44 : 50} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
          <YAxis yAxisId="b" orientation="right" hide domain={[0, "dataMax"]} />
          <ReferenceLine yAxisId="m" y={0} stroke="var(--border)" />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} wrapperStyle={phone ? { maxWidth: "calc(100vw / var(--ui-z) - 32px)", zIndex: 10 } : undefined} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12.5 }}
            labelFormatter={(_, p) => (p?.[0]?.payload?.full as string) || ""} formatter={(v, n) => [fmt(Math.abs(+(v as number) || 0)) + " сум", n === "in" ? "Поступило" : n === "out" ? "Списано" : "Остаток вечером"]} />
          <Bar yAxisId="m" dataKey="in" fill="var(--plus)" radius={[6, 6, 0, 0]} maxBarSize={48} isAnimationActive={!reduce} animationDuration={800} animationEasing="ease-out" />
          <Bar yAxisId="m" dataKey="out" fill="var(--minus)" radius={[0, 0, 6, 6]} maxBarSize={44} isAnimationActive={!reduce} animationDuration={800} animationEasing="ease-out" />
          <Line yAxisId="b" dataKey="e" type="monotone" stroke="var(--warn)" strokeWidth={2.5} dot={false} connectNulls isAnimationActive={!reduce} animationDuration={1100} animationBegin={300} animationEasing="ease-out" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

const Legend = () => (
  <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-muted-foreground">
    {([["var(--plus)", "поступило"], ["var(--minus)", "списано"], ["var(--warn)", "остаток вечером"]] as const).map(([c, t]) => <span key={t} className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: c }} />{t}</span>)}
  </span>
);

/** столбики остатка на конец месяца: растут снизу, выбранный месяц ярче */
function EndBars({ ms, ends, m, pick }: { ms: string[]; ends: (number | null)[]; m: string; pick: (v: string) => void }) {
  const reduce = useReducedMotion(), mx = Math.max(1, ...ends.map((v) => v ?? 0));
  return (
    <div className="flex h-[200px] min-h-0 items-stretch gap-2 @min-[1024px]/main:h-auto @min-[1024px]/main:flex-1">
      {ms.map((x, i) => {
        const v = ends[i], on = m === "all" || m === x;
        return (
          <button key={x} type="button" aria-label={`${mn(x)}: остаток на конец ${v != null ? fmt(v) + " сум" : "не указан"}`} aria-pressed={m === x} onClick={() => pick(x)} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            <span className="num text-[13px] font-bold">{v != null ? m1(v) : "—"}</span>
            <div className="flex w-full min-w-0 flex-1 items-end justify-center"><motion.div className={cn("w-full max-w-14 rounded-t-xl bg-[linear-gradient(180deg,var(--brand-cyan),var(--brand))] transition-opacity group-hover:opacity-100", on ? "opacity-100" : "opacity-45")}
              initial={{ height: reduce ? `${((v ?? 0) / mx) * 100}%` : "0%" }} animate={{ height: `${((v ?? 0) / mx) * 100}%` }} transition={{ duration: DUR.slow, ease: EASE.expo, delay: 0.15 + i * 0.07 }} style={{ minHeight: v != null ? 4 : 0 }} /></div>
            <span className="text-xs text-muted-foreground">{mn3(x)}</span>
          </button>
        );
      })}
    </div>
  );
}

const CATG = "grid items-center gap-x-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase";
const SCROLL = "@min-[1024px]/main:min-h-0 @min-[1024px]/main:flex-1 @min-[1024px]/main:overflow-y-auto @min-[1024px]/main:[scrollbar-width:thin]";

// сетка строки дня по ширине самого блока: до 380 — две строки, от 380 — таблица, от 560 — с колонкой «Утром»
const DGRID = "grid-cols-2 gap-x-2 @min-[380px]/rd:grid-cols-[minmax(0,1.1fr)_repeat(3,minmax(0,1fr))] @min-[560px]/rd:grid-cols-[minmax(0,1.1fr)_repeat(4,minmax(0,1fr))]";

export function RsView({ d, BM, m, pick }: { d: Data; BM: ReturnType<typeof rsByMonth>; m: string; pick: (v: string) => void }) {
  const mu = useMutations(), reduce = useReducedMotion(), root = useRef<HTMLDivElement>(null), wide = useWide(root);
  const ms = BM.ms;
  const C = useMemo(() => rsCalc(d, m), [d, m]);
  const L = useMemo(() => C.days.slice().reverse(), [C]);
  const [df, setDf] = useState<"all" | "in" | "out">("all"); // фильтр списка дней: все, с поступлениями, со списаниями
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setOpen(null); }, [m, df]);
  const Lf = useMemo(() => (df === "in" ? L.filter((x) => x.in != null && x.in > 0.5) : df === "out" ? L.filter((x) => x.out) : L), [L, df]);
  const showDays = (v: "in" | "out") => { setDf(v); requestAnimationFrame(() => document.getElementById("rs-days")?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  let k = 0; const nx = () => Math.min(k++, 8); // сквозной номер посадки сверху вниз
  if (!ms.length) return <Card i={nx()} title="Выписок по счёту ещё нет"><p className="text-[13.5px] text-muted-foreground">Выписка Анор Банка загружается в базу — остатки и расходы со счёта появятся здесь.</p></Card>;
  const lbl = m === "all" ? "за всё время" : "за " + mn(m).toLowerCase(), per = m === "all" ? "все месяцы" : mn(m).toLowerCase();
  const cats = CAT_NAMES.filter((c) => C.cat[c]).sort((a, b) => C.cat[b] - C.cat[a]);
  const mx = Math.max(1, ...cats.map((c) => C.cat[c]));
  const catCols = `minmax(0,1fr) repeat(${ms.length + 1}, minmax(2.6rem, auto))`;
  const catTip = (c: string) => ms.filter((x) => BM.rows[x].cat[c]).map((x) => `${mn(x)} ${fmt(BM.rows[x].cat[c])}`).join(" · ");
  const totOut = ms.reduce((s, x) => s + BM.rows[x].out, 0);
  const nIn = C.days.filter((x) => x.in != null && x.in > 0.5).length, nOut = C.outDays, avgIn = nIn ? C.in / nIn : 0, avgOut = nOut ? C.out / nOut : 0;
  const setCat = async (day: string, idx: number, c: string) => {
    const R = repDocs(d)[day] || {}, bank = (R.bank || []).slice(), vis = bank.filter((b) => +(b.a as number)), it = vis[idx]; if (!it) return;
    bank[bank.indexOf(it)] = { ...it, c };
    try { await mu.putDoc("report", day, { ...R, date: day, bank, updatedAt: Date.now() }); } catch { toast.error("Не сохранилось — проверьте связь"); }
  };

  // раскрытый день: все списания со сменой статьи; назначение платежа — целиком
  const dayOpen = (x: RsDay) => !x.bank.length ? <p className="text-muted-foreground">Списаний в этот день не было.</p> : (
    <ul className="flex flex-col gap-2">
      {x.bank.map((b, i) => (
        <li key={i} className="flex flex-col gap-1.5 border-b border-border/60 pb-2 last:border-0 last:pb-0">
          <span className="min-w-0 break-words">{b.n}</span>
          <span className="flex items-center justify-between gap-3">
            <select aria-label="Статья расхода" value={catOf(b)} onChange={(e) => setCat(x.d, i, e.target.value)} onClick={(e) => e.stopPropagation()}
              className="h-8 min-w-0 max-w-[60%] rounded-lg border border-input bg-transparent px-2 text-[13px] dark:bg-input/30">{CAT_NAMES.map((c) => <option key={c}>{c}</option>)}</select>
            {b.c ? <span className="text-[12px] text-muted-foreground">вручную</span> : null}
            <b className="num">{fmt(+(b.a as number))}</b>
          </span>
        </li>))}
    </ul>);
  const dayRow = (x: RsDay) => {
    const o = open === x.d, inn = x.in != null && x.in > 0.5;
    return (
      <div key={x.d} className="border-t border-foreground/8 first:border-t-0">
        <button type="button" aria-expanded={o} onClick={() => setOpen(o ? null : x.d)}
          className={cn("w-full cursor-pointer items-center rounded-lg px-1 py-2 text-left text-[13.5px] outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40 @min-[380px]/rd:text-[14px]", "grid", DGRID, o && "bg-accent/40")}>
          <span className="order-1 font-bold whitespace-nowrap @min-[380px]/rd:order-none">{dShort(x.d)} <span className="ml-0.5 text-[12px] font-normal text-muted-foreground">{wdOf(x.d)}</span></span>
          <span className="num hidden text-right @min-[560px]/rd:block">{x.s != null ? fmt(x.s) : "—"}</span>
          <span className="num order-3 mt-0.5 text-left @min-[380px]/rd:order-none @min-[380px]/rd:mt-0 @min-[380px]/rd:text-right">{inn ? <span className="text-plus">+{fmt(x.in as number)}</span> : dash}</span>
          <span className="num order-4 mt-0.5 text-right @min-[380px]/rd:order-none @min-[380px]/rd:mt-0">{x.out ? <span className="text-minus">−{fmt(x.out)}</span> : dash}</span>
          <b className="num order-2 text-right @min-[380px]/rd:order-none">{x.e != null ? fmt(x.e) : "—"}</b>
          {x.bank.length > 0 && <span className="order-5 col-span-full hidden truncate text-[12px] text-muted-foreground @min-[380px]/rd:order-none @min-[380px]/rd:block">{x.bank.slice(0, 2).map((b) => b.n).join(", ")}{x.bank.length > 2 ? ` · ещё ${x.bank.length - 2}` : ""}</span>}
        </button>
        <AnimatePresence initial={false}>
          {o && <motion.div key="o" initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }} transition={{ duration: DUR.base, ease: EASE.out }} className="overflow-hidden">
            <div className="px-1 pb-3 text-[13.5px]">{dayOpen(x)}</div></motion.div>}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <div ref={root} className="flex flex-col gap-3.5 @min-[640px]/main:gap-4">
      <Bento>
        <Item c="col-span-2 @min-[640px]/main:col-span-6 @min-[1024px]/main:col-span-4"><Tile i={nx()} hero icon={Wallet}>
          <TileLabel>{"Остаток на " + (C.endD ? dShort(C.endD) : "конец")}</TileLabel>
          <TileBody>{C.end != null ? <TileValue count={C.end} className={VAL_HERO} /> : <TileValue className="text-base font-semibold tracking-normal @min-[640px]/main:text-base">нет данных в выписке</TileValue>}<TileSub>по последней выписке</TileSub></TileBody>
        </Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} to={() => showDays("in")} label="дни с поступлениями" icon={ArrowDownToLine} tone="plus" glow="plus">
          <TileLabel>{"Поступило " + lbl}</TileLabel>
          <TileBody><TileValue className={cn("text-plus", VAL)}>{"+" + mln(C.in)}</TileValue><TileSub><Chip tone="plus" className="h-auto min-w-0 shrink whitespace-normal py-0.5 leading-tight">терминал · Payme · перечисления</Chip></TileSub></TileBody>
        </Tile></Item>
        <Item c="col-span-1 @min-[640px]/main:col-span-3"><Tile i={nx()} to={() => showDays("out")} label="дни со списаниями" icon={ArrowUpFromLine} tone="minus" glow="minus">
          <TileLabel>{"Списано " + lbl}</TileLabel>
          <TileBody><TileValue className={VAL}>{"−" + mln(C.out)}</TileValue><TileSub>{`${C.outDays} ${pl(C.outDays, "день", "дня", "дней")} со списаниями`}</TileSub></TileBody>
        </Tile></Item>
        <Item c="col-span-2 @min-[640px]/main:col-span-6 @min-[1024px]/main:col-span-2"><Tile i={nx()} icon={CalendarDays} tone="muted">
          <TileLabel>{"На " + (C.startD ? dShort(C.startD) : "начало")}</TileLabel>
          <TileBody>{C.start != null ? <TileValue className={VAL}>{m1(C.start)}<span className="@min-[1024px]/main:@max-[1399px]/main:hidden"> млн</span></TileValue> : <TileValue>—</TileValue>}
            <TileSub><span className="hidden @min-[1024px]/main:@max-[1399px]/main:inline">млн сум · утром</span><span className="@min-[1024px]/main:@max-[1399px]/main:hidden">утро первого дня</span></TileSub></TileBody>
        </Tile></Item>
      </Bento>

      <div className={SECTION}>
        <div className={SPAN.move}><Card i={nx()} title={"Движение по дням · " + per} action={<span className="@max-[1023px]/main:hidden"><Legend /></span>}>
          <div className="@min-[1024px]/main:hidden"><Legend /></div>
          <Chart L={C.days} />
        </Card></div>
        <div className={SPAN.rest}><Blk i={nx()} title="Остаток на конец месяца" sub="млн сум">
          <EndBars ms={ms} ends={ms.map((x) => BM.rows[x].end)} m={m} pick={pick} />
        </Blk></div>
        <div className={SPAN.rest}><Blk i={nx()} title="По месяцам" sub="поступило · списано · остаток начало → конец, млн">
          <div className={cn("flex flex-col", SCROLL)}>
            {ms.map((x) => (
              <button key={x} type="button" aria-pressed={m === x} onClick={() => pick(x)} className={cn("grid min-h-[52px] grid-cols-[2.4rem_1fr_1fr] content-center items-center gap-x-1 rounded-lg border-t border-foreground/8 px-0.5 text-left text-[13px] outline-none first:border-t-0 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40", m === x && "bg-accent/40")}>
                <b>{mn3(x)}</b><span className="num text-right text-plus">+{m1(BM.rows[x].in)}</span><span className="num text-right text-minus">−{m1(BM.rows[x].out)}</span>
                <span className="num col-span-3 truncate text-[11.5px] text-muted-foreground">{BM.rows[x].start != null ? m1(BM.rows[x].start as number) : "—"} → {BM.rows[x].end != null ? m1(BM.rows[x].end as number) : "—"}</span>
              </button>))}
          </div>
          <p className="mt-auto flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 text-[13px] text-muted-foreground"><span className="min-w-0">итого списано</span><b className="num whitespace-nowrap text-foreground">{m1(totOut)} млн</b></p>
        </Blk></div>
      </div>

      <div className={SECTION}>
        <div className={SPAN.cats}><Card i={nx()} title="Списания по статьям" note={m === "all" ? "млн сум" : per}>
          {m === "all" && <div className={CATG} style={{ gridTemplateColumns: catCols }}><span>Статья</span>{ms.map((x) => <span key={x} className="text-right">{mn3(x)}</span>)}<span className="text-right">Итого</span></div>}
          <Fold id="rs-cats" rows={cats} limit={wide ? 99 : 6} className={SCROLL}>
            {(shown) => m === "all" ? <ul className="flex flex-col">{shown.map((c) => (
              <li key={c} className={cn(CATG, "border-t border-foreground/8 py-2 text-[13px] font-normal tracking-normal text-foreground normal-case first:border-t-0")} style={{ gridTemplateColumns: catCols }}>
                <span className="flex min-w-0 items-center gap-1.5"><i className="size-2 shrink-0 rounded-full" style={{ background: catCol(c) }} /><span className="truncate">{c}</span></span>
                {ms.map((x) => <span key={x} className="num text-right">{BM.rows[x].cat[c] ? m1(BM.rows[x].cat[c]) : <span className="text-muted-foreground">—</span>}</span>)}
                <b className="num text-right">{m1(C.cat[c])}</b>
              </li>))}</ul>
              : <ul className="flex flex-col">{shown.map((c) => { const oth = ms.filter((x) => x !== m && BM.rows[x].cat[c]); return (
              <li key={c} title={catTip(c)} className="flex flex-col gap-1 border-t border-foreground/8 py-2 text-[14.5px] first:border-t-0 first:pt-0">
                <span className="flex items-baseline justify-between gap-3"><span className="flex min-w-0 items-center gap-2"><i className="size-2 shrink-0 rounded-full" style={{ background: catCol(c) }} /><span className="truncate">{c}</span></span><b className="num shrink-0">{fmt(C.cat[c])}</b></span>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted"><motion.i className="block h-full rounded-full" style={{ background: catCol(c) }} initial={{ width: reduce ? `${(C.cat[c] / mx) * 100}%` : 0 }} animate={{ width: `${(C.cat[c] / mx) * 100}%` }} transition={{ duration: DUR.slow, ease: EASE.expo }} /></span>
                {oth.length > 0 && <span className="num truncate text-[12px] text-muted-foreground">{oth.map((x) => `${mn3(x).toLowerCase()} ${m1(BM.rows[x].cat[c])}`).join(" · ")}</span>}
              </li>); })}</ul>}
          </Fold>
          {!cats.length && <p className="text-[13.5px] text-muted-foreground">Списаний за период нет.</p>}
          {m === "all"
            ? <div className={cn(CATG, "mt-auto border-t border-foreground/8 pt-2 text-[13px] font-bold tracking-normal text-foreground normal-case")} style={{ gridTemplateColumns: catCols }}><span>Итого</span>{ms.map((x) => <span key={x} className="num text-right">{m1(BM.rows[x].out)}</span>)}<span className="num text-right">{m1(C.out)}</span></div>
            : <p className="mt-auto flex items-baseline justify-between gap-3 border-t border-foreground/8 pt-2 text-[16px] font-bold">Итого списано<span className="num">{fmt(C.out)}</span></p>}
        </Card></div>

        <div id="rs-days" className={cn("scroll-mt-4", SPAN.days)}><Card i={nx()} title="По дням" action={<span className="block max-w-[calc(100vw/var(--ui-z)-10rem)] sm:max-w-none"><Segments aria-label="Какие дни показывать" size="sm" items={[{ key: "all", label: "Все" }, { key: "in", label: "Поступления" }, { key: "out", label: "Списания" }]} value={df} onChange={(v) => setDf(v as "all" | "in" | "out")} /></span>}>
          <div className="@container/rd flex min-h-0 flex-1 flex-col gap-1">
            <div className={cn("hidden px-1 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase @min-[380px]/rd:grid", DGRID)}>
              <span>День</span><span className="hidden text-right @min-[560px]/rd:block">Утром</span><span className="text-right">Поступило</span><span className="text-right">Списано</span><span className="text-right">Вечером</span>
            </div>
            {Lf.length ? <Fold id="rs-days" rows={Lf} limit={wide ? 9999 : 8} className={SCROLL}>{(shown) => <div>{shown.map(dayRow)}</div>}</Fold>
              : <p className="py-6 text-center text-[13.5px] text-muted-foreground">Нет выписок за период</p>}
          </div>
        </Card></div>

        <div className={SPAN.avg}><Tile i={nx()} glow="brand" icon={TrendingUp} tone="brand">
          <TileLabel>Средний день</TileLabel>
          <div className="flex min-w-0 flex-col gap-3">
            <div>{nIn ? <TileValue className={VAL}>{"+" + mln(avgIn)}</TileValue> : <TileValue>—</TileValue>}
              <TileSub>{nIn ? `в день с поступлениями · ${nIn} ${pl(nIn, "день", "дня", "дней")}` : "поступлений нет"}</TileSub></div>
            <div>{nOut ? <TileValue className={cn(VAL, "text-[24px]")}>{"−" + mln(avgOut)}</TileValue> : <TileValue className="text-[24px]">—</TileValue>}
              <TileSub>{nOut ? `в день со списаниями · ${nOut} ${pl(nOut, "день", "дня", "дней")}` : "списаний нет"}</TileSub></div>
          </div>
        </Tile></div>
        <div className={SPAN.optic}><Tile i={nx()} icon={FileSpreadsheet} tone="info">
          <TileLabel className="text-[16px] tracking-normal text-foreground normal-case">«Отчёт оптика» · Excel</TileLabel>
          <DayReport d={d} />
        </Tile></div>
      </div>
    </div>
  );
}
