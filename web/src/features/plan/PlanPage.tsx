// Раздел «План»: план месяца, темп по дням, недели, точки и продавцы, настройка плана.
// Ограниченная роль (право plan_view) — только просмотр по своим точкам: план приходит урезанным (без безубыточности,
// продавцов и бонусов), настройки и Excel без права export скрыты; с точками просмотра — переключатель точек.
import { uiZ } from "@/lib/useMedia";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CalendarDays, Clock, FileSpreadsheet, Settings2, TrendingUp, UserCheck, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import type { Data } from "@/lib/types";
import { canPerm, useAccess } from "@/lib/access";
import { sliceData, usePointSel } from "@/lib/points";
import { PointSwitch } from "@/components/PointSwitch";
import { cn } from "@/lib/utils";
import { land } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/Card";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Glow, IconBox, type Tone } from "@/components/TileDeco";
import { todayTash } from "../kassa/logic";
import { Piece, Puzzle, RowHCtx, useFillRow } from "../analytics/Puzzle";
import { Ring, Spark } from "./parts";
import { DaysChart, WeeksTable, mln1 } from "./Charts";
import { BeText, Points } from "./Points";
import { PlanSettings } from "./Settings";
import { BE_VAR_KEY, Payback, readBeVar } from "./Payback";
import type { BeVarKey } from "./beLogic";
import { beMonthOf, beThresholds } from "./beLogic";
import { dShort, fmt, fmtM, monthEnd, monthTitle, pctF, plCls, plural, planBe, planBeFrom, planDayBars, planMonth, planMonths, planPoints, planStatus, planWeeks, sumOf, planEnv } from "./logic";

/** статус плана → цвет героя полосы: с запасом — зелёный, в пределах — бренд, отстаём — коралл */
const HERO = { ok: "g", mid: "b", bad: "c" } as const;
/** сумма короткой записью: «44,1 млн», мелкие — целиком */
const short = (n: number) => (Math.abs(n) >= 1e9 ? fmt(Math.round(n / 1e6)) + " млн" : Math.abs(n) >= 1e6 ? mln1(n) + " млн" : fmt(n));
/** свечение блока (фон поверх цвета блока): успех / предупреждение */
const GLOW = { plus: "[background-image:radial-gradient(circle_at_100%_0%,color-mix(in_srgb,var(--plus)_20%,transparent),transparent_62%)]", warn: "[background-image:radial-gradient(circle_at_100%_0%,color-mix(in_srgb,var(--warn)_22%,transparent),transparent_62%)]" } as const;

/** плитка полосы: сколько колонок занимает на телефоне (sp из 2), планшете (sm из 6) и компьютере (sd из 12) */
function Cap({ sp, sm, sd, tone, glow, icon, label, children }: { sp: number; sm: number; sd: number; tone?: "b" | "c" | "g"; glow?: Tone; icon?: LucideIcon; label: string; children: ReactNode }) {
  return (
    <section className="pz-i pz-t" data-tone={tone} style={{ "--sp": sp, "--sm": sm, "--sd": sd } as CSSProperties}>
      <div className="pz-in isolate">
        {glow && <Glow tone={glow} />}
        {icon && glow && <span className="absolute top-3 right-3 @max-[1499px]/main:hidden"><IconBox icon={icon} tone={glow} /></span>}
        <span className={cn("pz-lbl", tone && "!text-white/90")}>{label}</span>
        {children}
      </div>
    </section>
  );
}

export function PlanPage({ d }: { d: Data }) {
  const stripRef = useRef<HTMLDivElement>(null);
  useFillRow(stripRef, "--sm", "--sms", "--spf");
  const a = useAccess(), lim = !a.isAdmin, ps = usePointSel(a, d.points), selKey = ps.sel.join();
  // у ограниченной роли — только выбранные точки (продажи и план суммой по ним)
  const today = todayTash(), env = useMemo(() => (lim ? { ...planEnv(sliceData(d, ps.sel), today), points: ps.sel } : planEnv(d, today)), [d, today, lim, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const canXlsx = !lim || canPerm(a, "export");
  const ms = useMemo(() => planMonths(env), [env]);
  const [sel, setSel] = useState(""), month = sel && ms.includes(sel) ? sel : today.slice(0, 7);
  const { K, total, S } = useMemo(() => planMonth(env, month), [env, month]);
  // выход в ноль точек: порог — из «Окупаемости» (с кредитом); у ограниченной роли и без платежей — снимок плана месяца, если он есть
  const [bev, setBev] = useState<BeVarKey>(readBeVar);
  const pickBev = (v: BeVarKey) => { setBev(v); try { localStorage.setItem(BE_VAR_KEY, v); } catch { /* память браузера недоступна */ } };
  const be = useMemo(() => { const r = lim ? null : beMonthOf(d, month, today); return r && r.on ? planBeFrom(env, month, beThresholds(r, bev), K) : planBe(env, month, K); }, [d, env, month, K, lim, today, bev]);
  const [open, setOpen] = useState(() => !planMonth(env, today.slice(0, 7)).total); // форма открыта сразу, если план текущего месяца ещё не задан
  const view = useMemo(() => {
    if (!total || !S) return null;
    const { byD, tgt, bars } = planDayBars(env, K, total);
    return { tgt, bars, weeks: planWeeks(env, K, byD, tgt), points: planPoints(env, K, total), pace: K.done.map((x) => sumOf(K.list.filter((s) => s.date === x))) };
  }, [env, K, total, S]);

  const cls = S ? plCls(K.past ? S.pct : S.fpct) : "bad";
  const left = K.left.length;
  // высота ряда пазла от высоты окна: четыре ряда помещаются на экран (160–184 px)
  const bodyRef = useRef<HTMLDivElement>(null), [rh, setRh] = useState<number | null>(null);
  useEffect(() => {
    const calc = () => { const el = bodyRef.current; if (el) setRh(Math.round(Math.max(160, Math.min(184, ((window.innerHeight - (el.getBoundingClientRect().top + window.scrollY)) / uiZ() - 40 - 3 * 14) / 4)))); };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, [view]);
  const toSettings = () => { setOpen(() => true); setTimeout(() => document.getElementById("plan-settings")?.scrollIntoView({ behavior: "smooth" }), 50); };
  // Excel грузится только по нажатию
  const xlsx = async () => {
    if (!view) return;
    try {
      const X = await import("xlsx");
      const wk = X.utils.json_to_sheet(view.weeks.map((w) => ({ "С": w.from, "По": w.to, "Раб. дней": w.wd, "План": Math.round(w.plan), "Факт": w.fut ? null : Math.round(w.fact), "Разница": w.fut ? null : Math.round(w.diff) })));
      const dy = X.utils.json_to_sheet(view.bars.map((b) => ({ "День": b.d, "Выручка": Math.round(b.v), "Выходной": b.off ? "да" : "" })));
      const pt = X.utils.json_to_sheet(view.points.map((r) => ({ "Точка": r.p, "Продавец": r.seller, "План": Math.round(r.pt), "Факт": Math.round(r.f), "Выполнено, %": r.pt ? Math.round(r.st.pct * 100) : null, "Прогноз, %": r.pt ? Math.round(r.st.fpct * 100) : null, "Чеков": r.n, "Средний чек": Math.round(r.avg) })));
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, wk, "Недели"); X.utils.book_append_sheet(wb, dy, "Дни"); X.utils.book_append_sheet(wb, pt, "Точки");
      X.writeFile(wb, `План ${month}.xlsx`); toast.success("Файл скачан");
    } catch (e) { toast.error("Не удалось выгрузить: " + String(e)); }
  };

  const sub = `${dShort(month + "-01")}–${dShort(monthEnd(month))} · ${K.work.length} ${plural(K.work.length, "рабочий день", "рабочих дня", "рабочих дней")}` + (K.past ? " · месяц закрыт" : K.future ? "" : ` · осталось ${left}`);
  const hint = (t: string) => ({ title: t });

  return (
    <div className="flex flex-col gap-3.5">
      <PageHead title="План месяца" sub={sub} compact
        mid={<div className="flex min-w-0 flex-wrap gap-2"><Segments aria-label="Месяц" items={ms.map((m) => ({ key: m, label: monthTitle(m) }))} value={month} onChange={setSel} /><PointSwitch s={ps} all={d.points} /></div>}
        actions={!lim || canXlsx ? <>
          {!lim && <Button variant="secondary" size="lg" onClick={toSettings}><Settings2 />Настроить план</Button>}
          {canXlsx && <Button variant="secondary" size="lg" onClick={xlsx} disabled={!view}><FileSpreadsheet />Excel</Button>}
        </> : undefined} />

      {!lim && <Payback d={d} env={env} month={month} K={K} varKey={bev} onVar={pickBev} />}

      {!total || !S || !view ? (
        <Card i={0} title="План не задан"><p className="text-[13.5px] text-muted-foreground">План на {monthTitle(month).split(" ")[0]} не задан{lim ? "." : " — откройте «Настроить план» внизу и впишите сумму."}</p>
          {Object.values(be).length > 0 && <div className="mt-3 flex flex-col gap-2">{Object.values(be).map((b) => <div key={b.p} className="flex min-w-0 flex-col gap-0.5"><b className="text-[13.5px]">{b.p}</b><BeText b={b} /></div>)}</div>}</Card>
      ) : (
        <RowHCtx.Provider value={rh}>
          <motion.div ref={stripRef} {...land(0)} className="pz-strip">
            <Cap sp={2} sm={6} sd={5} tone={HERO[cls]} label={`Продано за месяц · ${Math.round(S.pct * 100)}% плана`}>
              <div className="flex min-w-0 items-center gap-4" {...hint(`${pctF(S.pct)} плана выполнено`)}>
                <Ring p={S.pct} size={64} />
                <div className="min-w-0"><div className="pz-vh max-w-full truncate">{fmt(K.fact)}</div><div className="pz-s mt-1 line-clamp-2 !leading-tight !text-white/90">из {fmt(total)} · осталось {fmt(S.need)} · {planStatus(K, S).toLowerCase()}</div></div>
              </div>
            </Cap>
            <Cap sp={1} sm={2} sd={2} glow="brand" icon={TrendingUp} label="Текущий темп">
              <div className="flex items-baseline justify-between gap-2" {...hint(`В рабочий день · ${K.done.length} ${plural(K.done.length, "день", "дня", "дней")} прошло`)}><span className="pz-v">{short(S.pace)}</span>{K.done.length > 1 && <Spark data={view.pace} color="var(--chart-2)" />}</div>
            </Cap>
            <Cap sp={1} sm={2} sd={2} glow="info" icon={CalendarDays} label="Прогноз">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1" {...hint(`Прогноз на конец месяца: вилка ${fmtM(S.fLo)}–${fmtM(S.fHi)}`)}><span className="pz-v">{short(S.forecast)}</span><span className="pz-s num">{pctF(S.fpct)}</span></div>
            </Cap>
            <Cap sp={2} sm={6} sd={3} glow={S.gap >= 0 ? "plus" : "minus"} icon={UserCheck} label="Черта сегодня">
              {K.past || K.future ? <div><span className="pz-v">—</span><div className="pz-s mt-1">{K.past ? "месяц закрыт" : "месяц ещё не начался"}</div></div> : (
                <div className="flex items-center justify-between gap-2" {...hint("Где нужно быть сегодня по плану")}>
                  <span className="pz-v">{short(S.sched)}</span>
                  <span className={cn("num inline-flex h-[26px] shrink-0 items-center rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap", S.gap >= 0 ? "bg-plus-soft text-plus" : "bg-minus-soft text-minus")}><span className="@max-[1499px]/main:hidden">{S.gap >= 0 ? "впереди " : "отстаём "}</span>{S.gap >= 0 ? "+" : "−"}{short(Math.abs(S.gap))}</span>
                </div>
              )}
            </Cap>
          </motion.div>

          <motion.div {...land(1)} ref={bodyRef}>
            <Puzzle pf jd jp={false}>
              <Piece d={[0, 0, 8, 2]} m={[6, 340]} f={[2, 300]} join="a-top" title="Темп по дням" note="выручка дня и план в день" hint="Темп по дням">
                <DaysChart bars={view.bars} tgt={view.tgt} need={!K.past && !K.future ? S.needDay : null} />
              </Piece>
              <Piece d={[0, 2, 5, 2]} m={[6, 260]} f={[2, 0]} join="a-sleeve" title="По неделям" note="млн · пн–сб" hint="По неделям">
                <WeeksTable weeks={view.weeks} />
              </Piece>
              <NeedPiece y={2} label="Нужно в день" icon={Clock} K={K} bridge
                done={S.needDay <= 0} value={fmt(S.needDay) + " сум"} sub={`на ${left} ${plural(left, "рабочий день", "рабочих дня", "рабочих дней")} до конца`} />
              <NeedPiece y={3} label="Нужно в неделю" icon={CalendarDays} K={K}
                done={S.needDay <= 0} value={fmt(S.needWeek) + " сум"} sub="6 рабочих дней, пн–сб" />
              <section className="pz-i !bg-transparent !shadow-none ![--bg:var(--background)]" style={{ "--x": 8, "--y": 0, "--w": 4, "--h": 4, "--mw": 6, "--mh": "0px", "--pw": 2, "--pmh": "0px" } as CSSProperties}>
                <div className="pz-in !p-0"><Points rows={view.points} K={K} points={lim ? d.points : env.points} month={month} be={be} /></div>
              </section>
            </Puzzle>
          </motion.div>
        </RowHCtx.Provider>
      )}
      {!lim && <PlanSettings key={month + "|" + K.c.total + "|" + JSON.stringify(K.shares) + "|" + (((d.rows.settings || {}).plan as { updatedAt?: number } | undefined)?.updatedAt ?? "")} i={view ? 8 + view.points.length : 1} d={d} env={env} cfg={env.cfg} month={month} K={K} open={open} setOpen={setOpen} />}
    </div>
  );
}

/** «Нужно в день / в неделю»: в выемке уголка; при выполненном плане — спокойный блок со свечением успеха, иначе — свечение предупреждения */
function NeedPiece({ y, label, icon, K, bridge, done, value, sub }: { y: number; label: string; icon: LucideIcon; K: { past: boolean }; bridge?: boolean; done: boolean; value: string; sub: string }) {
  const tone: Tone = done ? "plus" : "warn";
  return (
    <Piece d={[5, y, 3, 1]} m={[3, 150]} f={[2, 120]} spread label={label} hint={label} bridge={bridge ? { dir: "v", d: "50%" } : undefined}
      className={K.past ? undefined : GLOW[tone as "plus" | "warn"]} right={<IconBox icon={icon} tone={K.past ? "muted" : tone} />}>
      <div className="min-w-0">
        {K.past ? <span className="pz-v">—</span> : done ? <span className="pz-vx">План выполнен</span> : <span className="pz-vx">{value}</span>}
        <div className="pz-s mt-1.5 truncate">{K.past ? "месяц закрыт" : sub}</div>
      </div>
    </Piece>
  );
}
