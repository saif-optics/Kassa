// Работа мастера в блоке «Зарплаты»: плашки в строке, списки чеков с переключателем «считать» и карточка «без получателя».
// Расчёт — masterLogic.ts, здесь только показ; видят только владелец и админ (раздел «Платежи»).
import { useState } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Chip, type ChipTone } from "@/components/Tile";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { MN, fmtNb as fmt, pl, planVal, type MonthRow } from "./logic";
import { masterMonthOf, type MasterLine, type MasterState } from "./masterLogic";
import { H, baseWord, kpiDiff } from "./KpiPanel";
import { dShort } from "../sales/logic";

/** переключить «считать» у чека: строки чека и новое значение */
export type OnMasterCheck = (lines: MasterLine[], on: boolean) => void;
const mon = (day: string) => MN[+day.slice(5, 7) - 1].toLowerCase();

/** разница фиксации и живого расчёта: null — совпадают или сравнивать нечего */
export function masterDiff(r: MonthRow) {
  const m = r.master; if (!m || !m.frozen || !m.live) return null;
  return m.sum === m.live.sum ? null : { was: m.sum, now: m.live.sum };
}

/** плашки строки с работой мастера (вместе с KPI, если у человека оба слоя): не больше двух самых важных, остальное — внутри раскрытия */
export function MasterChips({ r }: { r: MonthRow }) {
  const m = r.master, k = r.kpi; if (!m) return null;
  const all: [boolean | undefined, ChipTone, string][] = [
    [m.dup || k?.dup, "minus", "возможен двойной счёт"],
    [!!masterDiff(r) || !!(k && kpiDiff(r)), "warn", "сумма изменилась"],
    [m.ask > 0, "warn", "проверить возврат" + (m.ask > 1 ? `: ${m.ask}` : "")],
    [(k?.live?.unclear ?? k?.unclear ?? 0) > 0, "warn", `уточнить ${k?.live?.unclear ?? k?.unclear} дн.`],
    [m.pending > 0, "info", `клиент должен: ${fmt(m.pending)}${m.frozen && !m.live ? " (на день фиксации)" : ""}`],
    [(k?.pending || 0) > 0, "info", `KPI ожидает ${fmt(k?.pending || 0)}`],
    [m.frozen || k?.frozen, "muted", "зафиксировано"],
  ];
  const L = all.filter((x) => x[0]).slice(0, 2);
  return L.length ? <span className="mt-1 flex flex-wrap gap-1.5">{L.map(([, tone, t]) => <Chip key={t} tone={tone}>{t}</Chip>)}</span> : null;
}

const TITLE: Record<MasterState, string> = { acc: "Включено — входит в зарплату мастера", wait: "Клиент ещё должен", ask: "Проверить возврат", off: "Выключено вами", frame: "С нашей оправой — не считаются", later: "Начислено в другом месяце" };
const HINT: Partial<Record<MasterState, string>> = {
  wait: "Пока не входит в зарплату. Долг из пометок начислится сам, когда его закроют; остальное включите переключателем.",
  ask: "Пока не входит в зарплату: непонятно, какую продажу вернули или платили ли мастеру за неё. Включите, если нужно посчитать.",
  off: "Не входит в зарплату: например, оправу купили отдельным чеком.",
  frame: "Не входит в зарплату: в чеке есть наша оправа. Если это ошибка — включите чек.",
};
const SHOW = 12;

/** подстрока пары: «пара за 760 000»; две одинаковые — «2 пары по 50 000»; ставку пишем только там, где её не видно по сумме справа */
function pairText(x: MasterLine, many: boolean) {
  const n = Math.abs(x.qty), price = `пара за ${fmt(x.unit)}`;
  if (x.low) return `${price} — дешевле ставки ${fmt(x.rate)}, мастеру 0`;
  if (n > 1) return `${price} · ${n} ${pl(n, "пара", "пары", "пар")} по ${fmt(x.rate)}`;
  return many ? `${price} — мастеру ${fmt(x.rate)}` : price;
}
/** откуда чек в этом месяце: возврат, включён вручную, долг закрыт позже */
function why(x: MasterLine) {
  const other = x.accDate && x.accDate.slice(0, 7) !== x.date.slice(0, 7), sold = other ? `продажа ${dShort(x.date)}, ` : "";
  if (x.state === "later") return `${x.forced ? "включён вручную" : "долг закрыт"}, начислено ${dShort(x.accDate!)}`;
  if (x.state === "wait" && x.accDate) return `погашение ${dShort(x.accDate)}, начислится за ${mon(x.accDate)}`;
  if (x.kind === "return") return x.state === "acc" ? `${other ? `возврат ${dShort(x.date)}, ` : "возврат, "}вычитается из зарплаты${x.forced ? ", включён вручную" : ""}` : "возврат";
  if (x.state === "acc" && x.forced) return `${sold}включён вручную`;
  if (x.state === "acc" && x.kind === "debt") return `${sold}долг закрыт`;
  if (x.back) return `линзы вернули ${dShort(x.back)}, пока долг был открыт`;
  return x.kind === "deposit" ? "задаток" : "";
}

/** чеки одного состояния: дата и номер, название линз, цена пары, сумма и переключатель «считать»; fold — список сначала свёрнут */
function Checks({ state, lines, onCheck, fold }: { state: MasterState; lines: MasterLine[]; onCheck?: OnMasterCheck; fold?: boolean }) {
  const [all, setAll] = useState(false), [open, setOpen] = useState(!fold), by = new Map<string, MasterLine[]>();
  for (const x of lines) if (x.state === state) { const g = by.get(x.key); if (g) g.push(x); else by.set(x.key, [x]); }
  if (!by.size) return null;
  const L = [...by.values()], sum = (g: MasterLine[]) => g.reduce((a, x) => a + x.sum, 0), total = L.reduce((a, g) => a + sum(g), 0), on = state === "acc" || state === "later";
  const title = fold ? `${TITLE[state]} (${L.length})` : `${TITLE[state]} · ${L.length} ${pl(L.length, "чек", "чека", "чеков")}${state === "acc" || state === "wait" ? ` · ${fmt(total)}` : ""}`;
  return (
    <div className="min-w-0">
      {fold ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-8 max-sm:min-h-10 items-center gap-1.5 rounded-lg text-left text-[13px] font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/40">{title}<ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} /></button> : <H>{title}</H>}
      {open && HINT[state] && <p className="mb-1 text-muted-foreground">{HINT[state]}</p>}
      {open && (all ? L : L.slice(0, SHOW)).map((g) => {
        const x = g[0], day = state === "acc" ? x.accDate! : x.date, num = x.check ? `чек ${x.check}` : "без номера", notes = [...new Set(g.map(why).filter(Boolean))], a = sum(g);
        const fixed = (state === "wait" || state === "later") && !!x.accDate && !x.forced; // долг начисляется сам в другом месяце — здесь только справка
        return (
          <div key={x.key} className="flex items-center justify-between gap-3 border-b border-border py-1.5 last:border-0">
            <span className="min-w-0 flex-1 break-words">
              <span className="num font-medium">{dShort(day)} · {num}</span>
              <span className="max-sm:block"><span className="max-sm:hidden"> · </span>{[...new Set(g.map((y) => y.product))].join(", ")}</span>
              {g.map((y, i) => <small key={i} className="num block text-[12px] text-muted-foreground">{pairText(y, g.length > 1)}</small>)}
              {notes.length > 0 && <small className="block text-[12px] text-muted-foreground">{notes.join("; ")}</small>}
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
              <b className={cn("num whitespace-nowrap", state !== "acc" && "text-muted-foreground", state === "acc" && a < 0 && "text-minus")}>{fmt(a)}</b>
              {onCheck && !fixed && <Switch tap className="mr-1" checked={on} aria-label={`Считать: ${dShort(day)}, ${num}`} onCheckedChange={(v) => onCheck(g, v)} />}
            </span>
          </div>
        );
      })}
      {open && L.length > SHOW && <Button type="button" size="sm" variant="ghost" className="mt-1 max-sm:h-10" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать все ${L.length}`}</Button>}
    </div>
  );
}
const STATES: MasterState[] = ["acc", "wait", "ask", "later", "off", "frame"];
/** все списки чеков месяца по порядку; «с нашей оправой» — свёрнут */
const Lists = ({ lines, onCheck }: { lines: MasterLine[]; onCheck?: OnMasterCheck }) => <>{STATES.map((s) => <Checks key={s} state={s} lines={lines} onCheck={onCheck} fold={s === "frame"} />)}</>;

/** раскрытие строки мастера: формула, пересчёт, чеки месяца; onRefresh — взять живую сумму в зафиксированный месяц, onCheck — переключатель чека (owner/admin) */
export function MasterDetails({ d, M, T, r, onRefresh, onCheck }: { d: Data; M: string; T: string; r: MonthRow; onRefresh?: (r: MonthRow) => void; onCheck?: OnMasterCheck }) {
  const m = r.master!, lines = masterMonthOf(d, M, T).workers[r.it.id]?.lines || [], diff = masterDiff(r), pts = [...new Set(lines.map((x) => x.point))];
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-border pt-3 text-[13px]" onClick={(e) => e.stopPropagation()}>
      <div>
        <H>Работа мастера{pts.length ? ` · ${pts.join(", ")}` : ""}{m.frozen ? " · зафиксировано" : ""}</H>
        {!r.kpi && <p className="num text-muted-foreground">{baseWord(r)} {fmt(planVal(r))} + работа мастера {fmt(m.sum)} = <b className="text-foreground">{fmt(r.am.a)}</b></p>}
        <p className="text-muted-foreground">Линзы в оправу клиента: в чеке есть линзы и нет нашей оправы.</p>
        {diff && <div className="mt-1 flex flex-wrap items-center gap-2 text-warn"><span className="num">Зафиксировано {fmt(diff.was)}. По продажам сейчас {fmt(diff.now)}.</span>
          {onRefresh && <Button type="button" size="xs" variant="secondary" className="max-sm:h-10" onClick={() => onRefresh(r)}><RefreshCw />Взять {fmt(diff.now)}</Button>}</div>}
        {m.frozen && !m.live && m.pending > 0 && <p className="mt-1 text-muted-foreground">Клиенты были должны на день фиксации: {fmt(m.pending)}.</p>}
        {m.dup && <p className="mt-1 text-minus">В надбавках месяца есть строка про мастера или линзы — возможен двойной счёт.</p>}
      </div>
      {lines.length ? <Lists lines={lines} onCheck={onCheck} /> : <p className="text-muted-foreground">В этом месяце таких чеков нет.</p>}
    </div>
  );
}

/** карточка внизу блока: чеки, которые некому начислить (получатель не назначен, строка зарплаты удалена или выключена) */
export function MasterExtras({ d, M, T, onCheck, onSettings }: { d: Data; M: string; T: string; onCheck?: OnMasterCheck; onSettings?: () => void }) {
  const no = masterMonthOf(d, M, T).nobody; if (!no) return null;
  const pts = [...new Set(no.lines.map((x) => x.point))];
  return (
    <div className="glass-inner flex min-w-0 flex-col gap-2 rounded-2xl px-3.5 py-3 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><H>Работа мастера без получателя: {fmt(no.sum)}</H>
          <p className="text-muted-foreground">{pts.join(", ")}: на эти дни мастер не выбран или его строка зарплаты выключена. В зарплаты и прибыль сумма не входит.</p></div>
        {onSettings && <Button type="button" size="sm" variant="secondary" className="max-sm:h-10" onClick={onSettings}>Выбрать мастера</Button>}
      </div>
      <Lists lines={no.lines} onCheck={onCheck} />
    </div>
  );
}
