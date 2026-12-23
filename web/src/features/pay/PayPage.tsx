// Раздел «Платежи»: пазл — полоса итогов, список по неделям с рукавом, правая колонка блоков, календарь с прогнозом;
// ниже — «Долги и деньги» и зарплаты (высота по содержимому); настройка и редактор — в боковых листах.
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { CalendarPlus, FileSpreadsheet, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Chip, Piece, Puzzle, RowHCtx, Scroll } from "../analytics/Puzzle";
import { DUR, EASE, fade } from "@/lib/motion";
import { useIsPhone, uiZ } from "@/lib/useMedia";
import type { Data, PayItem, PayMark } from "@/lib/types";
import { useMutations } from "@/lib/useData";
import { MN, addM, baseAmount, dDiff, dLong, debtOf, dim, dueLeft, fmt, freezePatch, isOn, list, mName, monthRows, pl, todayTash, totals, type FreezeLayer, type MonthRow } from "./logic";
import { MonthList } from "./MonthList";
import { PayStrip } from "./Strip";
import { ByCat, Debts, Soon, Source } from "./Side";
import { Money } from "./Money";
import { Settings } from "./Settings";
/** плитка «Долги и деньги» спрятана по слову владельца 07.12.2026 («пока что убери»); вернуть — поставить true */
const SHOW_MONEY = false;
import { Editor } from "./Editor";
import { Salary } from "./Salary";
import { KpiSettings } from "./KpiSettings";
import { MasterSettings } from "./MasterSettings";
import { masterCfgOf, masterToggle, masterWhere, type MasterLine } from "./masterLogic";
import { AdvanceSheet } from "./Advance";
import { advMonthOk } from "./advLogic";
import { useAccess } from "@/lib/access";
import { PayCalendar } from "./PayCalendar";
import { forecast, startBalances } from "./forecast";

const ls = { get: (k: string, d: string) => { try { return localStorage.getItem("kassa-web.pay." + k) ?? d; } catch { return d; } }, set: (k: string, v: string) => { try { localStorage.setItem("kassa-web.pay." + k, v); } catch { /* нет хранилища */ } } };

export function PayPage({ d }: { d: Data }) {
  const T = todayTash(), phone = useIsPhone();
  const [M, setM] = useState(() => ls.get("m", "") || T.slice(0, 7));
  const [view, setView] = useState<"all" | "late" | "ok">("all");
  const [open, setOpen] = useState<string | null>(null), [setsOpen, setSetsOpen] = useState(false), [foldKey, setFoldKey] = useState(0);
  const [edit, setEdit] = useState<string | null>(null), [newKind, setNewKind] = useState<PayItem["kind"]>("fixed"), [newDate, setNewDate] = useState("");
  const [kpiOpen, setKpiOpen] = useState(false), [masterOpen, setMasterOpen] = useState(false);
  const [sel, setSel] = useState(""), [sOpen, setSOpen] = useState<string | null>(null), [advId, setAdvId] = useState<string | null>(null);
  const { isAdmin } = useAccess();
  const [tab, setTab] = useState<PayItem["kind"]>(() => (ls.get("tab", "fixed") as PayItem["kind"]));
  // высота ряда пазла от высоты окна: четыре ряда помещаются на экран (192–204 px)
  const bodyRef = useRef<HTMLDivElement>(null), rootRef = useRef<HTMLDivElement>(null), [rh, setRh] = useState<number | null>(null);
  useEffect(() => {
    const calc = () => { const el = bodyRef.current; if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY; setRh(Math.round(Math.max(192, Math.min(204, ((window.innerHeight - top) / uiZ() - 40 - 3 * 14) / 4)))); };
    calc(); window.addEventListener("resize", calc);
    const ro = new ResizeObserver(calc); if (rootRef.current) ro.observe(rootRef.current);
    return () => { window.removeEventListener("resize", calc); ro.disconnect(); };
  }, []);
  const mu = useMutations();
  const rows = useMemo(() => monthRows(d, M, T), [d, M, T]);
  const t = totals(rows), next = rows.find((r) => r.st !== "ok" && r.due >= T);
  const debts = useMemo(() => list(d).filter((it) => it.kind === "debt" && isOn(it)).map((it) => ({ it, ...debtOf(d, it, T) })), [d, T]);
  const go = (m: string) => { setM(m); ls.set("m", m === T.slice(0, 7) ? "" : m); setOpen(null); };
  const err = (e: unknown): void => { toast.error("Не удалось сохранить: " + (e instanceof Error ? e.message : String(e))); };
  const run = (p: Promise<void>, ok?: string): Promise<void> => p.then(() => { if (ok) toast.success(ok); }).catch(err);

  // раскрыть строку: если она за границей свёртки списка — раскрыть Fold, затем плавно прокрутить к ней
  const reveal = (id: string, all?: boolean) => {
    const L = all ? rows : listRows;
    if (L.findIndex((r) => r.it.id === id) >= 8) { try { localStorage.setItem("kassa-web.fold.pay.list", "1"); } catch { /* нет хранилища */ } setFoldKey((k) => k + 1); }
    setOpen(id);
    setTimeout(() => document.getElementById("pay-row-" + id)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 120);
  };
  const onPlan = (id: string, v: number | null) => { const it = d.items[id]; const base = baseAmount(d, it, M).a;
    run(mu.putMark(id, M, { plan: v == null || Math.round(v) === base ? null : Math.round(v) }), v == null ? "Сумма месяца сброшена" : `Сумма на ${MN[+M.slice(5, 7) - 1].toLowerCase()} сохранена`); };
  const onPaid = (r: MonthRow, v: number | null) => { const man = v == null ? null : Math.max(0, Math.round(v) - r.auto);
    run(mu.putMark(r.it.id, M, { amount: man || null, date: M === T.slice(0, 7) ? T : r.due }), "Оплата сохранена"); };
  // onlyDue — отметить только то, что уже пора платить (работа мастера идущего месяца остаётся копиться)
  const onToggle = (r: MonthRow, onlyDue = false) => {
    if (r.st === "ok" && r.auto && !r.man) { onOpen(r.it.id); return; }
    const un = r.st === "ok" && r.man > 0;
    run(mu.putMark(r.it.id, M, un ? { amount: null } : { amount: Math.max(0, r.am.a - r.auto - (onlyDue ? r.notDue || 0 : 0)) || r.am.a, date: M === T.slice(0, 7) ? T : r.due }), un ? "Отметка снята" : "Оплата отмечена");
  };
  const onChange = (it: PayItem, patch: Partial<PayItem>) => run(mu.putItem(it.id, { ...it, ...patch }));
  const addNew = (k: PayItem["kind"]) => { setNewKind(k); setNewDate(""); setEdit("new"); };
  // разовый платёж на дату: из календаря — выбранный день, из шапки — сегодня или первый день будущего месяца
  const planOn = (date: string) => { setNewKind("plan"); setNewDate(date); setEdit("new"); };
  const onAdj = (id: string, next: NonNullable<PayMark["adj"]>) => run(mu.putMark(id, M, { adj: next.length ? next : null }), "Сохранено");
  // KPI и работа мастера: зафиксировать месяц живым расчётом — одной записью на строку; only — обновить только свой слой; снять фиксацию — обоих сразу
  const onFreeze = (rs: MonthRow[], only?: FreezeLayer) => {
    const L = rs.flatMap((r) => { const p = freezePatch(r, Date.now(), only); return p ? [{ r, p }] : []; });
    if (!L.length) { toast.error("За этот месяц расчёта начислений нет"); return; }
    run(Promise.all(L.map(({ r, p }) => mu.putMark(r.it.id, M, p))).then(() => undefined), only ? "Сумма месяца обновлена" : L.some((x) => x.p.master) ? "Начисления месяца зафиксированы" : "KPI зафиксирован");
  };
  const onUnfreeze = (r: MonthRow) => run(mu.putMark(r.it.id, M, { kpi: null, master: null }), "Фиксация снята");
  // чек мастера: «считать / не считать» — ключ чека в settings/master (skip, force); в ответе — в какой месяц он попал
  const onMasterCheck = (lines: MasterLine[], on: boolean) => {
    const cfg = masterCfgOf(d); if (!cfg) return;
    const next = masterToggle(d, cfg, lines, on, T), w = masterWhere(d, next, lines[0].key), m = w.M ? mName(w.M).toLowerCase() : "";
    const text = !w.M ? "Чек не считается" : `${on ? "Чек считается" : "Чек снова считается автоматически"}: ${fmt(w.sum)} за ${m}` + (w.frozen ? ". Месяц зафиксирован — нажмите «Взять» в строке мастера" : "");
    run(mu.putDoc("settings", "master", { ...next, updatedAt: Date.now() }), text);
  };
  // Excel грузится только по нажатию — сайт остаётся лёгким
  const xlsx = async () => {
    try {
      const X = await import("xlsx");
      const ST: Record<string, string> = { ok: "Оплачено", part: "Частично", late: "Просрочено", today: "Сегодня", soon: "Впереди" };
      const ws = X.utils.json_to_sheet(rows.map((r) => ({ "День": r.due, "Платёж": r.it.name, "Откуда": r.it.src, "Точка": r.it.point || "", "Сумма": r.am.a, "Оплачено": r.paid, "Осталось": r.left, "Статус": ST[r.st] })));
      const ws2 = X.utils.json_to_sheet(debts.map((x) => ({ "Долг": x.it.name, "Всего": x.total || null, "Погашено": x.paid, "Осталось": x.left })));
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Платежи " + M); X.utils.book_append_sheet(wb, ws2, "Долги");
      X.writeFile(wb, `Платежи ${mName(M)}.xlsx`); toast.success("Файл скачан");
    } catch (e) { toast.error("Не удалось выгрузить: " + String(e)); }
  };

  const mi = MN[+M.slice(5, 7) - 1].toLowerCase();
  const lateSum = rows.filter((r) => r.st === "late").reduce((s, r) => s + dueLeft(r), 0);
  const shown = view === "late" ? rows.filter((r) => r.st === "late") : view === "ok" ? rows.filter((r) => r.st === "ok") : rows;
  // месяцы для переключателя: пять назад и два вперёд от сегодняшнего, плюс выбранный (ряд прокручивается)
  const lo = M < addM(T.slice(0, 7), -5) ? M : addM(T.slice(0, 7), -5), hi = M > addM(T.slice(0, 7), 2) ? M : addM(T.slice(0, 7), 2);
  const months: string[] = []; for (let x = lo; x <= hi; x = addM(x, 1)) months.push(x);

  const cur = M === T.slice(0, 7);
  const lateDays = Math.max(0, ...rows.filter((r) => r.st === "late").map((r) => dDiff(r.due, T)));
  const toEnd = dDiff(T, M + "-" + String(dim(M)));
  const salRows = useMemo(() => rows.filter((r) => r.it.cat === "salary"), [rows]);
  const grouped = view === "all" && salRows.length >= 2, listRows = grouped ? shown.filter((r) => r.it.cat !== "salary") : shown;
  const advRow = advId ? salRows.find((r) => r.it.id === advId) || null : null;
  const toSalary = (id?: string) => { if (id) setSOpen(id); setTimeout(() => document.getElementById("pay-salary")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120); };
  const onOpen = (id: string) => { if (d.items[id]?.cat === "salary" && salRows.length >= 2) { toSalary(id); return; } setView("all"); reveal(id, true); };
  const start = useMemo(() => startBalances(d), [d]);
  const fc = useMemo(() => forecast(d, T, M, start.cash, start.bank, start.bankDay), [d, T, M, start]);
  const selDay = sel.startsWith(M) ? sel : T.startsWith(M) ? T : M + "-01";
  const filter = (
    <Segments size="sm" aria-label="Вид списка" value={view} onChange={(k) => setView(k as typeof view)}
      items={[{ key: "all", label: "Все" }, { key: "late", label: "Просроченные", badge: t.late }, { key: "ok", label: "Оплаченные", badge: t.okN }]} />
  );
  const empty = <p className="rounded-2xl bg-muted/50 p-4 text-[13.5px] text-muted-foreground">{rows.length ? "В этом виде платежей нет." : "В этом месяце платежей нет. Добавьте кредит, аренду, налоги и зарплаты — они будут появляться каждый месяц сами."}</p>;
  const kindN = (k: string) => list(d).filter((it) => it.kind === k).length;
  // трёхцветная полоса «итого»: оплачено / осталось / просрочено
  const rest = Math.max(0, t.left - lateSum), seg = [[t.paid, "var(--plus)"], [rest, "var(--warn)"], [lateSum, "var(--minus)"]] as const, segT = seg.reduce((s, x) => s + x[0], 0) || 1;
  const pct = t.tot ? Math.round((t.paid / t.tot) * 100) : 0;

  return (
    <div ref={rootRef} className="flex flex-col gap-3.5">
      <PageHead eyebrow="Обязательные платежи" title="Платежи" sub="Кредит, аренда, налоги, зарплаты и долги"
        actions={<>
          <Segments aria-label="Месяц" items={months.map((x) => ({ key: x, label: mName(x) }))} value={M} onChange={go} />
          <Button variant="secondary" size="lg" onClick={xlsx} aria-label="Выгрузить Excel"><FileSpreadsheet /><span className="sm:hidden">Excel</span></Button>
          <Button variant="secondary" size="lg" onClick={() => planOn(M === T.slice(0, 7) ? T : M + "-01")}><CalendarPlus /><span className="max-sm:hidden">Запланировать платёж</span><span className="sm:hidden">Запланировать</span></Button>
          <Button size="lg" onClick={() => addNew(tab)}><Plus />Платёж</Button>
        </>} />

      <PayStrip total={t.tot} paid={t.paid} left={t.left} late={t.late} lateSum={lateSum}
        allChip={`${rows.length} ${pl(rows.length, "платёж", "платежа", "платежей")}`}
        okChip={<Chip tone="up">{t.okN} из {rows.length}</Chip>}
        sub={!t.left ? "всё оплачено" : cur && toEnd >= 0 ? `${toEnd} ${pl(toEnd, "день", "дня", "дней")} до конца` : next ? `ближайший — ${dLong(next.due)}` : "срок прошёл"}
        lateChip={t.late ? <Chip tone="bad">{t.late} · до {lateDays} дн.</Chip> : "просрочек нет"} />

      <RowHCtx.Provider value={rh}>
        <motion.div ref={bodyRef} {...fade}>
          <Puzzle pf jd jp={false}>
            <Piece d={[0, 0, 7, 3]} m={[6, 520]} f={[2, 0]} join="a-top" title={`Платежи · ${mi}`} right={phone ? undefined : filter}>
              {phone && <div className="min-w-0">{filter}</div>}
              <Scroll>
                {listRows.length || grouped
                  ? <MonthList foldKey={foldKey} d={d} M={M} T={T} rows={listRows} group={grouped ? { n: salRows.length, left: salRows.reduce((s, r) => s + r.left, 0), late: salRows.filter((r) => r.st === "late").length, onOpen: () => toSalary() } : undefined} open={open} setOpen={setOpen} onPlan={onPlan} onPaid={onPaid} onToggle={(r) => onToggle(r)}
                    onReset={(id) => run(mu.putMark(id, M, { plan: null }), "Вернула общую сумму")} onEdit={setEdit} />
                  : empty}
              </Scroll>
            </Piece>
            <Piece d={[0, 3, 4, 1]} m={[3, 150]} f={[2, 150]} join="a-sleeve" title="Итого за месяц" note={`оплачено ${pct}%`} spread>
              <div className="flex items-end justify-between gap-3"><span className="pz-vh @max-[639px]/main:!text-[28px] @max-[340px]/main:!text-[22px]">{fmt(t.tot)}</span>
                <span className="pz-s pb-1">{t.left ? <>осталось <b className="num text-warn">{fmt(t.left)}</b></> : "всё оплачено"}</span></div>
              <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`Оплачено ${fmt(t.paid)}, осталось ${fmt(rest)}, просрочено ${fmt(lateSum)}`}>
                {seg.map(([v, c], i) => v > 0 && <motion.i key={i} className="block h-full" style={{ background: c }} initial={{ width: 0 }} animate={{ width: `${(v / segT) * 100}%` }} transition={{ duration: DUR.slow, ease: EASE.out }} />)}
              </div>
            </Piece>
            <Piece d={[4, 3, 3, 1]} m={[3, 150]} f={[2, 130]} title="Настройка" spread
              right={<button type="button" onClick={() => setSetsOpen(true)} aria-label="Открыть настройку платежей" title="Настройка платежей" className="grid size-9 max-sm:size-10 place-items-center rounded-xl bg-muted text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/50"><Pencil className="size-4" /></button>}>
              <div className="flex gap-5">
                {([["fixed", "постоянных"], ["plan", "разовых"], ["debt", "долга"]] as const).map(([k, l]) => <div key={k} className="flex flex-col"><b className="num text-[28px] leading-none font-extrabold">{kindN(k)}</b><small className="mt-1 text-xs text-muted-foreground">{l}</small></div>)}
              </div>
            </Piece>
            <Soon rows={rows} T={T} cur={cur} onOpen={onOpen} onToggle={(r) => onToggle(r, true)} />
            <Debts debts={debts} points={d.points} onEdit={setEdit} onAdd={() => addNew("debt")} />
            <ByCat rows={rows} />
            <Source rows={rows} mi={mi} />
            <PayCalendar d={d} M={M} T={T} rows={rows} fc={fc} sel={selDay} setSel={setSel} onPlan={planOn} onOpen={onOpen} />
          </Puzzle>
        </motion.div>
        {/* зарплаты (и спрятанная плитка «Долги и деньги») — отдельным блоком: высота по содержимому, растёт вниз */}
        <motion.div {...fade} className="mt-3.5">
          <Puzzle flow className="auto-rows-auto!">
            {SHOW_MONEY && <Money d={d} T={T} start={start} />}
            <Salary d={d} M={M} rows={salRows} T={T} mi={mi} open={sOpen} setOpen={setSOpen} onAdvance={isAdmin && advMonthOk(M, T) ? (r) => setAdvId(r.it.id) : undefined} onAdj={onAdj} onEdit={setEdit} onToggle={(r) => onToggle(r)} onPlan={onPlan} onPaid={onPaid} onReset={(id) => run(mu.putMark(id, M, { plan: null }), "Вернула общую сумму")} onFreeze={isAdmin ? onFreeze : undefined} onRefresh={isAdmin ? (r, only) => onFreeze([r], only) : undefined} onUnfreeze={isAdmin ? onUnfreeze : undefined} onKpiSettings={isAdmin ? () => setKpiOpen(true) : undefined}
              onMasterSettings={isAdmin ? () => setMasterOpen(true) : undefined} onMasterCheck={isAdmin ? onMasterCheck : undefined} />
          </Puzzle>
        </motion.div>
      </RowHCtx.Provider>

      <Sheet open={setsOpen} onOpenChange={setSetsOpen}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-4 max-sm:w-full! max-sm:max-w-none! sm:w-[min(920px,calc(94vw/var(--ui-z)))]! sm:max-w-none!">
          <SheetTitle className="sr-only">Настройка платежей</SheetTitle><SheetDescription className="sr-only">Суммы, дни и источник каждого платежа</SheetDescription>
          <Settings i={0} d={d} tab={tab} setTab={(k) => { setTab(k); ls.set("tab", k); }} onChange={onChange} onEdit={setEdit} onAdd={addNew} />
        </SheetContent>
      </Sheet>
      {isAdmin && <KpiSettings d={d} open={kpiOpen} onClose={() => setKpiOpen(false)} />}
      {isAdmin && <MasterSettings d={d} open={masterOpen} onClose={() => setMasterOpen(false)} />}
      {advRow && <AdvanceSheet key={advRow.it.id + M} d={d} M={M} T={T} r={advRow} onClose={() => setAdvId(null)} />}
      <Editor d={d} M={M} open={edit} newKind={newKind} newDate={newDate} onClose={() => { setEdit(null); setNewDate(""); }}
        onSave={(id, it) => mu.putItem(id, it).then(() => { toast.success("Сохранено"); }).catch((e) => { err(e); throw e; })}
        onDelete={(id) => mu.delItem(id).then(() => { toast.success("Платёж удалён"); }).catch(err)} />
    </div>
  );
}
