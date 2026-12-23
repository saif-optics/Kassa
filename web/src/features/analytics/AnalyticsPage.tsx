// Раздел «Аналитика»: полоса главных цифр, шесть вкладок-пазлов, фильтр периода; показатели включаются в боковой панели.
import { uiZ } from "@/lib/useMedia";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { FileSpreadsheet, Info, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segments } from "@/components/Segments";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { Data } from "@/lib/types";
import { useMutations } from "@/lib/useData";
import { canFin, canPerm, myPoints, useAccess } from "@/lib/access";
import { sliceData } from "@/lib/points";
import { fade } from "@/lib/motion";
import { clearHashParams, useHashParams } from "@/lib/go";
import { PeriodCtx } from "./link";
import { prevList } from "./base";
import { makeCtx } from "./cost";
import { buildAnalytics } from "./logic";
import { FIN_ALL } from "./fin";
import { ALL_IDS, METRICS, MHINT } from "./texts";
import { analyticsSheets, fname } from "./exports";
import { saveXlsx } from "./xl";
import { useFlt } from "./filter";
import { AnHead } from "./AnFilter";
import { Empty } from "./parts";
import { HintCtx, RowHCtx } from "./Puzzle";
import { Strip } from "./Strip";
import { TabRevenue } from "./TabRevenue";
import { TabGoods } from "./TabGoods";
import { TabFin } from "./TabFin";
import { TabCash, TabChecks, TabPoints, TabProfit } from "./TabMore";
import type { TabIn } from "./tabs";
import { dShort, pl } from "./util";

const OFFKEY = "an.hints";
const SELKEY = "an.off";
const TABKEY = "an.tab";
// выбор показателей не-админа хранится только в браузере (настройки в базе пишет админ)
const readSel = (): number[] | null => { try { const v = JSON.parse(localStorage.getItem(SELKEY) || "null"); return Array.isArray(v) ? v.filter((x) => typeof x === "number") : null; } catch { return null; } };
const readHints = () => { try { return localStorage.getItem(OFFKEY) !== "0"; } catch { return true; } };

const TABS = [["rev", "Выручка и темп"], ["pts", "Точки"], ["chk", "Чеки"], ["cash", "Касса и оплаты"], ["goods", "Товары"], ["profit", "Прибыль и скидки"], ["fin", "Финансы"]] as const;
type TabKey = (typeof TABS)[number][0];
// ограниченной роли без права не показываем: касса и деньги (20–27) — без cash_view, расходы дня (23–25) — без exp_view;
// прибыль и маржа (36–39, 59) — никогда: себестоимость ограниченным ролям не приходит, цифры были бы ложными;
// «Финансы» (60–70, FIN_ALL) — только при canFin (владелец; админ с правом fin), в settings/analytics3.off не пишутся никогда
const NO_CASH = [20, 21, 22, 25, 26, 27], NO_EXP = [23, 24, 25], NO_COST = [36, 37, 38, 39, 59];
// «Выручка на сотрудника» (71) — только владельцу и админу: ограниченным ролям «Платежи» (штат) не приходят, вместо цифр были бы нули
const NO_STAFF = [71];
// «Финансы»: свои переключатели показателей хранятся только в браузере (в общую настройку не пишутся)
const FINKEY = "an.finOff";
const readFinOff = (): number[] => { try { const v = JSON.parse(localStorage.getItem(FINKEY) || "[]"); return Array.isArray(v) ? v.filter((x) => FIN_ALL.includes(x)) : []; } catch { return []; } };
const readTab = (): TabKey => { try { const v = localStorage.getItem(TABKEY); return TABS.some(([k]) => k === v) ? (v as TabKey) : "rev"; } catch { return "rev"; } };

export function AnalyticsPage({ d }: { d: Data }) {
  const acc = useAccess();
  const [F, setF] = useFlt();
  // у роли с точками просмотра выбрана основная точка: данные только её (касса и расходы тогда не смешиваются с чужими)
  const multi = !acc.isAdmin && acc.viewPoints.length > 0, onMainPt = multi && !!acc.point && F.point === acc.point;
  // ограниченная роль: в переключателе и по точкам — только её точки (основная и точки просмотра); данные других точек и так не приходят
  const c = useMemo(() => makeCtx(acc.isAdmin ? d : { ...(onMainPt ? sliceData(d, [acc.point as string]) : d), points: myPoints(acc, d.points) }), [d, acc, onMainPt]);
  const mu = useMutations();
  const [pgCat, setPgCat] = useState("Оправы");
  const [hintsOn, setHints] = useState(readHints);
  const [pickOpen, setPickOpen] = useState(false);
  const [tab, setTabS] = useState<TabKey>(readTab);
  const adm = acc.isAdmin;
  const [loc, setLoc] = useState<number[] | null>(null), [own, setOwn] = useState<number[] | null>(readSel), [finOff, setFinOff] = useState<number[]>(readFinOff);
  const off = loc ?? (adm ? c.analyticsOff : own) ?? [];
  // касса и расходы — только своей точки: у роли с точками просмотра — когда в переключателе выбрана основная точка
  const ownPt = !multi || onMainPt;
  const cashOk = adm || (canPerm(acc, "cash_view") && ownPt), expOk = adm || canPerm(acc, "exp_view");
  const finOk = canFin(acc);
  const deny = useMemo(() => new Set([...(finOk ? [] : FIN_ALL), ...(adm ? [] : [...NO_COST, ...NO_STAFF, ...(cashOk ? [] : NO_CASH), ...(expOk && ownPt ? [] : NO_EXP)])]), [adm, finOk, cashOk, expOk, ownPt]);
  const sel = useMemo(() => new Set(ALL_IDS.filter((i) => !deny.has(i) && !(FIN_ALL.includes(i) ? finOff.includes(i) : off.includes(i)))), [off, deny, finOff]);
  const mainOn = useMemo(() => [...sel].some((i) => !FIN_ALL.includes(i)), [sel]);
  // вкладки: «Касса и оплаты» — при cash_view, «Прибыль и скидки» — при exp_view (у владельца и админа — все)
  const tabs = TABS.filter(([k]) => (k !== "cash" || cashOk) && (k !== "profit" || expOk) && (k !== "fin" || finOk));
  const tabOn = tabs.some(([k]) => k === tab) ? tab : "rev";
  const m = useMemo(() => buildAnalytics(c, F, (id) => sel.has(id), pgCat), [c, F, sel, pgCat]);

  // высота ряда пазла от высоты окна: четыре ряда помещаются на экран (150–200 px); при прокрутке не пересчитываем
  const bodyRef = useRef<HTMLDivElement>(null), rootRef = useRef<HTMLDivElement>(null), [rh, setRh] = useState<number | null>(null);
  useEffect(() => {
    const calc = () => {
      const el = bodyRef.current; if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setRh(Math.round(Math.max(150, Math.min(184, ((window.innerHeight - top) / uiZ() - 40 - 3 * 14) / 4))));
    };
    calc();
    window.addEventListener("resize", calc);
    const ro = new ResizeObserver(calc); if (rootRef.current) ro.observe(rootRef.current);
    return () => { window.removeEventListener("resize", calc); ro.disconnect(); };
  }, [tab, m.empty, sel.size]);
  const setTab = (k: string) => { setTabS(k as TabKey); try { localStorage.setItem(TABKEY, k); } catch { /* нет хранилища */ } };
  // ссылка из другого раздела: #analytics?tab=chk&from=2026-11-01&to=2026-11-27&point=Премиум
  const hp = useHashParams();
  useEffect(() => {
    if (![...hp.keys()].length) return;
    const t = hp.get("tab"), from = hp.get("from") || "", to = hp.get("to") || "", pt = hp.get("point"), ok = (s: string) => /^20\d{2}-\d{2}-\d{2}$/.test(s) && new Date(s + "T00:00:00Z").toJSON()?.slice(0, 10) === s; // настоящая дата
    if (t && tabs.some(([k]) => k === t)) setTab(t);
    if (ok(from) && ok(to) && from <= to) setF({ from, to, preset: "custom" });
    if (pt && c.points.includes(pt)) setF({ point: pt });
    clearHashParams();
  }, [hp]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveSel = async (next: Set<number>) => {
    // «Финансы» в общую настройку не пишем: иначе админ без права fin выключил бы группу владельцу — только в этом браузере
    if (finOk) { const f = FIN_ALL.filter((i) => !next.has(i)); setFinOff(f); try { localStorage.setItem(FINKEY, JSON.stringify(f)); } catch { /* нет хранилища */ } }
    const o = ALL_IDS.filter((i) => !next.has(i) && !FIN_ALL.includes(i));
    if (!adm) { setOwn(o); try { localStorage.setItem(SELKEY, JSON.stringify(o)); } catch { /* нет хранилища */ } return; }
    setLoc(o);
    try { await mu.putDoc("settings", "analytics3", { off: o }); } catch { toast.error("Не удалось сохранить выбор показателей"); } finally { setLoc(null); }
  };
  const toggleHints = (v: boolean) => { setHints(v); try { localStorage.setItem(OFFKEY, v ? "1" : "0"); } catch { /* нет хранилища */ } };
  const xlsx = async () => {
    const sh = analyticsSheets(c, F); if (!sh) { toast.error("Нет данных за выбранный период."); return; }
    try { await saveXlsx(sh, fname(c, F, "analitika", "xlsx")); toast.success("Файл скачан"); } catch (e) { toast.error("Не удалось выгрузить: " + String(e)); }
  };

  const pv = prevList(c, F);
  const sub = m.empty ? undefined : `${dShort(m.r.from)}–${dShort(m.r.to)} · ${m.r.days} дн. · ` + (pv ? `к ${dShort(pv.from)}–${dShort(pv.to)}` : "без сравнения");
  const tip = (label: string, node: ReactNode) => <Tooltip><TooltipTrigger asChild>{node}</TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
  const actions = (
    <>
      {tip("Показатели", <Button variant="secondary" size="icon-lg" className="size-10 rounded-full" aria-label="Показатели" onClick={() => setPickOpen(true)}><SlidersHorizontal /></Button>)}
      {tip(hintsOn ? "Пояснения включены" : "Пояснения выключены", <Button variant="secondary" size="icon-lg" className={"size-10 rounded-full " + (hintsOn ? "bg-primary/15 text-primary" : "")} aria-label="Пояснения" aria-pressed={hintsOn} onClick={() => toggleHints(!hintsOn)}><Info /></Button>)}
      {(adm || canPerm(acc, "export")) && tip("Выгрузить Excel", <Button variant="secondary" size="icon-lg" className="size-10 rounded-full" aria-label="Выгрузить Excel" onClick={xlsx}><FileSpreadsheet /></Button>)}
    </>
  );

  const T: TabIn = { c, F, m, on: (id) => sel.has(id), card: (id) => m.cards.find((x) => x.id === id), wid: (id) => m.widgets.find((w) => w.ids.includes(id)), pgCat, setPgCat };

  const picker = (
    <Sheet open={pickOpen} onOpenChange={setPickOpen}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-5 sm:max-w-lg">
        <SheetTitle className="text-[17px] font-bold">Показатели</SheetTitle>
        <SheetDescription className="mb-4 text-[13px]">Включено {sel.size} из {ALL_IDS.filter((i) => (finOk || !FIN_ALL.includes(i)) && (adm || !NO_STAFF.includes(i))).length}. Выключенный показатель не рисуется; если во вкладке что-то выключено, блоки встают в обычную сетку без соединений.</SheetDescription>
        <div className="flex flex-col gap-5">
          {METRICS.map(([g, all]) => [g, all.filter(([id]) => !deny.has(id))] as const).filter(([, items]) => items.length).map(([g, items]) => (
            <div key={g}>
              <div className="mb-2 text-[11px] font-semibold tracking-[.08em] text-muted-foreground uppercase">{g}</div>
              <div className="grid gap-y-2.5">
                {items.map(([id, nm]) => (
                  <label key={id} className="flex cursor-pointer items-start gap-3">
                    <Switch checked={sel.has(id)} onCheckedChange={(v) => { const s = new Set(sel); if (v) s.add(id); else s.delete(id); saveSel(s); }} aria-label={nm} className="mt-0.5" />
                    <span className="min-w-0 text-[13.5px] leading-snug">{nm}{MHINT[id] && <small className="block text-[12px] text-muted-foreground">{MHINT[id]}</small>}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pb-2">
            <Button variant="secondary" onClick={() => saveSel(new Set(ALL_IDS))}>Включить все</Button>
            <Button variant="secondary" onClick={() => saveSel(new Set())}>Выключить все</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );

  return (
    <PeriodCtx.Provider value={m.empty ? null : { from: m.r.from, to: m.r.to, point: F.point !== "all" ? F.point : undefined }}>
    <HintCtx.Provider value={hintsOn}>
      <RowHCtx.Provider value={rh}>
      <div ref={rootRef} className="flex flex-col gap-3.5">
        <AnHead c={c} F={F} set={setF} sub={sub} actions={actions} />
        {picker}
        {tabOn === "fin" ? (
          <>
            <Segments aria-label="Вкладки аналитики" items={tabs.map(([key, label]) => ({ key, label }))} value={tabOn} onChange={setTab} />
            <motion.div ref={bodyRef} key={tabOn} {...fade}><TabFin c={c} on={(id) => sel.has(id)} /></motion.div>
          </>
        ) : m.empty ? (
          <>
            {finOk && <Segments aria-label="Вкладки аналитики" items={tabs.map(([key, label]) => ({ key, label }))} value={tabOn} onChange={setTab} />}
            <Empty>Для аналитики нужны продажи за выбранный период. Внесите их на вкладке «Продажи».</Empty>
          </>
        ) : !mainOn ? (
          <>
            {finOk && <Segments aria-label="Вкладки аналитики" items={tabs.map(([key, label]) => ({ key, label }))} value={tabOn} onChange={setTab} />}
            <Empty>Все показатели выключены. Включите нужные в «Показатели».</Empty>
          </>
        ) : (
            <>
              <Strip T={T} />
              <Segments aria-label="Вкладки аналитики" items={tabs.map(([key, label]) => ({ key, label }))} value={tabOn} onChange={setTab} />
              <motion.div ref={bodyRef} key={tabOn} {...fade}>
                {tabOn === "rev" ? <TabRevenue T={T} /> : tabOn === "goods" ? <TabGoods T={T} /> : tabOn === "pts" ? <TabPoints T={T} /> : tabOn === "chk" ? <TabChecks T={T} /> : tabOn === "cash" ? <TabCash T={T} /> : <TabProfit T={T} />}
              </motion.div>
            </>
          )}
      </div>
      </RowHCtx.Provider>
    </HintCtx.Provider>
    </PeriodCtx.Provider>
  );
}
