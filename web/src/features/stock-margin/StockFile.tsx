// «Склад из файла» (открывается из «Остатков Billz» кнопкой «Открыть»): остатки по местам, группы, товары и загрузка файла склада в коллекцию stock; нижние таблицы свёрнуты.
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FilterBar } from "@/components/FilterSheet";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { Bento, Item } from "@/components/Grid";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { go } from "@/lib/go";
import type { Tone } from "@/components/TileDeco";
import { Package, ShoppingBag, Tag, Upload, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import type { BItem, Ctx } from "../analytics/cost";
import { dShort, fmt, pctF, today } from "../analytics/util";
import { Field, FIELD } from "../report/ui";
import { SECTION, VAL, VAL_HERO } from "../report/blocks";
import { pointColor } from "../analytics/base";
import { Box } from "../stock-billz/parts";
import { CELL, SCROLL } from "../stock-billz/BzStockView";
import { phoneFirst } from "../stock/cols";
import { Fold } from "@/components/Fold";
import { mergeStock, parseSheet, stockSearch, stockView } from "./logic";
import { RECON_PTS, allRecon, ovOf, ptFrom } from "./pointRecon";

const SHOW = 50, MORE = 100;
type Pending = { items: BItem[]; raw: number; file: string; sheet: string };
// раскладка как у «Остатков» (шаблон 3–4): слева «Все товары» на всю высоту, справа «По местам», «Откуда остатки» и «Загрузить склад»;
// 1024–1399 — «Все товары» на всю ширину, три малых блока рядом под ними (по три ряда: в «По местам» у каждого места вторая строка); уже 1024 — столбиком
const SPF = {
  tb: "@min-[1024px]/main:col-span-12 @min-[1024px]/main:col-start-1 @min-[1024px]/main:row-start-1 @min-[1024px]/main:row-span-4 @min-[1400px]/main:col-span-8 @min-[1400px]/main:row-span-7",
  pl: "@min-[1024px]/main:col-span-4 @min-[1024px]/main:col-start-1 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-3 @min-[1400px]/main:col-start-9 @min-[1400px]/main:row-start-1",
  src: "@min-[1024px]/main:col-span-4 @min-[1024px]/main:col-start-5 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-3 @min-[1400px]/main:col-start-9 @min-[1400px]/main:row-start-4 @min-[1400px]/main:row-span-2",
  imp: "@min-[1024px]/main:col-span-4 @min-[1024px]/main:col-start-9 @min-[1024px]/main:row-start-5 @min-[1024px]/main:row-span-3 @min-[1400px]/main:col-start-9 @min-[1400px]/main:row-start-6 @min-[1400px]/main:row-span-2",
} as const;
const dim = <span className="text-muted-foreground">—</span>;
const money = (a?: number) => (+(a || 0) ? fmt(a as number) : "—");
// нижние таблицы свёрнуты (Fold, закрыто по умолчанию), в заголовке — число строк
const fold = <T,>(id: string, rows: T[], body: (r: T[]) => React.ReactNode) => <Fold id={id} rows={rows} limit={0}>{(sh) => (sh.length ? body(sh) : null)}</Fold>;
const nT = (t: string, n: number) => `${t} · ${n}`;

/** pick — сюда кладётся функция «выбрать файл»: её вызывает кнопка в шапке раздела */
export function StockFile({ c, pick, head, place0 = "all" }: { c: Ctx; pick: React.MutableRefObject<(() => void) | null>; head: (extra?: React.ReactNode) => React.ReactNode; place0?: string }) {
  const phone = useIsPhone();
  const mu = useMutations();
  const [place, setPlace] = useState(place0), [q, setQ] = useState(""), [lim, setLim] = useState(SHOW);
  const [pend, setPend] = useState<Pending | null>(null), [date, setDate] = useState(today()), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean }>({ t: "" });
  const file = useRef<HTMLInputElement>(null);
  const has = c.stockItems.length > 0;
  const pl0 = place !== "all" && has && !c.stockItems.some((i) => (i.pt || "Без места") === place) ? "all" : place;
  const v = useMemo(() => (has ? stockView(c, pl0) : null), [c, pl0, has]);
  const rcs = useMemo(() => allRecon(c, ovOf(c)), [c]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const X = await import("xlsx"), wb = X.read(await f.arrayBuffer(), { type: "array" });
      let best: { items: BItem[]; err?: string; sheet: string } | null = null;
      wb.SheetNames.forEach((n) => { const r = parseSheet(X as never, wb.Sheets[n], { zero: true }); if (!best || r.items.length > best.items.length) best = Object.assign(r, { sheet: n }); });
      const b = best as { items: BItem[]; err?: string; sheet: string } | null;
      if (!b || !b.items.length) { setMsg({ t: b && b.err ? b.err : "В файле не нашлось товаров.", bad: true }); setPend(null); return; }
      setPend({ items: mergeStock(b.items), raw: b.items.length, file: f.name, sheet: b.sheet }); setMsg({ t: "" });
    } catch { setMsg({ t: "Не удалось прочитать файл. Сохраните его как .xlsx и попробуйте снова.", bad: true }); }
  };
  const save = async () => {
    if (!pend) return; setBusy(true);
    const up = Date.now(), N = 400, parts = Math.ceil(pend.items.length / N), ids: string[] = [];
    try {
      for (let i = 0; i < parts; i++) { const id = "p" + i; ids.push(id); await mu.putDoc("stock", id, { part: i, parts, file: pend.file, date: date || today(), uploadedAt: up, total: pend.items.length, items: pend.items.slice(i * N, (i + 1) * N) }); }
      for (const o of c.stockParts) if (!ids.includes(o.id)) { try { await mu.delDoc("stock", o.id); } catch { /* старая часть не критична */ } }
      setMsg({ t: `Склад сохранён: ${fmt(pend.items.length)} позиций.` }); setPend(null); toast.success("Склад сохранён");
    } catch { setMsg({ t: "Не удалось сохранить склад. Попробуйте ещё раз.", bad: true }); } finally { setBusy(false); }
  };

  pick.current = () => file.current?.click();
  let k = 0; const nx = () => Math.min(k++, 8); // сквозной номер посадки сверху вниз

  const pendCols: RowColumn<BItem>[] = [
    { key: "n", title: "Модель / наименование", main: true, cell: (i) => i.m || i.n || i.s },
    { key: "g", title: "Группа", sub: true, cell: (i) => i.g || i.c || null },
    { key: "q", title: "Кол-во", align: "right", cell: (i) => fmt(+i.q || 0) },
    { key: "s", title: "Артикул", cell: (i) => i.s || "—" },
    { key: "cp", title: "Цена покупки", align: "right", cell: (i) => money(i.cp) },
    { key: "p", title: "Цена продажи", align: "right", cell: (i) => money(i.p) },
  ];
  // блок «Загрузить склад»: дата и выбор файла; пояснение — в значке i, образец первых строк — отдельным блоком ниже
  const importBox = (cls: string) => (
    <div className={cn(CELL, cls)}><Box i={nx()} title="Загрузить склад" sub="Excel или CSV" info="Например, выгрузка из Billz: модель или артикул, наименование, группа или категория, количество, цена покупки, цена продажи. Столбцы найдутся по названиям. Если есть столбец «Место» (склад или точка), остатки разделятся по местам. Новая загрузка заменяет предыдущую.">
      <div className={cn("flex min-h-0 flex-1 flex-col justify-between gap-3", SCROLL)}>
        <Field label="Дата остатков" className="w-full"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <input ref={file} type="file" hidden accept=".xlsx,.xls,.xlsm,.csv" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <Button variant="secondary" size="lg" className="w-full rounded-full" onClick={() => file.current?.click()}><Upload />Выбрать файл</Button>
        {msg.t && <p role="status" className={cn("text-[13px] leading-snug", msg.bad ? "text-minus" : "text-plus")}>{msg.t}</p>}
      </div>
    </Box></div>
  );
  const pendBox = pend && (
    <Box i={nx()} title="Файл к загрузке" sub={`«${pend.file}», лист «${pend.sheet}»`} info="Проверьте первые строки. «Сохранить склад» заменит предыдущую загрузку.">
      <p className="text-[13px] text-muted-foreground"><b className="text-foreground">{fmt(pend.items.length)} позиций, {fmt(pend.items.reduce((a, i) => a + (+i.q || 0), 0))} шт</b>{pend.raw > pend.items.length ? ` (${fmt(pend.raw)} строк, повторы по точкам сложены)` : ""}. Цена покупки есть у {fmt(pend.items.filter((i) => +(i.cp || 0) > 0).length)} позиций. Первые 6:</p>
      <RowCards columns={phoneFirst(pendCols, "q", phone)} rows={pend.items.slice(0, 6)} rowKey={(i) => String(i.k)} dense />
      <div className="flex gap-2"><Button onClick={save} disabled={busy}>Сохранить склад</Button><Button variant="secondary" onClick={() => { setPend(null); setMsg({ t: "" }); }}>Отмена</Button></div>
    </Box>
  );

  if (!v) return (
    <>
      {head()}
      <div className={SECTION}>
        <div className="min-h-0 min-w-0 @min-[1024px]/main:col-span-8 @min-[1024px]/main:row-span-2"><Box i={nx()} title="Склад ещё не загружен"><p className="text-[13.5px] text-muted-foreground">Загрузите Excel или отправьте файл Claude в чат.</p></Box></div>
        {importBox("@min-[1024px]/main:col-span-4 @min-[1024px]/main:row-span-2")}
      </div>
      {pendBox}
    </>
  );
  const list = stockSearch(v.sorted, q), showPt = pl0 === "all", shown = list.slice(0, lim).map((it, i) => ({ it, i }));
  const sc = v.pr.reduce((a, o) => a + o.c, 0), sv = v.pr.reduce((a, o) => a + o.v, 0);
  const catSum = (cat?: string) => v.all.filter((i) => !cat || (i.c || "Без категории") === cat).reduce((a, i) => a + (+i.q || 0) * (+(i.p || 0)), 0);
  const fc = q ? 1 : 0;

  type PR = (typeof v.pr)[number]; type GR = (typeof v.groups)[number];
  const catCols: RowColumn<string>[] = [
    { key: "c", title: "Категория", main: true, cell: (cat) => cat },
    ...v.places.map((p): RowColumn<string> => ({ key: "p" + p, title: p + ", шт", align: "right", cell: (cat) => { const x = v.cell(cat, p); return x ? fmt(x) : dim; } })),
    { key: "tot", title: "Всего, шт", align: "right", cell: (cat) => <b>{fmt(v.cell(cat))}</b> },
    { key: "sum", title: "Сумма продажи", align: "right", cell: (cat) => fmt(catSum(cat)) },
  ];
  const grCols: RowColumn<GR>[] = [
    { key: "k", title: "Группа", main: true, cell: (o) => o.k },
    { key: "n", title: "Позиций", sub: true, align: "right", cell: (o) => fmt(o.n) + " поз." },
    { key: "q", title: "Штук", align: "right", cell: (o) => <b>{fmt(o.q)}</b> },
    { key: "vc", title: "Сумма закупки", align: "right", cell: (o) => fmt(o.vc) },
    { key: "vp", title: "Сумма продажи", align: "right", cell: (o) => fmt(o.vp) },
    { key: "mg", title: "Маржа в цене", align: "right", cell: (o) => (o.vp && o.vc ? pctF((o.vp - o.vc) / o.vp) : "—") },
    { key: "s", title: v.fromT, align: "right", cell: (o) => (o.s ? fmt(o.s) : dim) },
  ];
  type IR = { it: BItem; i: number };
  const itCols: RowColumn<IR>[] = [
    { key: "n", title: "Модель / наименование", main: true, cell: ({ it }) => <>{[it.m || it.n || it.s, it.col].filter(Boolean).join(" · ")}{it.note && <small className="block text-[12px] font-normal text-muted-foreground">{it.note}</small>}</> },
    { key: "g", title: "Группа", sub: true, cell: ({ it }) => it.g || it.c || null },
    ...(showPt ? [{ key: "pt", title: "Место", sub: true, cell: ({ it }: IR) => it.pt || null } as RowColumn<IR>] : []),
    { key: "s", title: "Артикул", cell: ({ it }) => <span className="text-[12px] text-muted-foreground">{it.s && it.s !== it.m ? it.s : "—"}</span> },
    { key: "q", title: "Кол-во по файлу", align: "right", cell: ({ it }) => fmt(+it.q || 0) },
    { key: "sd", title: v.fromT, align: "right", cell: ({ it }) => { const x = v.sold.get(it) || 0; return x ? <b>{fmt(x)}</b> : dim; } },
    { key: "now", title: "≈ Сейчас", align: "right", cell: ({ it }) => { const x = (+it.q || 0) - (v.sold.get(it) || 0); return <b className={x < 0 ? "text-minus" : undefined}>{fmt(x)}</b>; } },
    { key: "cp", title: "Цена покупки", align: "right", cell: ({ it }) => money(it.cp) },
    { key: "p", title: "Цена продажи", align: "right", cell: ({ it }) => money(it.p) },
    { key: "mg", title: "Маржа в цене", align: "right", cell: ({ it }) => (+(it.cp || 0) && +(it.p || 0) ? pctF(((it.p as number) - (it.cp as number)) / (it.p as number)) : "—") },
  ];
  const TI: [LucideIcon, Tone, Tone | undefined][] = [[Package, "brand", undefined], [Wallet, "brand", "brand"], [Tag, "info", "info"], [ShoppingBag, "warn", undefined]];

  const placeSeg = <Segments aria-label="Место" items={[{ key: "all", label: "Все места" }, ...v.places.map((p) => ({ key: p, label: p }))]} value={pl0} onChange={(p) => { setPlace(p); setLim(SHOW); }} />;
  return (
    <>
      {head(placeSeg)}
      <Bento>
        {v.cards.map((cd, i) => {
          const [Ic, tn, gl] = TI[i] || TI[0];
          return <Item key={cd.label} c="col-span-2 @min-[640px]/main:col-span-3"><Tile i={nx()} hero={i === 0} icon={Ic} tone={tn} glow={gl}><TileLabel>{cd.label}</TileLabel>
            <TileBody><TileValue className={i === 0 ? VAL_HERO : VAL}>{cd.v}</TileValue><TileSub>{cd.d}</TileSub></TileBody></Tile></Item>;
        })}
      </Bento>

      <div className={SECTION}>
        <div className={cn(CELL, SPF.pl)}><Box i={nx()} title="По местам" sub="нажмите место, чтобы отфильтровать" info="Склад и каждая точка отдельно: штук, позиций, сумма закупки и продажи. Нажмите место, чтобы видеть только его товары." action={<span className="text-[11.5px] text-muted-foreground">штук · сумма продажи</span>}>
          <div className={cn("flex min-h-0 flex-1 flex-col justify-start gap-1", SCROLL)}>
            {v.pr.map((o: PR) => {
              const on = pl0 === o.p;
              return (
                <button key={o.p} type="button" aria-pressed={on} onClick={() => { setPlace(on ? "all" : o.p); setLim(SHOW); }}
                  className={cn("grid min-h-[26px] shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2.5 gap-y-0.5 rounded-xl border-t border-foreground/8 bg-transparent px-1.5 py-1.5 text-left text-[13.5px] outline-none transition-colors first:border-t-0 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40", on && "bg-primary/10")}>
                  <span className="flex min-w-0 items-baseline gap-1.5"><i className="size-2 shrink-0 self-center rounded-full" style={{ background: pointColor(v.places, o.p) }} /><b className="truncate">{o.p}</b><span className="shrink-0 text-[12px] text-muted-foreground">{fmt(o.pos)} поз.</span></span>
                  <b className="num text-right">{fmt(o.n)}</b>
                  <span className="num min-w-[4.2rem] text-right text-muted-foreground">{fmt(o.v)}</span>
                  <span className="num col-span-3 flex flex-wrap gap-x-3 gap-y-0 pl-3.5 text-[12px] leading-snug text-muted-foreground">
                    <span>Источник: {o.src || "—"}</span><span>Доля: {pctF(v.QA ? o.n / v.QA : 0)}</span><span>Закупка: {fmt(o.c)}</span><span>Наценка: {pctF(o.mk)}</span><span>Продано с {dShort(v.from)}: {o.s ? fmt(o.s) : "—"}</span>
                  </span>
                </button>);
            })}
          </div>
          <p className="num border-t border-foreground/8 pt-1.5 text-[12.5px] font-semibold">Итого {fmt(v.QA)} шт · закупка {fmt(sc)} · продажа {fmt(sv)} · наценка {pctF(sc ? (sv - sc) / sc : null)}</p>
        </Box></div>

        <div className={cn(CELL, SPF.tb)}><Box i={nx()} title={`Все товары · ${fmt(list.length)} из ${fmt(v.items.length)}`} sub={`Сначала те, что продавались с ${dShort(v.from)}`} info={`Сначала — те, что продавались с ${dShort(v.from)}. «≈ Сейчас» — остаток по файлу минус продажи после даты файла.`}>
          <FilterBar summary={q ? "Поиск: " + q : "Без поиска"} count={fc}>
            <Field label="Поиск" className="sm:w-64"><input className={FIELD} placeholder="Модель, артикул, группа" value={q} onChange={(e) => { setQ(e.target.value); setLim(SHOW); }} /></Field>
          </FilterBar>
          <div className={SCROLL}>
            <RowCards columns={phoneFirst(itCols, "now", phone)} rows={shown} rowKey={(r) => String(r.i)} empty="Ничего не найдено" dense />
            {list.length > lim && <div className="py-2 text-center"><Button variant="secondary" onClick={() => setLim((x) => x + MORE)}>Показать ещё</Button></div>}
          </div>
          {list.length > 0 && <p className="mt-auto border-t border-foreground/8 pt-2 text-[13.5px] font-semibold">Показано {fmt(shown.length)} из {fmt(list.length)}</p>}
        </Box></div>

        <div className={cn(CELL, SPF.src)}><Box i={nx()} title="Откуда остатки" sub={`${fmt(c.stockItems.length)} позиций`} info={`Остатки взяты из файла как есть. Продажи после этих дат в файле не вычтены, поэтому рядом показано, сколько продано с ${dShort(v.from)}, и примерный остаток сейчас. После инвентаризации загрузите точные остатки.`}>
          <p className="text-[12.5px] leading-snug text-muted-foreground">Продажи после даты файла в остатки не вычтены: рядом показано, сколько продано с {dShort(v.from)}.</p>
          <p className={cn("text-[13px] leading-snug", SCROLL)}>{v.places.map((p, i) => <span key={p}>{i ? "; " : ""}<b>{p}</b>{v.src[p] ? ` — ${v.src[p]}` : ""}</span>)}</p>
        </Box></div>


        {importBox(SPF.imp)}
      </div>

      <Box i={nx()} title={nT("Остатки по точкам", v.places.length)} sub="продажи Кассы против склада точки" info="Каждая продажа точки списывается с позиции склада этой же точки. Подробности и подтверждение сомнительных подборов — в разделе «Сверка». Точки без настройки пока не сверяются.">
          {fold("sf-pts", v.places, (pls) => <div className={cn("flex flex-col gap-1")}>
            {pls.map((p) => {
              const r = rcs.find((x) => x.pt === p), on = !!r && RECON_PTS.includes(p);
              const q = v.all.filter((i) => (i.pt || "Без места") === p).reduce((a, i) => a + (+i.q || 0), 0);
              const chip = !r ? <Chip tone="muted">сверка не настроена</Chip> : r.status === "ok" ? <Chip tone="plus">сходится</Chip> : r.status === "warn" ? <Chip tone="warn">{"сомнительных: " + r.yellow}</Chip> : r.status === "err" ? <Chip tone="minus">{"несостыковок: " + r.red}</Chip> : <Chip tone="muted">продаж нет</Chip>;
              const body = (
                <>
                  <span className="flex min-w-0 items-center gap-1.5"><i className="size-2 shrink-0 rounded-full" style={{ background: pointColor(v.places, p) }} /><b className="truncate">{p}</b></span>
                  {chip}
                  <span className={cn("num col-span-2 flex flex-wrap gap-x-3 pl-3.5 text-[12px] leading-snug", !r && "opacity-60")}>
                    <span>Загружено: {fmt(r ? r.loaded : q)}</span>{r && <><span>Продано с {dShort(ptFrom(c.stockMeta, p))}: {fmt(r.sold)}</span><span>Осталось: <b className={r.left < 0 ? "text-minus" : undefined}>{fmt(r.left)}</b></span></>}
                  </span>
                </>);
              const cls = "grid min-h-[26px] shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 rounded-xl border-t border-foreground/8 px-1.5 py-1.5 text-left text-[13.5px] first:border-t-0";
              return on
                ? <button key={p} type="button" aria-label={`Открыть сверку: ${p}`} onClick={() => go("recon")} className={cn(cls, "bg-transparent outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-primary/40")}>{body}</button>
                : <div key={p} className={cls}>{body}</div>;
            })}
          </div>)}
        </Box>
      {pendBox}
      <Box i={nx()} title={nT("Категории по местам", v.cats.length)} sub="штуки">
        {fold("sf-cats", v.cats, (rows) => <RowCards columns={phoneFirst(catCols, "tot", phone)} rows={rows} rowKey={(x) => x} dense
          footer={<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-semibold"><span>Итого</span><span className="num">{fmt(v.QA)} шт · продажа {fmt(catSum())}</span></div>} />)}
      </Box>
      <Box i={nx()} title={"По группам" + (pl0 === "all" ? "" : " · " + pl0)} sub={`${fmt(v.groups.length)} групп`}>
        {fold("sf-groups", v.groups, (rows) => <RowCards columns={phoneFirst(grCols, "q", phone)} rows={rows} rowKey={(o) => o.k} dense
          footer={<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-semibold"><span>Итого</span><span className="num">{fmt(v.items.length)} поз. · {fmt(v.Q)} шт · закупка {fmt(v.vC)} · продажа {fmt(v.vP)} · маржа {v.vP && v.vC ? pctF((v.vP - v.vC) / v.vP) : "—"}</span></div>} />)}
      </Box>
    </>
  );
}
