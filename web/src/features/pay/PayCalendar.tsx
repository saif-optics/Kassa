// Календарь платежей: сетка месяца (пн–вс), платежи по срокам, остаток кассы и счёта на конец дня (прогноз) и список выбранного дня.
// Три блока пазла: сетка, сводка прогноза, список дня. Сетка и даты — из календаря «Заданий» (tasks/calendar.ts).
import { useMemo } from "react";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip, Piece, Scroll } from "../analytics/Puzzle";
import { TONE_VAR } from "@/components/TileDeco";
import { cn } from "@/lib/utils";
import { useIsPhone } from "@/lib/useMedia";
import { WD, monthWeeks } from "../tasks/calendar";
import type { Data } from "@/lib/types";
import { SRC, addM, dLong, fmt, mName, monthRows, pl, type MonthRow, type Status } from "./logic";
import { StatusChip } from "./parts";
import type { FDay, Forecast } from "./forecast";

const STCOL: Record<Status, string> = { ok: TONE_VAR.plus, part: TONE_VAR.info, late: TONE_VAR.minus, today: TONE_VAR.warn, soon: TONE_VAR.muted };
const LEG: [Status, string][] = [["ok", "оплачено"], ["part", "частично"], ["soon", "ждёт"], ["late", "просрочено"], ["today", "сегодня"]];
/** цвет дня по самому «тревожному» статусу его платежей */
const rank: Status[] = ["late", "today", "part", "soon", "ok"];
const dayStatus = (L: MonthRow[]): Status => rank.find((s) => L.some((r) => r.st === s)) || "ok";
/** остаток в млн: «12,3» */
const mln = (v: number) => (Math.abs(v) < 5e4 ? "0" : (v < 0 ? "−" : "") + (Math.abs(v) / 1e6).toFixed(1).replace(".", ","));
const mlnWord = (v: number) => mln(v) + " млн";

type Props = { d: Data; M: string; T: string; rows: MonthRow[]; fc: Forecast | null; sel: string; setSel: (d: string) => void; onPlan: (date: string) => void; onOpen: (id: string) => void };

export function PayCalendar({ d, M, T, rows, fc, sel, setSel, onPlan, onOpen }: Props) {
  const phone = useIsPhone(), weeks = useMemo(() => monthWeeks(M), [M]);
  const by = useMemo(() => { const m = new Map<string, MonthRow[]>(); rows.forEach((r) => { const a = m.get(r.due); if (a) a.push(r); else m.set(r.due, [r]); }); return m; }, [rows]);
  const fday = useMemo(() => { const m = new Map<string, FDay>(); fc?.days.forEach((x) => m.set(x.d, x)); return m; }, [fc]);
  const list = by.get(sel) || [], fd = fday.get(sel);
  // ближайшие неоплаченные платежи после выбранного дня (этот месяц и следующий)
  const nextM = useMemo(() => monthRows(d, addM(M, 1), T), [d, M, T]);
  const after = useMemo(() => [...rows, ...nextM].filter((r) => r.due > sel && r.left > 0).sort((a, b) => a.due.localeCompare(b.due) || b.left - a.left), [rows, nextM, sel]);
  const short = (x?: FDay) => !!x && (x.cash < 0 || x.bank < 0);
  const shortN = fc ? fc.days.filter(short).length : 0;

  return (
    <>
      <Piece d={[0, 4, 8, 4]} m={[6, 520]} f={[2, 0]} title={`Календарь платежей · ${mName(M).toLowerCase()}`}
        right={<ul className="flex flex-wrap justify-end gap-x-3 gap-y-0.5 max-sm:hidden" aria-label="Цвета дней">{LEG.map(([s, n]) => <li key={s} className="flex items-center gap-1.5 text-xs text-muted-foreground"><i aria-hidden="true" className="size-2 rounded-full" style={{ background: STCOL[s] }} />{n}</li>)}</ul>}>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <div className="grid grid-cols-7 gap-px sm:gap-1.5">{WD.map((w, i) => <span key={w} className={cn("text-center text-[12px] font-bold text-muted-foreground", i === 6 && "text-minus")}>{w}</span>)}</div>
          <div className="grid min-h-0 flex-1 grid-cols-7 gap-px sm:gap-1.5" style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(${phone ? 48 : 64}px, 1fr))` }}>
            {weeks.flat().map((x, i) => {
              if (!x) return <span key={"x" + i} aria-hidden="true" className="rounded-xl bg-muted/25" />;
              const L = by.get(x) || [], st = L.length ? dayStatus(L) : null, sum = L.reduce((s, r) => s + r.am.a, 0), f = fday.get(x), bad = short(f);
              const isSel = x === sel, isT = x === T;
              return (
                <button key={x} type="button" onClick={() => setSel(x)} aria-pressed={isSel}
                  aria-label={`${+x.slice(8)} ${dLong(x).split(" ")[1]}: ${L.length ? `${L.length} ${pl(L.length, "платёж", "платежа", "платежей")}, ${fmt(sum)}` : "платежей нет"}${bad ? ", не хватает денег" : ""}`}
                  className={cn("@container/cell relative flex min-h-12 min-w-0 flex-col items-stretch gap-0.5 overflow-hidden rounded-xl border-[1.5px] border-transparent bg-clip-padding p-0.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50 sm:border-0 sm:p-1.5",
                    isSel ? "ring-2 ring-inset ring-primary/70" : isT ? "ring-2 ring-inset ring-primary" : "", bad ? "bg-minus/12" : "bg-muted/60 hover:bg-muted")}
                  style={st && !bad ? { background: `color-mix(in srgb, ${STCOL[st]} 13%, var(--muted))` } : undefined}>
                  <span className="flex items-center justify-between gap-1">
                    <span className={cn("num grid size-6 place-items-center rounded-full text-[13px] font-extrabold", isT && "bg-primary text-primary-foreground")}>{+x.slice(8)}</span>
                    {L.length > 0 && <span className="flex items-center gap-0.5"><i className="size-2 shrink-0 rounded-full" style={{ background: STCOL[st!] }} /><b className="num text-[11.5px]">{L.length}</b></span>}
                  </span>
                  {/* сумма и остатки — только если ячейка достаточно широкая; в узкой остаются точка и число, суммы — в списке дня */}
                  {L.length > 0 && <span className="num hidden text-[11px] leading-tight font-semibold whitespace-nowrap @min-[64px]/cell:block">{mln(sum)}</span>}
                  {f && <span className={cn("num mt-auto hidden flex-col text-[10.5px] leading-tight whitespace-nowrap text-muted-foreground @min-[64px]/cell:flex", bad && "text-minus")}>
                    <span className={cn(f.cash < 0 && "font-bold")}>К {mln(f.cash)}</span><span className={cn(f.bank < 0 && "font-bold")}>С {mln(f.bank)}</span></span>}
                </button>
              );
            })}
          </div>
          {fc && <p className="pz-s">В широкой ячейке: сумма платежей, К — касса, С — счёт на конец дня, млн сум.</p>}
        </div>
      </Piece>

      <Piece d={[8, 4, 4, 2]} m={[3, 260]} f={[2, 0]} title="Прогноз денег" right={fc ? (shortN ? <Chip tone="bad">не хватает {shortN} {pl(shortN, "день", "дня", "дней")}</Chip> : <Chip tone="up">хватает</Chip>) : undefined}>
        <Scroll>
          {fc ? (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Касса сейчас" v={fc.cash0} /><Stat label="Счёт сейчас" v={fc.bank0} note={fc.bankDay ? `выписка за ${dLong(fc.bankDay)}` : "выписки нет"} />
                <Stat label="Минимум кассы" v={fc.minCash.v} note={dLong(fc.minCash.d)} bad={fc.minCash.v < 0} /><Stat label="Минимум счёта" v={fc.minBank.v} note={dLong(fc.minBank.d)} bad={fc.minBank.v < 0} />
              </div>
              <p className="pz-s">Ожидаемая выручка — среднее по этому дню недели за последние 28 дней: наличные точек, которые сдают выручку в общую кассу, за вычетом их расходов дня — в кассу, безнал всех точек — на счёт. Расход — «осталось» по платежам; «Учредитель» и «касса точки» не входят. Просроченное из прошлых месяцев и расходы, которых нет в «Платежах», в прогноз не входят.</p>
            </div>
          ) : <p className="text-[13.5px] text-muted-foreground">Прогноз показывается для текущего и будущих месяцев.</p>}
        </Scroll>
      </Piece>

      <Piece d={[8, 6, 4, 2]} m={[3, 260]} f={[2, 0]} title={dLong(sel) + (sel === T ? " · сегодня" : "")}
        right={<Button size="sm" className="max-sm:h-10" onClick={() => onPlan(sel)}><CalendarPlus />Запланировать платёж</Button>}>
        <Scroll>
          <div className="flex flex-col">
            {list.map((r) => (
              <div key={r.it.id} className="flex min-h-[44px] items-center gap-2.5 border-t border-foreground/8 py-1.5 first:border-t-0">
                <i className="h-8 w-[3px] shrink-0 rounded-full" style={{ background: STCOL[r.st] }} />
                <button type="button" onClick={() => onOpen(r.it.id)} className="flex min-w-0 flex-1 flex-col text-left leading-tight outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/50">
                  <b className="truncate text-[14px] font-semibold">{r.it.name}</b>
                  <small className="num truncate text-xs text-muted-foreground">{fmt(r.am.a)}{r.left > 0 && r.left !== r.am.a ? ` · осталось ${fmt(r.left)}` : ""}</small>
                </button>
                <StatusChip r={r} T={T} dense />
              </div>
            ))}
            {!list.length && <p className="text-[13.5px] text-muted-foreground">В этот день платежей нет.</p>}
            {fd && (
              <div className="mt-2 border-t border-foreground/8 pt-2 text-xs">
                <h4 className="mb-1 text-[11.5px] font-semibold tracking-[.05em] text-muted-foreground uppercase">Прогноз дня</h4>
                <div className="num grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-0.5"><span />
                  <span className="text-right text-muted-foreground">касса</span><span className="text-right text-muted-foreground">счёт</span>
                  <span>приход</span><span className="text-right">{fd.cashIn ? "+" + mlnWord(fd.cashIn) : "—"}</span><span className="text-right">{fd.bankIn ? "+" + mlnWord(fd.bankIn) : "—"}</span>
                  <span>расход</span><span className="text-right">{fd.cashOut ? "−" + mlnWord(fd.cashOut) : "—"}</span><span className="text-right">{fd.bankOut ? "−" + mlnWord(fd.bankOut) : "—"}</span>
                  <span className="font-semibold">остаток</span><b className={cn("text-right", fd.cash < 0 && "text-minus")}>{mlnWord(fd.cash)}</b><b className={cn("text-right", fd.bank < 0 && "text-minus")}>{mlnWord(fd.bank)}</b></div>
              </div>
            )}
            <div className="mt-2 border-t border-foreground/8 pt-2">
              <h4 className="mb-1 text-[11.5px] font-semibold tracking-[.05em] text-muted-foreground uppercase">Дальше по календарю</h4>
              {after.map((r) => (
                <button key={r.it.id + r.due} type="button" onClick={() => { if (r.due.startsWith(M)) { setSel(r.due); } }} className="flex min-h-[40px] w-full items-center gap-2.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                  <i className="h-7 w-[3px] shrink-0 rounded-full" style={{ background: STCOL[r.st] }} />
                  <span className="flex min-w-0 flex-1 flex-col leading-tight"><b className="truncate text-[13.5px] font-semibold">{r.it.name}</b>
                    <small className="truncate text-xs text-muted-foreground">{dLong(r.due)} · {SRC[r.it.src]}{r.it.local ? " · касса точки" : ""}</small></span>
                  <b className="num shrink-0 text-[13.5px]">{fmt(r.left)}</b>
                </button>
              ))}
              {!after.length && <p className="text-[13px] text-muted-foreground">Дальше неоплаченных платежей нет.</p>}
            </div>
          </div>
        </Scroll>
      </Piece>
    </>
  );
}

function Stat({ label, v, note, bad }: { label: string; v: number; note?: string; bad?: boolean }) {
  return (
    <div className="glass-inner flex min-w-0 flex-col gap-0.5 rounded-2xl px-3 py-2">
      <span className="truncate text-[11px] font-semibold tracking-[.05em] text-muted-foreground uppercase">{label}</span>
      <b className={cn("num text-[16px] leading-tight whitespace-nowrap", bad && "text-minus")}>{mlnWord(v)}</b>
      {note && <small className="truncate text-[11.5px] text-muted-foreground">{note}</small>}
    </div>
  );
}
