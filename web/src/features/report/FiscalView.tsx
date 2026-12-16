// «Фискальные модули»: гросс нал и безнал по кассам точек за день и за всё время (fiscal/<день>, settings/fiscal).
// Пока ни один модуль не включён — раздел «в подготовке», цифры не считаются.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Clock } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/Card";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { Tile, TileLabel, TileSub, TileValue } from "@/components/Tile";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useFillGrid } from "@/lib/fillgrid";
import type { Data } from "@/lib/types";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import { pointColor } from "@/features/analytics/base";
import { DayChips } from "./parts";
import { FIELD, Pill, usePaging, type Tone } from "./ui";
import { MN, dLong, dShort, fiscalDayList, fmAnyOn, fmCfg, fmDay, fmDays, fmDayStat, fmGross, fmIsOn, fmKassa, fmMod, fmMonth, fmNum, fmt, pl, todayTash, wdOf, type FmDay, type FmMod } from "./logic";

export interface FmState { m: string; d: string; open: string | null; edit: "day" | "mod" | null }

export function PrepBanner({ d }: { d: Data }) {
  if (fmAnyOn(d)) return null;
  return (
    <div className="glass flex items-start gap-3 rounded-[24px] p-4 sm:p-[18px]"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-warn-soft text-warn"><Clock className="size-5" /></span>
      <div className="flex flex-col"><b>Раздел в подготовке</b><span className="text-[13px] text-muted-foreground">Фискальные модули пока не подключены, цифры не считаются. Когда подключим выгрузку из Rahmat, модуль точки включается в карточке → «Данные модуля» → «Модуль работает».</span></div></div>
  );
}

export function FiscalView({ d, F, setF }: { d: Data; F: FmState; setF: (f: Partial<FmState>) => void }) {
  const T = todayTash(), P = d.points, mu = useMutations(), phone = useIsPhone();
  const GM = useFillGrid<HTMLDivElement>(3, 220, 14, 3), GT = useFillGrid<HTMLDivElement>(4, 220, 14, 4), GP = useFillGrid<HTMLDivElement>(P.length, 220, 12, 4);
  const all = useMemo(() => fiscalDayList(d, T), [d, T]);
  const ms = useMemo(() => [...new Set(all.map((x) => x.slice(0, 7)).concat([T.slice(0, 7)]))].sort(), [all, T]);
  const m = ms.includes(F.m) ? F.m : ms[ms.length - 1], md = all.filter((x) => x.startsWith(m)), days = fmDays(d);
  const day = md.includes(F.d) ? F.d : ((md.filter((x) => days[x]).pop()) || md[md.length - 1] || T);
  const dayT = { c: 0, n: 0 }, totT = { c: 0, n: 0 };
  P.forEach((p) => { const x = fmDay(d, day, p); if (x) { dayT.c += x.c; dayT.n += x.n; } const g = fmGross(d, p, day); totT.c += g.c; totT.n += g.n; });
  const on = P.filter((p) => fmIsOn(d, p)).length;
  const mT = useMemo(() => fmMonth(d, m, undefined, T), [d, m, T]);
  const mP = useMemo(() => Object.fromEntries(P.map((p) => [p, fmMonth(d, m, p, T)])) as Record<string, ReturnType<typeof fmMonth>>, [d, m, T, P]);
  const mName = MN[+m.slice(5, 7) - 1] + " " + m.slice(0, 4), mSub = mT.days ? `за весь месяц · по ${mT.days} ${pl(mT.days, "дню", "дням", "дням")} с данными` : "данных модулей за месяц нет";
  const hasOpen = P.some((p) => { const q = fmMod(d, p); return q && (q.c0 || q.n0); });
  const L = md.slice().reverse().filter((x) => x <= T), pg = usePaging(L.length, "fm-days", -1, m);
  const edRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (F.open) setTimeout(() => edRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60); }, [F.open]);

  const saveDay = async (x: string, pts: NonNullable<FmDay["pts"]>) => { const cur = { date: x, pts: {}, ...(days[x] || {}) } as FmDay; cur.pts = { ...cur.pts, ...pts }; cur.updatedAt = Date.now(); await mu.putDoc("fiscal", x, cur); };
  const saveCfg = async (p: string, patch: Partial<FmMod>) => { const c = JSON.parse(JSON.stringify(fmCfg(d))); c.mods[p] = { ...(c.mods[p] || {}), ...patch }; await mu.putDoc("settings", "fiscal", c); };
  const clearDay = async (p: string) => { const cur = { ...days[day] }; cur.pts = { ...cur.pts }; delete cur.pts[p]; await mu.putDoc("fiscal", day, cur); toast.success("День очищен"); };

  const dim = <span className="text-muted-foreground">—</span>;
  const nb = (x: string, p: string) => { const v = fmDay(d, x, p); return !fmIsOn(d, p) ? dim : v ? <span className="flex flex-col items-end md:items-start"><span className="num">{fmt(v.c)}</span><span className="num text-[12px] text-muted-foreground">{fmt(v.n)}</span></span> : <span className="text-[12px] text-warn">не внесено</span>; };
  const sums = (x: string) => { let c = 0, n = 0; P.forEach((p) => { const v = fmDay(d, x, p); if (v) { c += v.c; n += v.n; } }); return { c, n, g: P.reduce((a, p) => { const q = fmGross(d, p, x); return a + q.c + q.n; }, 0) }; };
  // на телефоне справа в шапке карточки — «Итого нал», безнал — строкой под датой, точки — в раскрытой части
  const dayCols: RowColumn<string>[] = phone ? [
    { key: "d", title: "День", main: true, cell: (x) => <>{dShort(x)} <span className="ml-1 text-[12px] font-normal text-muted-foreground">{wdOf(x)}</span></> },
    { key: "c", title: "Итого нал", align: "right", cell: (x) => <b>{fmt(sums(x).c)}</b> },
    { key: "n", title: "Итого безнал", sub: true, cell: (x) => "безнал " + fmt(sums(x).n) },
    { key: "g", title: "Гросс всего", cell: (x) => fmt(sums(x).g) },
    ...P.map((p): RowColumn<string> => ({ key: "p" + p, title: <><i className="mr-1.5 inline-block size-2 rounded-full" style={{ background: pointColor(P, p) }} />{p}</>, cell: (x) => nb(x, p) })),
  ] : [
    { key: "d", title: "День", main: true, cell: (x) => <>{dShort(x)} <span className="ml-1 text-[12px] font-normal text-muted-foreground">{wdOf(x)}</span></> },
    ...P.map((p): RowColumn<string> => ({ key: "p" + p, title: <><i className="mr-1.5 inline-block size-2 rounded-full" style={{ background: pointColor(P, p) }} />{p}</>, cell: (x) => nb(x, p) })),
    { key: "c", title: "Итого нал", align: "right", cell: (x) => <b>{fmt(sums(x).c)}</b> },
    { key: "n", title: "Итого безнал", align: "right", cell: (x) => <b>{fmt(sums(x).n)}</b> },
    { key: "g", title: "Гросс всего", align: "right", cell: (x) => <span className="text-muted-foreground">{fmt(sums(x).g)}</span> },
  ];
  let k = 0; const nx = () => Math.min(k++, 8); // сквозной номер посадки сверху вниз

  return (
    <div className="flex flex-col gap-3.5">
      <PrepBanner d={d} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segments aria-label="Месяц" items={ms.map((x) => ({ key: x, label: MN[+x.slice(5, 7) - 1] + " " + x.slice(0, 4) }))} value={m} onChange={(v) => setF({ m: v, d: "", open: null })} />
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground"><i className="size-2 rounded-full bg-plus" />все модули внесены<i className="size-2 rounded-full bg-warn" />частично<i className="size-2 rounded-full bg-border" />нет данных</span>
      </div>
      <DayChips days={md} value={day} onPick={(x) => setF({ d: x, m: x.slice(0, 7) })} label="День" stat={(x) => fmDayStat(d, x)} title={(x) => dLong(x)} />

      <div ref={GM.ref} className="grid auto-rows-fr gap-3.5" style={GM.style}>
        <div style={GM.span(0)} className="min-w-0 [&>*]:h-full"><Tile i={nx()} hero><TileLabel>{"Всего · " + mName}</TileLabel><TileValue count={mT.c + mT.n} suffix=" сум" /><TileSub>{mT.days ? `нал ${fmt(mT.c)} · безнал ${fmt(mT.n)}` : mSub}</TileSub></Tile></div>
        <div style={GM.span(1)} className="min-w-0 [&>*]:h-full"><Tile i={nx()}><TileLabel>{"Нал · " + mName}</TileLabel><TileValue count={mT.c} suffix=" сум" /><TileSub>{mSub}</TileSub></Tile></div>
        <div style={GM.span(2)} className="min-w-0 [&>*]:h-full"><Tile i={nx()}><TileLabel>{"Безнал · " + mName}</TileLabel><TileValue count={mT.n} suffix=" сум" /><TileSub>{mSub}</TileSub></Tile></div>
      </div>

      <div ref={GT.ref} className="grid auto-rows-fr gap-3.5" style={GT.style}>
        <div style={GT.span(0)} className="min-w-0 [&>*]:h-full"><Tile i={nx()} hero><TileLabel>{"Гросс нал · " + dShort(day)}</TileLabel><TileValue count={dayT.c} suffix=" сум" /><TileSub>{`по ${on} ${pl(on, "модулю", "модулям", "модулям")} за ${dLong(day)}`}</TileSub></Tile></div>
        <div style={GT.span(1)} className="min-w-0 [&>*]:h-full"><Tile i={nx()}><TileLabel>{"Гросс безнал · " + dShort(day)}</TileLabel><TileValue count={dayT.n} suffix=" сум" /><TileSub>карты и QR через фискальный модуль</TileSub></Tile></div>
        <div style={GT.span(2)} className="min-w-0 [&>*]:h-full"><Tile i={nx()}><TileLabel>Гросс нал · всё время</TileLabel><TileValue count={totT.c} suffix=" сум" /><TileSub>{"нарастающим итогом по " + dShort(day) + (hasOpen ? ", с остатком до учёта" : "")}</TileSub></Tile></div>
        <div style={GT.span(3)} className="min-w-0 [&>*]:h-full"><Tile i={nx()}><TileLabel>Гросс безнал · всё время</TileLabel><TileValue count={totT.n} suffix=" сум" /><TileSub>{"нарастающим итогом по " + dShort(day) + (hasOpen ? ", с остатком до учёта" : "")}</TileSub></Tile></div>
      </div>

      <Card i={nx()} title="Точки и фискальные модули" note={`${on} из ${P.length}`}>
        <p className="text-[12.5px] text-muted-foreground">Подключено {on} из {P.length}. Нажмите карточку, чтобы внести гросс за {dLong(day)} или изменить данные модуля.</p>
        <div ref={GP.ref} className="grid auto-rows-fr gap-3" style={GP.style}>{P.map((p, j) => <PointCard key={p} style={GP.span(j)} d={d} p={p} day={day} mon={mP[p]} sel={F.open === p} onClick={() => setF({ open: F.open === p ? null : p, edit: null })} />)}</div>
      </Card>

      {F.open && <div ref={edRef}><Editor i={nx()} key={F.open + day + (F.edit || "")} d={d} p={F.open} day={day} tab={F.edit || (fmIsOn(d, F.open) ? "day" : "mod")} setTab={(t) => setF({ edit: t })}
        onClose={() => setF({ open: null })} onClear={() => clearDay(F.open as string)}
        onSaveDay={async (v) => { try { await saveDay(day, { [F.open as string]: v }); toast.success(`${F.open} · ${dLong(day)} сохранено`); } catch { toast.error("Не сохранилось — проверьте связь"); } }}
        onSaveMod={async (v) => { try { await saveCfg(F.open as string, v); setF({ edit: "day" }); toast.success(`${F.open} · данные модуля сохранены`); } catch { toast.error("Не сохранилось — проверьте связь"); } }} /></div>}

      {mT.days > 0 && <Card i={nx()} title={"Итого за месяц · " + MN[+m.slice(5, 7) - 1].toLowerCase()} note="по точкам · нал / безнал">
        <div className="flex flex-wrap gap-2.5">{P.filter((p) => mP[p].days > 0).map((p) => <div key={p} className="glass-inner flex min-w-[140px] flex-1 flex-col gap-0.5 rounded-2xl border border-border p-3"><span className="flex items-center gap-2 text-[13px] font-semibold"><i className="size-2.5 rounded-full" style={{ background: pointColor(P, p) }} />{p}</span><span className="text-[11px] text-muted-foreground">нал</span><b className="num">{fmt(mP[p].c)}</b><span className="text-[11px] text-muted-foreground">безнал</span><b className="num text-[13px]">{fmt(mP[p].n)}</b></div>)}</div>
      </Card>}

      <Card i={nx()} title={"По дням · " + MN[+m.slice(5, 7) - 1].toLowerCase()} note="нал / безнал">
        <RowCards columns={dayCols} rows={L.slice(pg.from, pg.to)} rowKey={(x) => x} selectedKey={day} onRowClick={(x) => setF({ d: x, m: x.slice(0, 7) })} empty="Дней пока нет"
          footer={<p className="text-[12.5px] text-muted-foreground">Нажмите день, чтобы выбрать его. В ячейке точки: сверху нал, снизу безнал. «Гросс всего» — нарастающий итог нал + безнал по всем модулям на конец дня.</p>} />
        {pg.bar}
      </Card>
    </div>
  );
}

function PointCard({ d, p, day, mon, sel, onClick, style }: { style?: React.CSSProperties; d: Data; p: string; day: string; mon: ReturnType<typeof fmMonth>; sel: boolean; onClick: () => void }) {
  const m = fmMod(d, p) || {}, on = fmIsOn(d, p), x = fmDay(d, day, p), g = fmGross(d, p, day), k = fmKassa(d, day, p);
  const st: [Tone, string] = !on ? ["off", "Не подключён"] : x ? ["ok", "Внесено"] : k.c || k.n ? ["warn", "Нет данных за день"] : ["idle", "Продаж не было"];
  const row = (l: string, v?: string) => <div className="flex justify-between gap-2 text-[12.5px]"><span className="text-muted-foreground">{l}</span><b className={cn("truncate font-medium", !v && "font-normal text-muted-foreground")}>{v || "не указано"}</b></div>;
  const col = (t: string, c: string, n: string) => <div className="min-w-0"><span className="text-muted-foreground">{t}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">нал</span><b className="num block whitespace-nowrap">{c}</b><span className="block text-[11px] text-muted-foreground">безнал</span><b className="num block whitespace-nowrap">{n}</b></div>;
  return (
    <button type="button" onClick={onClick} style={style} aria-expanded={sel} className={cn("flex min-w-0 flex-col gap-2 rounded-2xl border p-3.5 text-left transition", sel ? "border-primary bg-accent" : "glass-inner border-border hover:bg-muted/60", !on && "opacity-70")}>
      <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 font-semibold"><span className="size-2.5 rounded-full" style={{ background: pointColor(d.points, p) }} />{p}</span><Pill tone={st[0]}>{st[1]}</Pill></div>
      {row("Касса (серийный №)", m.kassa)}{row("Фискальный модуль", m.fm)}{row("Торговый пункт", m.tp)}
      <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-2 text-[12.5px]">
        {col("За " + dShort(day), x ? fmt(x.c) : "—", x ? fmt(x.n) : "—")}
        {col("За месяц", mon.days ? fmt(mon.c) : "—", mon.days ? fmt(mon.n) : "—")}
        <div className="col-span-2">{col("За всё время", on ? fmt(g.c) : "—", on ? fmt(g.n) : "—")}</div>
      </div>
      <span className="mt-0.5 flex items-center gap-1 text-[12.5px] font-medium text-primary">{on ? (x ? "Изменить" : "Внести гросс") : "Подключить модуль"}<ChevronDown className="size-3.5" /></span>
    </button>
  );
}

function Editor({ i, d, p, day, tab, setTab, onClose, onClear, onSaveDay, onSaveMod }: { i: number; d: Data; p: string; day: string; tab: "day" | "mod"; setTab: (t: "day" | "mod") => void; onClose: () => void; onClear: () => void;
  onSaveDay: (v: { c: number; n: number; k: number }) => Promise<void>; onSaveMod: (v: Partial<FmMod>) => Promise<void> }) {
  const m = fmMod(d, p) || {}, x = fmDay(d, day, p), k = fmKassa(d, day, p), on = fmIsOn(d, p), hasDay = !!fmDays(d)[day]?.pts?.[p];
  const [v, setV] = useState({ c: x ? fmt(x.c) : "", n: x ? fmt(x.n) : "", k: x ? String(x.k) : "", kassa: m.kassa || "", fm: m.fm || "", tp: m.tp || "", c0: m.c0 ? fmt(m.c0) : "", n0: m.n0 ? fmt(m.n0) : "", on: m.on !== false });
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [key]: e.target.value });
  const money = (key: "c" | "n" | "c0" | "n0") => () => { const q = fmNum(v[key]); setV({ ...v, [key]: q == null ? "" : fmt(q) }); };
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };
  const fld = (label: string, key: keyof typeof v, hint?: string, ph = "0", text = false, blur?: () => void) => (
    <label className="flex min-w-0 flex-col gap-1"><span className="text-[12px] font-medium text-muted-foreground">{label}</span>
      <input className={cn(FIELD, !text && "num text-right")} inputMode={text ? "text" : "decimal"} autoComplete="off" placeholder={ph} value={String(v[key])} onChange={set(key)} onBlur={blur} />
      <span className="min-h-4 text-[12px] text-muted-foreground">{hint}</span></label>);
  return (
    <Card i={i} title={`${p} · ${tab === "day" ? dLong(day) : "модуль"}`} action={{ label: "Закрыть", onClick: onClose }}>
      <div className="flex flex-col gap-4">
        <p className="text-[12.5px] text-muted-foreground">{tab === "day" ? "Цифры из Z-отчёта или выгрузки Rahmat за день." : "Номера из кабинета Rahmat → Касса → Кассы."}</p>
        {on && <Segments aria-label="Режим" items={[{ key: "day", label: "Гросс за день" }, { key: "mod", label: "Данные модуля" }]} value={tab} onChange={(v) => setTab(v as "day" | "mod")} />}
        {tab === "day" ? (<>
          <div className="grid gap-3 sm:grid-cols-3">{fld("Гросс нал за день", "c", `в Кассе нал ${fmt(k.c)}`, "0", false, money("c"))}{fld("Гросс безнал за день", "n", `в Кассе терминал и QR ${fmt(k.n)}`, "0", false, money("n"))}{fld("Чеков", "k", `в Кассе ${k.k} ${pl(k.k, "чек", "чека", "чеков")}`)}</div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button disabled={busy} onClick={() => run(() => onSaveDay({ c: fmNum(v.c) || 0, n: fmNum(v.n) || 0, k: fmNum(v.k) || 0 }))}>Сохранить</Button>
            <Button variant="secondary" onClick={() => setV({ ...v, c: fmt(k.c), n: fmt(k.n), k: String(k.k) })}>Подставить из Кассы</Button>
            {hasDay && <Button variant="ghost" className="text-minus" onClick={() => run(async () => onClear())}>Очистить день</Button>}
          </div></>) : (<>
          <div className="grid gap-3 sm:grid-cols-3">{fld("Серийный номер кассы", "kassa", "", "P3B…", true)}{fld("Фискальный модуль", "fm", "", "VG…", true)}{fld("Торговый пункт в Rahmat", "tp", "", "Название точки", true)}</div>
          <div className="grid items-end gap-3 sm:grid-cols-3">{fld("Гросс нал до учёта", "c0", "накоплено до первого внесённого дня", "0", false, money("c0"))}{fld("Гросс безнал до учёта", "n0", "накоплено до первого внесённого дня", "0", false, money("n0"))}
            <label className="flex items-center gap-2 pb-5 text-[14px]"><Switch checked={v.on} onCheckedChange={(c) => setV({ ...v, on: c })} aria-label="Модуль работает" />Модуль работает</label></div>
          <div className="flex flex-col sm:block"><Button disabled={busy} onClick={() => run(() => onSaveMod({ kassa: v.kassa.trim(), fm: v.fm.trim(), tp: v.tp.trim(), c0: fmNum(v.c0) || 0, n0: fmNum(v.n0) || 0, on: v.on }))}>Сохранить</Button></div></>)}
      </div>
    </Card>
  );
}
