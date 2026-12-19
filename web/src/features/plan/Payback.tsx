// «Окупаемость» — первый ряд раздела «План» (владелец и админ): сколько сети и каждой точке нужно продать за месяц, чтобы выйти в ноль,
// из чего это складывается, окупается ли точка сейчас и что будет к концу месяца. Расчёт — beLogic.ts; здесь только вид и запись плана.
import { useMemo, useState } from "react";
import { ChevronDown, Settings2, Target } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/Card";
import { Segments } from "@/components/Segments";
import { Tile, TileLabel } from "@/components/Tile";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import { collapse, useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { Bar } from "./parts";
import { pointColor } from "./Points";
import { PaybackSettings } from "./PaybackSettings";
import { beMonthOf, fmtM1, planFromBe, type BeMonth, type BePoint, type BeStatus, type BeVar, type BeVarKey } from "./beLogic";
import { MONTHS_FULL, buildPlanDoc, fmt, type PlanCalc, type PlanEnv } from "./logic";

export const BE_VAR_KEY = "kassa-web.plan.beVar";
export const readBeVar = (): BeVarKey => { try { return localStorage.getItem(BE_VAR_KEY) === "shared" ? "shared" : "full"; } catch { return "full"; } };
const GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const COL: Record<"ok" | "will" | "no", string> = { ok: "var(--plus)", will: "var(--warn)", no: "var(--minus)" };
const TONE = { ok: "plus", will: "warn", no: "minus" } as const;
const pc = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");
const colorOf = (st: BeStatus) => (st ? COL[st] : "var(--muted-foreground)");
const hint = "Безубыточность: сколько нужно продать за месяц, чтобы выручка покрыла расходы. В расходы входят постоянные платежи из «Платежей» (оклады, аренда, свет, сервисы, прочее), расходы дня и доля общих расходов сети; долги и разовые платежи не входят.";

/** шкала полосы: ноль, продано и прогноз на одной линии */
function scale(v: BeVar, fact: number, fc: number) {
  const top = Math.max(v.need, fact, fc, 1);
  return { v: fact / top, mk: fc / top, at: v.need / top };
}

function Meter({ v, fact, fc, color, h = 8 }: { v: BeVar; fact: number; fc: number; color: string; h?: number }) {
  const s = scale(v, fact, fc);
  return <Bar v={s.v} mk={v.st === "ok" || v.st === null ? null : s.mk} color={color} h={h} be={{ at: s.at, color: "var(--foreground)", label: "ноль" }} />;
}

const Cell = ({ k, v, color }: { k: string; v: string; color?: string }) => (
  <div className="min-w-0"><span className="block truncate text-[11px] leading-tight text-muted-foreground">{k}</span><b className="num block whitespace-nowrap text-[13.5px]" style={color ? { color } : undefined}>{v}</b></div>
);

function phrase(p: BePoint, v: BeVar, past: boolean) {
  if (p.closed) return `${p.p} закрыта`;
  if (v.st === null) return v.need <= 0 ? `${p.p}: расходов нет, в ноль выходить не нужно` : `${p.p}: месяц ещё не начался`;
  if (v.st === "ok") return past ? `${p.p} окупилась` : `${p.p} окупается`;
  if (v.st === "will") return `${p.p} по прогнозу выйдет в ноль к концу месяца`;
  return past ? `${p.p} в ноль не вышла: не хватило ${fmtM1(v.left)}` : `${p.p} пока не окупается: не хватает ${fmtM1(v.left)}`;
}

function PointCard({ res, p, v, varKey, col, i }: { res: BeMonth; p: BePoint; v: BeVar; varKey: BeVarKey; col: string; i: number }) {
  const [open, setOpen] = useState(false), [art, setArt] = useState<string | null>(null), reduce = useReducedMotion();
  const withCredit = varKey === "full", cost = p.fixed + p.common + (withCredit ? p.credit : 0);
  const stc = colorOf(v.st);
  const basis = p.closedIn ? `закрыта ${p.closedIn.slice(8, 10)}.${p.closedIn.slice(5, 7)} — не делятся` : p.basis === "equal" ? "поровну между точками" : p.basis === "cur" ? "по выручке этого месяца" : `по выручке ${pc(p.commonPct)} %`;
  if (p.closed) return (
    <Card i={i} title={p.p}><p className="text-[13.5px] text-muted-foreground">{p.p} закрыта — в расчёт не входит.</p></Card>
  );
  return (
    <Card i={i} title={p.p} note={<span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: col }} />{withCredit ? "с кредитом" : "без кредита"}</span>}>
      <div className="flex flex-col gap-2.5">
        {!(p.empty && v.need <= 0) && <p className="text-[15px] leading-snug font-bold" style={{ color: stc }}>{phrase(p, v, res.past)}</p>}
        {p.empty && v.need <= 0 ? (
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-[13px] text-muted-foreground">Расходов не найдено — заполните «Платежи» или впишите вручную</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Cell k="нужно" v={fmtM1(v.need)} />
              <Cell k="продано" v={fmtM1(p.fact)} color={stc} />
              <Cell k="прогноз" v={res.past ? "—" : fmtM1(p.forecast)} />
            </div>
            <Meter v={v} fact={p.fact} fc={p.forecast} color={stc} />
            {p.empty && <p className="rounded-xl bg-muted/60 px-3 py-2 text-[12.5px] text-muted-foreground">своих расходов не найдено — заполните «Платежи» или впишите вручную</p>}
            <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)}
              className="inline-flex min-h-9 max-sm:min-h-11 w-fit items-center gap-1 rounded text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/50">
              Из чего складывается<ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
            </button>
            <AnimatePresence initial={false}>
              {open && (
                <motion.div {...collapse(!!reduce)} className="overflow-hidden">
                  <div className="flex flex-col gap-1 pb-1">
                    {p.arts.filter((a) => a.value > 0 || a.manual).map((a) => {
                      const on = art === a.key, can = a.rows.length > 0;
                      return (
                        <div key={a.key} className="min-w-0">
                          <button type="button" disabled={!can} aria-expanded={can ? on : undefined} onClick={() => setArt(on ? null : a.key)}
                            className="flex w-full min-w-0 items-baseline justify-between gap-3 rounded py-1 text-left text-[13px] outline-none enabled:hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/50">
                            <span className="min-w-0">{a.name}{a.manual && <em className="ml-1.5 rounded-full bg-primary/12 px-1.5 py-px text-[10.5px] font-semibold text-primary not-italic">вручную</em>}</span>
                            <b className="num shrink-0 whitespace-nowrap">{fmtM1(a.value)}</b>
                          </button>
                          {on && <ul className="mb-1 flex flex-col gap-0.5 border-l border-border pl-3">
                            {a.rows.slice(0, a.key === "day" ? 3 : 12).map((r, k) => (
                              <li key={r.id ?? r.name + k} className="flex min-w-0 items-baseline justify-between gap-3 text-[12px] text-muted-foreground">
                                <span className="min-w-0 truncate">{r.name}</span><span className="num shrink-0 whitespace-nowrap">{fmtM1(r.a)}</span>
                              </li>
                            ))}
                            {a.manual && <li className="text-[11.5px] text-muted-foreground">по «Платежам» было бы {fmtM1(a.auto)}</li>}
                          </ul>}
                        </div>
                      );
                    })}
                    <div className="flex items-baseline justify-between gap-3 border-t border-border pt-1.5 text-[13px]">
                      <span className="min-w-0">Доля общих расходов сети ({basis})</span><b className="num shrink-0 whitespace-nowrap">{fmtM1(p.common)}</b>
                    </div>
                    {withCredit && <div className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="min-w-0">Доля кредита</span><b className="num shrink-0 whitespace-nowrap">{fmtM1(p.credit)}</b>
                    </div>}
                    <p className="mt-1.5 rounded-xl bg-muted/60 px-3 py-2 text-[12.5px] leading-snug text-muted-foreground">
                      С каждого сума выручки остаётся {pc(res.k * 100).replace(".", ",")} коп.: {pc(res.rates.cogs)} коп. уходит на товар, {pc(res.rates.tax)} — налог, {pc(res.rates.bonus)} — бонус продавцам.
                      {" "}Чтобы покрыть {fmtM1(cost)} расходов, нужно продать {fmtM1(v.need)}.
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    </Card>
  );
}

export function Payback({ d, env, month, K, varKey, onVar }: { d: Data; env: PlanEnv; month: string; K: PlanCalc; varKey: BeVarKey; onVar: (v: BeVarKey) => void }) {
  const [cfgOpen, setCfgOpen] = useState(false), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false);
  const mu = useMutations(), phone = useIsPhone();
  const res = useMemo(() => beMonthOf(d, month, env.today), [d, month, env.today]);
  if (!res.on) return null;
  const choose = (k: string) => { const v: BeVarKey = k === "shared" ? "shared" : "full"; onVar(v); };
  const n = res.net.v[varKey], withCredit = varKey === "full", mi = +month.slice(5, 7) - 1;
  const stc = colorOf(n.st), label = withCredit ? "с кредитом" : "без кредита";
  const line = n.st === null ? (n.need <= 0 && !res.future ? "расходов нет, в ноль выходить не нужно" : "месяц ещё не начался")
    : [`продано ${fmtM1(res.net.fact)}`, res.past ? null : `по прогнозу ${fmtM1(res.net.forecast)}`, n.st === "ok" ? `уже в плюсе на ${fmtM1(n.over)}` : res.past ? `не хватило ${fmtM1(n.left)}` : `не хватает ${fmtM1(n.left)}`].filter(Boolean).join(" · ");
  const raw = (d.rows.settings || {}).plan as Record<string, unknown> | undefined;
  const x = planFromBe(res, varKey, d), old = K.c.total;
  const list = d.points.filter((p) => x.be[p] > 0).map((p) => `${p} ${fmtM1(x.be[p])}`).join(", ");
  const apply = async () => {
    const r = buildPlanDoc(raw, env.cfg, month, x.totalText, x.shareText, {}, x.beText);
    if (!r.ok) { toast.error(r.msg); return; }
    setBusy(true);
    try { await mu.putDoc("settings", "plan", { ...r.doc, updatedAt: Date.now() }); toast.success("План месяца обновлён"); setAsk(false); }
    catch { toast.error("Не удалось сохранить план"); }
    finally { setBusy(false); }
  };

  return (
    <section className="flex flex-col gap-3.5" aria-label="Окупаемость">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-lg font-bold" title={hint}>Окупаемость · {MONTHS_FULL[mi]} {month.slice(0, 4)}</h2>
        <Segments aria-label="Вариант расчёта" items={[{ key: "full", label: "С кредитом" }, { key: "shared", label: "Без кредита" }]} value={varKey} onChange={choose} />
      </div>

      <Tile i={0} glow={n.st ? TONE[n.st] : null} className="!h-auto">
        <TileLabel>Вся сеть · {label}</TileLabel>
        <div className="mt-2 flex flex-col gap-2.5" title={hint}>
          <p className="text-[clamp(20px,3.2vw,30px)] leading-tight font-extrabold">Чтобы выйти в ноль, сети нужно <span className="num whitespace-nowrap" style={{ color: stc }}>{fmtM1(n.need)}</span> в месяц</p>
          <p className="text-[14px] leading-snug text-muted-foreground"><span className="num">{line}</span></p>
          <Meter v={n} fact={res.net.fact} fc={res.net.forecast} color={stc} h={12} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: stc }} />продано</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-[3px] rounded-full bg-foreground/70" />по прогнозу</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-[2px] bg-foreground" />ноль</span>
            <span>{res.past ? "расходы — по нынешним платежам" : label}</span>
          </div>
        </div>
      </Tile>

      <div className="grid items-start gap-3.5 @min-[640px]/main:grid-cols-2">
        {d.points.map((p, i) => <PointCard key={p} i={i + 1} res={res} p={res.points[p]} v={res.points[p].v[varKey]} varKey={varKey} col={pointColor(d.points, p)} />)}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button size="lg" onClick={() => setAsk(true)} disabled={res.past || !(x.total > 0)} title={res.past ? "прошлый месяц не меняем" : undefined} className="max-sm:w-full"><Target />Сделать планом месяца</Button>
        {res.past && <span className="self-center text-[12.5px] text-muted-foreground">прошлый месяц не меняем</span>}
        <Button size="lg" variant="secondary" onClick={() => setCfgOpen(true)} className="max-sm:w-full"><Settings2 />Настроить расходы</Button>
      </div>

      <Sheet open={ask} onOpenChange={setAsk}>
        <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(92dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-md")}>
          <SheetHeader className="border-b border-border p-4"><SheetTitle>Сделать планом месяца</SheetTitle><SheetDescription>вариант: {label}</SheetDescription></SheetHeader>
          <div className="flex flex-col gap-3 p-4 text-[14px] leading-snug">
            <p>План {GEN[mi]} станет <b className="num whitespace-nowrap">{fmtM1(x.total)}</b>: {list}.</p>
            <p>{old > 0 ? <>Текущий план <b className="num whitespace-nowrap">{fmtM1(old)}</b> будет заменён.</> : "Сейчас плана на этот месяц нет."}</p>
            <p className="rounded-xl bg-muted/60 px-3 py-2 text-[12.5px] text-muted-foreground">Надбавка KPI {fmt(1000000)} продавцу платится при выполнении плана точки — теперь это выход в ноль.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button onClick={() => void apply()} disabled={busy} className="max-sm:w-full">Заменить план</Button>
              <Button variant="secondary" onClick={() => setAsk(false)} className="max-sm:w-full">Отмена</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <PaybackSettings d={d} res={res} open={cfgOpen} onClose={() => setCfgOpen(false)} />
    </section>
  );
}
