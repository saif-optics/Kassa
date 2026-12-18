// Раздел «Продажи»: бенто-мозаика — показатели, календарь, итог дня, касса по точкам, форма продажи, график, долги; ниже журнал, таблица по периодам, файлы.
import { useEffect, useMemo, useRef, useState } from "react";
import { HandCoins, Plus, SlidersHorizontal, Wallet } from "lucide-react";
import { toast } from "sonner";
import type { Data } from "@/lib/types";
import { useDataTime, useMutations } from "@/lib/useData";
import { canPerm, useAccess } from "@/lib/access";
import { ALL, sliceData, usePointSel } from "@/lib/points";
import { PointSwitch } from "@/components/PointSwitch";
import { Pack, flow, useMode, type Mode } from "@/lib/pack";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Item } from "@/components/Grid";
import { useIsPhone } from "@/lib/useMedia";
import { clearHashParams, useHashParams } from "@/lib/go";
import { cn } from "@/lib/utils";
import { Chip, Tile, TileBody, TileLabel, TileSub, TileTop, TileValue, type ChipTone } from "@/components/Tile";
import { PRESETS, SalesFilterSheet, useSalesFilter } from "./filter";
import { CalendarBlock, DayBlock, DayList, useCalendar } from "./Calendar";
import { CashBlock, KassaChip, PointTable } from "./DayCash";
import { DebtsBlock, DebtsTable, useDebts } from "./DebtsPanel";
import { SaleForm, type SaleRec } from "./SaleForm";
import { billzExpFrom } from "../recon/billzExp";
import { ExpenseBox, type ExpMode } from "./ExpenseBox";
import { PeriodTable, RevenueChart } from "./Stats";
import { Journal } from "./Journal";
import { ExpDayCard, ExpTile, KpiTile, MineCard, PlanTile, useKpiMine, useMonthPlan } from "./Mine";
import { Photos, SettingsBox } from "./Extras";
import { downloadCsv, downloadXlsx } from "./files";
import { agg, cmpText, csvOf, ctxOf, addD, dayCashBlocks, dayCashRows, dLong, dShort, expFiltered, expVal, filtered, fmt, fmtM, fname, KASSA_POINTS, lowerFirst, newId, prevList, rangeOf, sheetsOf, type SaleX, type Settings } from "./logic";
import { isClosed, joinRu, ptGen } from "@/lib/closed";
import { Card } from "@/components/Card";

/** дельта к прошлому периоду пилюлей: «▲ 9%»; полный текст — в подсказке, на широком экране hero дописывает «к прошлому» */
function Cmp({ cur, prev, long }: { cur: number; prev: number | null | undefined; long?: boolean }) {
  const t = cmpText(cur, prev);
  if (t.kind === "none" || t.kind === "nodata") return null;
  const tone: ChipTone = t.kind === "up" ? "plus" : t.kind === "down" ? "minus" : "muted";
  return <span title={t.text} className="shrink-0"><Chip tone={tone}>{t.text.replace(" к прошлому периоду", "")}{long && <span className="hidden @min-[1600px]/main:inline">&nbsp;к прошлому</span>}</Chip></span>;
}

type Tab = "overview" | "sale" | "journal";
const TABS = [{ key: "overview", label: "Обзор" }, { key: "sale", label: "Продажа" }, { key: "journal", label: "Журнал" }];

// Мозаика: 2 колонки на телефоне, 6 от 640, 12 от 1024; ряд 120 (126 от 1600), зазор 16 (10 на телефоне).
const GRID = "grid grid-flow-dense grid-cols-2 auto-rows-[minmax(118px,auto)] gap-2.5 @min-[640px]/main:grid-cols-6 @min-[640px]/main:auto-rows-[120px] @min-[640px]/main:gap-4 @min-[1024px]/main:grid-cols-12 @min-[1600px]/main:auto-rows-[126px]";
/** ряды мозаики ограниченных ролей (колонки задаёт Pack): 120 / 126 от 1600, зазор 16 (10 на телефоне) */
const LIM_ROWS = "gap-2.5 auto-rows-[minmax(118px,auto)] @min-[640px]/main:gap-4 @min-[640px]/main:auto-rows-[120px] @min-[1600px]/main:auto-rows-[126px]";
const C = {
  rev: "col-span-2 row-span-2 @min-[640px]/main:col-span-3 @min-[640px]/main:row-span-1",
  checks: "hidden @min-[640px]/main:block @min-[640px]/main:col-span-3",
  avg: "hidden @min-[640px]/main:block @min-[640px]/main:col-span-3",
  cash: "col-span-1 @min-[640px]/main:col-span-3",
  debtTile: "col-span-1 @min-[640px]/main:hidden",
  cal: "hidden @min-[1024px]/main:block @min-[1024px]/main:col-span-7 @min-[1024px]/main:row-span-4 @min-[1600px]/main:col-span-6",
  day: "col-span-2 row-span-3 @min-[640px]/main:col-span-6 @min-[640px]/main:row-span-4 @min-[1024px]/main:col-span-5 @min-[1024px]/main:row-span-4 @min-[1600px]/main:col-span-3",
  list: "col-span-2 row-span-3 @min-[640px]/main:col-span-6 @min-[640px]/main:row-span-4 @min-[1024px]/main:hidden",
  pts: "col-span-2 row-span-3 @min-[640px]/main:col-span-6 @min-[1600px]/main:col-span-3 @min-[1600px]/main:row-span-4",
  ptsTall: "@min-[1024px]/main:row-span-4",
  form: "col-span-2 @min-[640px]/main:col-span-6 @min-[640px]/main:row-span-3",
  formTall: "@min-[640px]/main:row-span-4",
  chart: "col-span-2 row-span-3 @min-[640px]/main:col-span-6 @min-[640px]/main:row-span-2 @min-[1024px]/main:row-span-3 @min-[1600px]/main:col-span-3",
  debts: "hidden @min-[640px]/main:block @min-[640px]/main:col-span-6 @min-[640px]/main:row-span-2 @min-[1024px]/main:row-span-3 @min-[1600px]/main:col-span-3",
  tallBig: "@min-[1600px]/main:row-span-4",
};
/** подпись под значением: разные тексты для телефона, средней и широкой ширины */
const SUBC = "mt-1 leading-5 ";
const SUB = { phone: "@min-[640px]/main:hidden", mid: "hidden @min-[640px]/main:flex @min-[1600px]/main:hidden", full: "hidden @min-[1600px]/main:flex" };
/** размеры значений: 30 на телефоне, 38 от 640, 32 на средней ширине (плитка узкая), 38 от 1600 */
const VAL = "@min-[1024px]/main:text-[32px] @min-[1600px]/main:text-[38px]";

/** боковой лист: на телефоне снизу, на компьютере справа */
function Panel({ open, onClose, title, desc, wide, xwide, children }: { open: boolean; onClose: () => void; title: string; desc: string; wide?: boolean; xwide?: boolean; children: React.ReactNode }) {
  const phone = useIsPhone();
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("gap-3 p-5", phone ? "max-h-[calc(88dvh/var(--ui-z))] rounded-t-[28px] p-4" : xwide ? "data-[side=right]:sm:max-w-5xl" : wide ? "data-[side=right]:sm:max-w-3xl" : "data-[side=right]:sm:max-w-xl")}>
        <SheetTitle className="pr-10 text-lg font-bold">{title}</SheetTitle>
        <SheetDescription className="text-[13px] leading-snug">{desc}</SheetDescription>
        <div className="min-h-0 flex-1 overflow-y-auto pb-1">{open && children}</div>
      </SheetContent>
    </Sheet>
  );
}

export function SalesPage({ d }: { d: Data }) {
  const phone = useIsPhone();
  // на телефоне раздел разбит на три вкладки; остальные остаются в DOM (скрыты), чтобы не терять состояние форм
  const [tabRaw, setTabS] = useState<Tab>(() => { try { const v = sessionStorage.getItem("kassa-web.sales.tab"); return v === "sale" || v === "journal" ? v : "overview"; } catch { return "overview"; } });
  const setTab = (t: string) => { setTabS(t as Tab); try { sessionStorage.setItem("kassa-web.sales.tab", t); } catch { /* без хранилища */ } };
  const vis = (t: Tab) => (phone && tab !== t ? "hidden" : "");
  const sec = (t: Tab) => cn("flex flex-col gap-4", vis(t));
  const mu = useMutations(), { F, setPreset, setRange, setPoint } = useSalesFilter(), access = useAccess(), hp = useHashParams(), mode = useMode();
  // ограниченная роль (кассир, продавец, маркетолог): права по переключателям, только своя точка, даты сегодня/вчера — как проверяет сервер
  const lim = !access.isAdmin;
  // у ограниченной роли с точкой во всех блоках (касса, выручка, легенды, календарь, таблицы, журнал) только её точка;
  // с точками просмотра — выбранная точка или все точки роли (переключатель), запись, касса и долги — только на основной
  const ps = usePointSel(access, d.points), multi = lim && ps.multi, onMain = !lim || ps.onMain;
  const dv = useMemo(() => (multi ? sliceData(d, ps.sel) : d), [d, multi, ps.sel.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = useMemo(() => { const x = ctxOf(dv); return lim && access.point ? { ...x, settings: { ...x.settings, points: multi ? ps.sel : [access.point] } } : x; }, [dv, lim, access.point, multi, ps.sel.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const ptLabel = multi ? (ps.value === ALL ? "все мои точки" : ps.value) : access.point;
  const today = c.today, yest = addD(today, -1);
  // точка роли закрыта (settings/sales.closed) на сегодня и вчера: новые записи не вносятся — кнопки и формы скрыты, журнал и история видны
  const shutPt = lim && onMain && access.point && isClosed(c.settings.closed, access.point, yest) ? access.point : null;
  const canWrite = !shutPt && onMain && canPerm(access, "sales_write"), canEditAny = !shutPt && onMain && canPerm(access, "sales_edit");
  const cashView = !lim || (onMain && canPerm(access, "cash_view")), debtsView = !lim || (onMain && canPerm(access, "debts_view")), planV = lim && canPerm(access, "plan_view");
  const mp = useMonthPlan(dv, today, lim && planV), kpi = useKpiMine(d, today, lim), dataAt = useDataTime();
  // вкладки телефона: «Продажа» → «Расход», когда вносить продажи нельзя, а расход можно; без обоих вкладки нет
  const tabs = useMemo(() => (!lim || canWrite || canEditAny ? TABS : TABS.filter((x) => x.key !== "sale" || !!(canPerm(access, "exp_add") || canPerm(access, "exp_view") || canPerm(access, "exp_edit"))).map((x) => (x.key === "sale" && !canWrite && !canEditAny ? { ...x, label: "Расход" } : x))), [lim, canWrite, canEditAny, access]);
  const tab: Tab = tabs.some((x) => x.key === tabRaw) ? tabRaw : "overview";
  const canEditSale = (s: SaleX) => !lim || (canEditAny && !s.id.startsWith("bz") && s.date >= yest && s.date <= today);
  const expMode: ExpMode | null = !lim ? "full" : !onMain || shutPt ? (canPerm(access, "exp_view") ? "view" : null)
    : canPerm(access, "exp_edit") ? "full" : canPerm(access, "exp_add") ? "simple" : canPerm(access, "exp_view") ? "view" : null;
  const formSettings = c.settings;
  const canDeleteExp = () => !lim; // удаление расхода — только владелец и админ (сервер ограниченным откажет)
  const list = useMemo(() => filtered(c, F), [c, F]);
  const ex = useMemo(() => expFiltered(c, F), [c, F]);
  // выручка по дням периода (до 30 последних дней) — мини-график в плитке
  const daily = useMemo(() => { const m: Record<string, number> = {}; list.forEach((s) => { m[s.date] = (m[s.date] || 0) + (+s.sum || 0); }); return Object.keys(m).sort().slice(-30).map((k) => m[k]); }, [list]);
  const a = agg(list), pv = prevList(c, F), pa = pv ? agg(pv.list) : null;
  const expSum = ex.reduce((x, e) => x + expVal(e), 0);
  const rows = useMemo(() => dayCashRows(list, ex, c.settings.points), [list, ex, c.settings.points]);
  // касса по точкам: точка, закрытая до начала периода (settings/sales.closed), без строк не показывается пустым блоком
  const blocks = useMemo(() => dayCashBlocks(rows, c.settings.points.filter((p) => !isClosed(c.settings.closed, p, F.from)), F), [rows, c.settings.points, c.settings.closed, F]);
  const dr = useDebts(c.sales, F), r = rangeOf(F, list, today);

  const [jDay, setJDay] = useState(""), [editing, setEditing] = useState<SaleX | null>(null), [xmsg, setXmsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [tall, setTall] = useState(false), [fOpen, setFOpen] = useState(false), [eOpen, setEOpen] = useState(false), [dOpen, setDOpen] = useState(false), [pt, setPt] = useState<string | null>(null);
  const [preset, setPreset2] = useState<{ name: string; n: number } | undefined>();
  const jRef = useRef<HTMLDivElement>(null);
  const cal = useCalendar(c, F, jDay);
  const resetKey = `${F.from}|${F.to}|${F.point}`;
  const keepDay = useRef(""); // день из ссылки переживает сброс журнала при смене периода
  useEffect(() => { setJDay(keepDay.current); keepDay.current = ""; }, [resetKey]);
  // переход по ссылке из других разделов: #sales?day=2026-11-27&point=Премиум&from=..&to=..&debts=1&sec=exp
  useEffect(() => {
    if (![...hp.keys()].length) return;
    const day = hp.get("day") || "", from = hp.get("from") || day, to = hp.get("to") || day, pt = hp.get("point");
    const ok = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (ok(from) && ok(to)) {
      const nextPoint = pt && c.settings.points.includes(pt) ? pt : F.point;
      if (`${from}|${to}|${nextPoint}` !== resetKey && ok(day)) keepDay.current = day;
      setRange(from, to);
    }
    if (pt && c.settings.points.includes(pt)) setPoint(pt);
    if (ok(day)) setJDay(day);
    if (hp.get("debts") === "1") setDOpen(true);
    if (hp.get("sec") === "exp" && expMode) { if (phone) setTab("sale"); else setEOpen(true); }
    clearHashParams();
  }, [hp]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (t: string, bad?: boolean, ms = 5000) => { setXmsg({ t, bad }); if (t) setTimeout(() => setXmsg((m) => (m && m.t === t ? null : m)), ms); };

  const save = async (id: string | null, rec: SaleRec) => {
    if (lim && (id ? !canEditAny : !canWrite)) throw new Error("Нет права менять продажи");
    const old = id ? c.sales.find((s) => s.id === id) : null, data: Record<string, unknown> = { ...(old || {}), ...rec }; delete data.id;
    setJDay(String(rec.date));
    await mu.putDoc("sales", id || newId(), data);
    if (id) setEditing(null);
  };
  const remove = (id: string) => { if (lim && !canEditAny) return; if (editing?.id === id) setEditing(null); mu.delDoc("sales", id).catch(() => say("Не удалось удалить.", true)); };
  const addExp = async (v: { date: string; point: string; name: string; amount: number }) => {
    await mu.putEntry(newId(), { type: "exp", name: `${v.point} за ${lowerFirst(v.name)}`, amount: v.amount, cat: "op", branch: v.point, date: v.date, source: "day", createdAt: Date.now() });
  };
  const addExpSimple = (v: { date: string; name: string; amount: number }) => mu.addExpenseLimited(v.name, v.amount, v.date);
  const csv = () => { const x = csvOf(c, F); if (!x.n) return say("Нет данных за выбранный период.", true); downloadCsv(x.text, fname(c, F, "prodazhi", "csv")); say("Файл сохранён"); };
  const xlsx = async () => {
    if (!list.length) return say("Нет данных за выбранный период.", true);
    say("Готовлю файл…", false, 60000);
    try { const name = fname(c, F, "prodazhi", "xlsx"); await downloadXlsx(sheetsOf(c, F), name); say("Файл сохранён: " + name); } catch { say("Не удалось выгрузить файл.", true); }
  };
  const saveSettings = async (v: Settings) => {
    if (lim) throw new Error("Настройки меняет владелец");
    await mu.putDoc("settings", "sales", v); toast.success("Настройки сохранены"); };
  const openDay = (day: string) => { setJDay(day); if (phone) setTab("journal"); requestAnimationFrame(() => jRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const showForm = !lim || canWrite || (editing && canEditAny);
  // «+ Продажа»: курсор в поле «Товар» (на телефоне сначала вкладка «Продажа»)
  const focusSale = () => {
    if (phone && tab !== "sale") setTab("sale");
    let n = 0; const t = window.setInterval(() => {
      const el = document.querySelector<HTMLInputElement>('input[aria-label="Товар"]');
      if ((el && el.offsetParent !== null) || ++n > 20) { window.clearInterval(t); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true }); } }
    }, 100);
  };

  const expProps = { exp: ex, settings: formSettings, mode: expMode || "view", onAdd: addExp, onAddSimple: addExpSimple, tpl: d.rows.settings?.sellerTpl as Record<string, string[]> | undefined, onDelete: (id: string) => mu.delEntry(id), canDelete: canDeleteExp, billzFrom: (pt: string) => billzExpFrom(d, pt),
    dates: lim ? { min: expMode === "simple" ? addD(today, -2) : yest, max: today } : undefined } as const;
  // ссылка в Аналитику: вкладка и тот же период и точка (у Аналитики свой фильтр, он берёт их из адреса)
  const toAn = (t: string) => ({ tab: "analytics", params: { tab: t, from: F.from || r.from, to: F.to || r.to, point: F.point !== "all" ? F.point : undefined } });
  const openPt = blocks.find((b) => b.pt === pt);
  const sub = <>{dShort(F.from || r.from)} — {dShort(F.to || r.to)} · {lim && access.point ? ptLabel : F.point === "all" ? "все точки" : F.point} · {F.cat === "all" ? "все категории" : F.cat} · <button type="button" onClick={() => setFOpen(true)} className="font-semibold text-primary hover:underline max-sm:-my-3 max-sm:inline-block max-sm:py-3">фильтры</button></>;
  const periods = <Segments aria-label="Период" items={PRESETS.map(([key, label]) => ({ key, label }))} value={F.preset === "custom" ? "" : F.preset} onChange={setPreset} />;

  // сквозной номер посадки сверху вниз
  let k = 0; const nx = () => k++;
  const nRev = (
    <Tile i={nx()} hero spark={daily} to={toAn("rev")} label="выручку и темп в аналитике">
      <TileTop><TileLabel>Выручка за период</TileLabel><Cmp cur={a.rev} prev={pa && pa.rev} long /></TileTop>
      <TileBody><TileValue count={a.rev} className="@min-[640px]/main:text-[40px] @min-[1024px]/main:text-[32px] @min-[1600px]/main:text-[44px]" />
        <TileSub className={cn("flex-wrap", SUB.phone)}>{fmt(a.checks)} чеков · {fmt(a.n)} позиций · средний {fmt(a.avg)}</TileSub></TileBody>
    </Tile>);
  const nChecks = <Tile i={nx()} to={toAn("chk")} label="чеки в аналитике"><TileTop><TileLabel>Чеков / позиций</TileLabel><Cmp cur={a.checks} prev={pa && pa.checks} /></TileTop><TileValue className={VAL}>{fmt(a.checks)} / {fmt(a.n)}</TileValue></Tile>;
  const nAvg = <Tile i={nx()} to={toAn("chk")} label="чеки в аналитике"><TileTop><TileLabel>Средний чек</TileLabel><Cmp cur={a.avg} prev={pa && pa.avg} /></TileTop><TileValue count={a.avg} className={VAL} /></Tile>;
  const nCash = (
    <Tile i={nx()} to={lim ? undefined : { tab: "kassa" }} label="кассу" icon={Wallet} tone="plus"><TileLabel>Б/Ч − расходы дня</TileLabel>
      <TileBody><TileValue count={a.cash - expSum} compact className={VAL} />
        <TileSub className={SUBC + SUB.phone}>расходы {fmtM(expSum)}</TileSub>
        <TileSub className={SUBC + SUB.mid}>наличные {fmtM(a.cash).replace(" млн", "")} · расходы {fmtM(expSum)}</TileSub>
        <TileSub className={SUBC + SUB.full}>наличные {fmt(a.cash)} · расходы {fmt(expSum)}</TileSub></TileBody></Tile>);
  const nDebtTile = (
    <button type="button" onClick={() => setDOpen(true)} className="block h-full w-full rounded-3xl text-left outline-none focus-visible:ring-3 focus-visible:ring-primary/40" aria-label="Открыть долги">
      <Tile i={nx()} icon={HandCoins} tone="minus" glow={dr.openSum ? "minus" : null}><TileLabel>Долги</TileLabel><TileBody><TileValue count={dr.openSum} format="mln" className={dr.openSum ? "text-minus" : ""} /><TileSub>открыто {dr.openCount}</TileSub></TileBody></Tile>
    </button>);
  const nCal = <CalendarBlock c={c} cal={cal} i={nx()} />;
  const nDay = <DayBlock c={c} F={F} cal={cal} onOpenDay={openDay} i={nx()} />;
  const nList = <DayList c={c} cal={cal} i={nx()} />;
  const nPts = <CashBlock blocks={blocks} points={c.settings.points} onOpen={setPt} i={nx()} />;
  const nForm = showForm ? (
    <SaleForm sales={c.sales} settings={formSettings} editing={editing} onSave={save} onCancel={() => setEditing(null)} dates={lim ? { min: yest, max: today } : undefined} onTall={setTall} i={nx()}
      extra={expMode && !phone && !(lim && expMode !== "view") && <Button type="button" variant="secondary" className="h-9 rounded-full px-5 text-[15px]" onClick={() => setEOpen(true)}>{expMode === "view" ? "Расходы дня" : "Расход дня"}</Button>} />) : null;
  const nChart = <RevenueChart c={c} F={F} list={list} i={nx()} {...(lim ? { hours: true, title: access.point ? `Выручка по дням · ${ptLabel}` : "Выручка по дням" } : {})} />;
  const nDebts = <DebtsBlock r={dr} onAll={() => setDOpen(true)} i={nx()} />;
  const nExp = expMode && phone && tab === "sale" ? <ExpenseBox {...expProps} preset={preset} i={nx()} /> : null;
  // ---- ограниченные роли: состав по правам, раскладка без дыр (lib/pack.tsx) ----
  const expToday = c.exp.filter((e) => e.date === today), openExp = () => { if (phone) setTab("sale"); else setEOpen(true); };
  useEffect(() => { if (!eOpen && !(phone && tab === "sale")) setPreset2(undefined); }, [eOpen, phone, tab]);
  const pickTpl = (name: string) => { setPreset2((p) => ({ name, n: (p?.n || 0) + 1 })); openExp(); };
  const tplRaw = (d.rows.settings?.sellerTpl as Record<string, string[]> | undefined)?.[access.point || ""];
  const tplChips = Array.isArray(tplRaw) ? tplRaw.filter((n) => typeof n === "string" && n) : [];
  const yestExp = c.exp.filter((e) => e.date === yest).reduce((x, e) => x + expVal(e), 0);
  const nK4 = !lim ? null : cashView ? nCash : planV ? <PlanTile p={mp} i={nx()} /> : expMode ? <ExpTile sum={expToday.reduce((x, e) => x + expVal(e), 0)} n={expToday.length} i={nx()} /> : null;
  const thirdMine = lim && !cashView && !expMode;
  // журнал: «Б/Ч → в кассу» и «Расходы дня» — только основной точки и только при cash_view / exp_view
  const jMoney = lim ? (p: string) => ({ cash: p === access.point && canPerm(access, "cash_view"), exp: p === access.point && canPerm(access, "exp_view") }) : undefined;
  const mineTitle = !multi ? undefined : ps.value === ALL ? "Мои точки за период" : `${ps.value} за период`;
  const nThird = !lim ? null : cashView ? nPts : expMode ? <ExpDayCard exp={expToday} onAdd={expMode !== "view" ? openExp : undefined} chips={expMode !== "view" ? tplChips : []} onPick={expMode !== "view" ? pickTpl : undefined} yest={yestExp} i={nx()} /> : <MineCard a={a} list={list} expSum={expSum} title={mineTitle} showExp={onMain} i={nx()} />;
  const nDm = !lim ? null : debtsView ? nDebts : thirdMine ? null : <MineCard a={a} list={list} expSum={expSum} title={mineTitle} showExp={onMain} i={nx()} />;
  const vO = !phone || tab === "overview", vS = !phone || tab === "sale", hasForm = !!nForm;
  const limNodes: Record<string, React.ReactNode> = lim ? { rev: nRev, checks: phone ? null : nChecks, avg: phone ? null : nAvg, k4: nK4, debtTile: debtsView && nDebtTile, kpi: lim && kpi ? <KpiTile k={kpi} planV={planV} at={dataAt} i={nx()} /> : null, cal: nCal, day: nDay, list: nList, third: nThird, form: nForm, chart: nChart, dm: phone ? null : nDm, exp: nExp } : {};
  // на телефоне блоки чужих вкладок остаются в DOM (скрыты), но в раскладку не входят
  const shown: Record<string, boolean> = { form: vS, exp: vS };
  const limGroups = useMemo(() => {
    const ft = tall ? 4 : 3, M: Record<string, Partial<Record<Mode, [number, number]>>> = {
      rev: { "12w": [3, 1], "12": [3, 1], "6": [3, 1], "2": [2, 2] }, checks: { "12w": [3, 1], "12": [3, 1], "6": [3, 1], "2": [1, 1] }, avg: { "12w": [3, 1], "12": [3, 1], "6": [3, 1], "2": [1, 1] },
      k4: { "12w": [3, 1], "12": [3, 1], "6": [3, 1], "2": [1, 1] }, debtTile: { "2": [1, 1] }, kpi: { "12w": [12, 1], "12": [12, 1], "6": [6, 1], "2": [2, 1] },
      cal: { "12w": [6, 4], "12": [7, 4] }, day: { "12w": [3, 4], "12": [5, 4], "6": [6, 4], "2": [2, 3] }, list: { "6": [6, 4], "2": [2, 3] },
      third: { "12w": [3, 4], "12": [6, hasForm ? ft : 3], "6": [6, 3], "2": [2, 3] }, form: { "12w": [6, ft], "12": [6, ft], "6": [6, ft], "2": [2, 1] },
      chart: { "12w": hasForm ? [6, ft] : [8, 3], "12": hasForm ? [8, 3] : [6, 3], "6": [6, 3], "2": [2, 3] }, dm: { "12w": hasForm ? [12, 2] : [4, 3], "12": hasForm ? [4, 3] : [12, 2], "6": [6, 3], "2": [2, 3] },
      exp: { "2": [2, 1] },
    };
    const order = mode === "12" ? ["rev", "checks", "avg", "k4", "debtTile", "kpi", "cal", "day", "list", "form", "third", "chart", "dm", "exp"] : ["rev", "checks", "avg", "k4", "debtTile", "kpi", "cal", "day", "list", "third", "form", "chart", "dm", "exp"];
    return flow(order.filter((id) => limNodes[id] && (shown[id] ?? vO) && M[id][mode]).map((id) => ({ id, w: M[id][mode]![0], h: M[id][mode]![1] })), mode === "2" ? 2 : mode === "6" ? 6 : 12);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, tall, hasForm, phone, tab, lim, !!kpi, cashView, debtsView, planV, expMode, thirdMine, onMain]);

  return (
    <div className="flex flex-col gap-4">
      <PageHead title="Продажи" sub={sub} mid={<PointSwitch s={ps} all={d.points} />}
        actions={phone ? undefined : <>{periods}{showForm && <Button size="lg" className="h-10 rounded-full px-5 text-[15px]" onClick={focusSale}><Plus />Продажа</Button>}{expMode && (!showForm || (lim && expMode !== "view")) && <Button size="lg" className="h-10 rounded-full px-5 text-[15px]" onClick={() => setEOpen(true)}>{expMode === "view" ? "Расходы дня" : "Расход дня"}</Button>}</>} />
      {phone && <Segments aria-label="Раздел продаж" items={tabs} value={tab} onChange={setTab} className="w-full [&>div]:w-full [&_button]:flex-1" />}
      {phone && tab === "overview" && <div className="flex flex-wrap items-center gap-2"><Segments aria-label="Период" className="min-w-0 flex-1 [&>div]:w-full" items={PRESETS.map(([key, label]) => ({ key, label }))} value={F.preset === "custom" ? "" : F.preset} onChange={setPreset} />
        <Button type="button" variant="secondary" className="h-10 shrink-0 gap-1.5 rounded-full px-3.5" onClick={() => setFOpen(true)}><SlidersHorizontal className="size-4" />Фильтры</Button></div>}

      {shutPt && <Card title={shutPt} note="только просмотр"><p role="status" className="text-[15px]">Точка закрыта {dLong(c.settings.closed[shutPt])}, новые записи не вносятся. Журнал и история продаж остаются.</p></Card>}
      {lim ? <Pack mode={mode} groups={limGroups} nodes={limNodes} className={LIM_ROWS} /> : <div className={GRID}>
        <Item k="rev" c={cn(C.rev, vis("overview"))}>{nRev}</Item>
        <Item k="checks" c={C.checks}>{nChecks}</Item>
        <Item k="avg" c={C.avg}>{nAvg}</Item>
        <Item k="cash" c={cn(C.cash, vis("overview"))}>{nCash}</Item>
        <Item k="debtTile" c={cn(C.debtTile, vis("overview"))}>{nDebtTile}</Item>

        <Item k="cal" c={cn(C.cal, vis("overview"))}>{nCal}</Item>
        <Item k="day" c={cn(C.day, vis("overview"))}>{nDay}</Item>
        <Item k="list" c={cn(C.list, vis("overview"))}>{nList}</Item>
        <Item k="pts" c={cn(C.pts, tall && C.ptsTall, vis("overview"))}>{nPts}</Item>
        {showForm && <Item k="form" c={cn(C.form, tall && C.formTall, vis("sale"))}>{nForm}</Item>}
        <Item k="chart" c={cn(C.chart, tall && C.tallBig, vis("overview"))}>{nChart}</Item>
        <Item k="debts" c={cn(C.debts, tall && C.tallBig)}>{nDebts}</Item>
        {expMode && phone && tab === "sale" && <Item k="exp" c="col-span-2">{nExp}</Item>}
      </div>}

      <div ref={jRef} className="scroll-mt-4"><div className={sec("journal")}>
        <PeriodTable c={c} F={F} list={list} resetKey={resetKey} i={nx()} />
        <Journal c={c} F={F} list={list} jDay={jDay} setJDay={setJDay} editingId={editing?.id || null} onEdit={setEditing} onDelete={remove} onCsv={csv} onXlsx={xlsx} msg={xmsg} canEdit={canEditSale} money={jMoney} i={nx()} />
        {!lim && <Photos rows={d.rows.photos || {}} sales={c.sales} i={nx()} />}
        {!lim && <SettingsBox key={c.settings.points.join() + c.settings.cats.join() + c.settings.plan} settings={c.settings} onSave={saveSettings} i={nx()} />}
      </div></div>

      <SalesFilterSheet d={d} open={fOpen} onOpenChange={setFOpen} />
      <Panel open={eOpen && !phone} onClose={() => setEOpen(false)} title="Расход дня" desc={`Такси, доставка, мастер, вода и т.п. Расходы ${joinRu(KASSA_POINTS.filter((p) => !isClosed(c.settings.closed, p, today)).map(ptGen))} сразу попадают в кассу.`}><ExpenseBox {...expProps} preset={preset} bare i={0} /></Panel>
      <Panel open={dOpen} onClose={() => setDOpen(false)} title="Долги" desc="Возникшие в периоде и все ещё открытые старые долги" wide xwide><DebtsTable r={dr} /></Panel>
      <Panel open={!!openPt} onClose={() => setPt(null)} title={openPt ? `Касса: ${openPt.pt}` : ""} desc="Оплаты, расходы дня и наличные после расходов по дням" wide>
        {openPt && <><div className="mb-3"><KassaChip kassa={openPt.kassa} /></div><PointTable b={openPt} /></>}</Panel>
    </div>
  );
}
