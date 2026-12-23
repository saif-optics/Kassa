// Блок «Зарплаты»: сотрудники месяца (платежи статьи «Зарплаты») — начислено, выдано, осталось; надбавки и штрафы правятся в раскрытой строке.
import { useState } from "react";
import { Banknote, Check, Lock, Plus, RotateCcw, SlidersHorizontal, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { InlineNumber } from "@/components/Inline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip, Piece } from "../analytics/Puzzle";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Segments } from "@/components/Segments";
import { cn } from "@/lib/utils";
import type { Data, PayMark } from "@/lib/types";
import { SRC, baseAmount, canFreeze, dLong, fmt, num, planVal, withoutTxt, type FreezeLayer, type MonthRow } from "./logic";
import { StatusChip } from "./parts";
import { advFromCash } from "./advLogic";
import { fmtM } from "../plan/logic";
import { KpiChips, KpiDetails, KpiExtras, kpiLine } from "./KpiPanel";
import { MasterChips, MasterDetails, MasterExtras, type OnMasterCheck } from "./MasterPanel";

type Adj = NonNullable<PayMark["adj"]>;
const srcName = (r: MonthRow) => (r.it.local ? "Касса точки" : SRC[r.it.src] || "—");

/** итоги блока: наличными (касса и касса точки), со счёта, всего */
export function salaryTotals(rows: MonthRow[]) {
  const sum = (L: MonthRow[]) => ({ acc: L.reduce((s, r) => s + r.am.a, 0), paid: L.reduce((s, r) => s + r.paid, 0), left: L.reduce((s, r) => s + r.left, 0), n: L.length });
  return { cash: sum(rows.filter((r) => r.it.src === "cash")), bank: sum(rows.filter((r) => r.it.src === "bank")), founder: sum(rows.filter((r) => r.it.src === "founder")), all: sum(rows) };
}

function AdjForm({ onAdd }: { onAdd: (a: Adj[number]) => void }) {
  const [kind, setKind] = useState<"plus" | "minus">("plus"), [n, setN] = useState(""), [a, setA] = useState("");
  const add = () => {
    const v = num(a);
    if (v == null || v === 0) { toast.error("Введите сумму больше нуля"); return; }
    if (v < 0) { toast.error("Сумма без минуса: вид (надбавка или штраф) выбирается сверху"); return; }
    if (v > 1e10) { toast.error("Слишком большая сумма: не больше 10 млрд"); return; } onAdd({ n: n.trim() || (kind === "plus" ? "Надбавка" : "Штраф"), a: kind === "plus" ? Math.round(v) : -Math.round(v) }); setN(""); setA(""); };
  return (
    <div className="mt-2 flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
      <Segments size="sm" aria-label="Вид корректировки" value={kind} onChange={(k) => setKind(k as typeof kind)} items={[{ key: "plus", label: "Надбавка" }, { key: "minus", label: "Штраф" }]} />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,110px)_auto] gap-2 max-sm:grid-cols-[minmax(0,1fr)_minmax(0,96px)_auto]">
        <Input value={n} onChange={(e) => setN(e.target.value)} placeholder="Название" aria-label="Название" className="max-sm:h-10" />
        <Input value={a} onChange={(e) => setA(e.target.value)} onBlur={() => { const x = num(a); setA(x == null ? "" : fmt(x)); }} inputMode="decimal" placeholder="Сумма" aria-label="Сумма" className="max-sm:h-10" />
        <Button type="button" variant="secondary" size="icon" aria-label="Добавить" className="max-sm:size-10" onClick={add}><Plus /></Button>
      </div>
    </div>
  );
}

/** onAdvance — «Выдать аванс» (owner/admin, текущий и прошлый месяц); нет — кнопки нет */
/** фиксация KPI и работы мастера, настройки и переключатель чека мастера — только owner/admin; onRefresh — переписать зафиксированное живым расчётом, только свой слой */
type Kpi = { onFreeze?: (rows: MonthRow[]) => void; onRefresh?: (r: MonthRow, only: FreezeLayer) => void; onUnfreeze?: (r: MonthRow) => void; onKpiSettings?: () => void; onMasterSettings?: () => void; onMasterCheck?: OnMasterCheck };
/** что фиксирует кнопка: KPI, работу мастера или оба слоя — и за какой месяц (mi) */
const freezeTxt = (rows: MonthRow[], mi: string) => `Зафиксировать ${!rows.some((r) => r.master) ? "KPI" : rows.some((r) => r.kpi) ? "KPI и работу мастера" : "работу мастера"} за ${mi}`;
/** на телефоне длинная подпись кнопки фиксации переносится, а не вылезает за край */
const FREEZE_BTN = "max-sm:h-auto max-sm:min-h-10 max-sm:py-2 max-sm:whitespace-normal";
type Acts = Kpi & { onAdvance?: (r: MonthRow) => void; onAdj: (id: string, next: Adj) => void; onEdit: (id: string) => void; onToggle: (r: MonthRow) => void; onPlan: (id: string, v: number | null) => void; onPaid: (r: MonthRow, v: number | null) => void; onReset: (id: string) => void };
function Details({ d, M, T, mi, r, onAdvance, onAdj, onEdit, onToggle, onPlan, onPaid, onReset, onFreeze, onRefresh, onUnfreeze, onMasterCheck }: { d: Data; M: string; T: string; mi: string; r: MonthRow } & Acts) {
  const adj = r.mk?.adj || [], plus = adj.filter((x) => x.a > 0).reduce((s, x) => s + x.a, 0), minus = adj.filter((x) => x.a < 0).reduce((s, x) => s + x.a, 0);
  const baseA = baseAmount(d, r.it, M).a;
  return (
    <div className="flex flex-col gap-3 text-[13px]" onClick={(e) => e.stopPropagation()}>
      <div className="grid gap-1 sm:grid-cols-2 sm:gap-x-6">
        <div className="flex items-center justify-between gap-3"><span className="min-w-0">Сумма на месяц{withoutTxt(r) ? <small className="block text-[12.5px] text-muted-foreground">{withoutTxt(r)}</small> : null}</span><InlineNumber value={planVal(r)} label={["Сумма за месяц", withoutTxt(r)].filter(Boolean).join(" ")} onSave={(v) => onPlan(r.it.id, v)} className="w-28 max-sm:min-h-10" /></div>
        <div className="flex items-center justify-between gap-3"><span>По выписке и вручную</span><InlineNumber value={r.paid || null} placeholder="—" label="Оплачено" onSave={(v) => onPaid(r, v)} className={cn("w-28 max-sm:min-h-10", r.paid > 0 && "text-plus")} /></div>
      </div>
      <div>
        <h4 className="mb-1 text-[13px] font-semibold">Выплаты</h4>
        {r.hits.map((h, i) => <div key={i} className="flex justify-between gap-3 border-b border-border py-1.5 last:border-0"><span className="min-w-0 truncate">{dLong(h.d)} · <span className="text-muted-foreground">{h.f}</span> {h.n}</span><b className="num shrink-0 whitespace-nowrap">{fmt(h.a)}</b></div>)}
        {r.man > 0 && <div className="flex justify-between gap-3 py-1.5"><span>{r.mk?.date ? dLong(r.mk.date) : ""} · <span className="text-muted-foreground">вручную</span></span><b className="num">{fmt(r.man)}</b></div>}
        {!r.hits.length && !r.man && <p className="text-muted-foreground">Выплат пока нет.</p>}
      </div>
      <div>
        <h4 className="mb-1 text-[13px] font-semibold">Надбавки и штрафы</h4>
        {r.am.own && <p className="mb-1 text-muted-foreground">Задана своя сумма месяца — надбавки и штрафы в неё не входят.</p>}
        {adj.map((x, i) => (
          <div key={i} className="flex items-center justify-between gap-2 border-b border-border py-1 last:border-0">
            <span className="min-w-0 truncate">{x.n}</span>
            <span className="flex shrink-0 items-center gap-1"><b className={cn("num", x.a > 0 ? "text-plus" : "text-minus")}>{x.a > 0 ? "+" : ""}{fmt(x.a)}</b>
              <Button type="button" variant="ghost" size="icon-xs" className="max-sm:size-10" aria-label={`Удалить: ${x.n}`} onClick={(e) => { e.stopPropagation(); onAdj(r.it.id, adj.filter((_, j) => j !== i)); }}><X /></Button></span>
          </div>
        ))}
        {adj.length > 0 && !r.am.own && <p className="num mt-1 text-muted-foreground">оклад {fmt(baseA)}{plus ? ` + надбавки ${fmt(plus)}` : ""}{minus ? ` − штрафы ${fmt(-minus)}` : ""}{r.kpi ? ` + KPI ${fmt(r.kpi.lens + r.kpi.planBonus)}` : ""}{r.master ? ` + работа мастера ${fmt(r.master.sum)}` : ""} = <b className="text-foreground">{fmt(r.am.a)}</b></p>}
        {!adj.length && <p className="text-muted-foreground">Нет. Добавьте надбавку или штраф за этот месяц.</p>}
        <AdjForm onAdd={(x) => onAdj(r.it.id, [...adj, x])} />
      </div>
      {r.kpi && <KpiDetails d={d} M={M} T={T} r={r} onRefresh={onRefresh && ((x) => onRefresh(x, "kpi"))} />}
      {r.master && <MasterDetails d={d} M={M} T={T} r={r} onRefresh={onRefresh && ((x) => onRefresh(x, "master"))} onCheck={onMasterCheck} />}
      {((onFreeze && canFreeze(r)) || (onUnfreeze && (r.kpi?.frozen || r.master?.frozen))) && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {onFreeze && canFreeze(r) && <Button size="sm" variant="secondary" className={FREEZE_BTN} onClick={() => onFreeze([r])}><Lock />{freezeTxt([r], mi)}</Button>}
        {onUnfreeze && (r.kpi?.frozen || r.master?.frozen) && <Button size="sm" variant="outline" className="max-sm:h-10" onClick={() => onUnfreeze(r)}>Снять фиксацию за {mi}</Button>}
      </div>}
      {onAdvance && !advFromCash(r.it) && <p className="text-muted-foreground">Выплаты по этому сотруднику идут с р/с — аванс из кассы сюда не засчитается.</p>}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {onAdvance && advFromCash(r.it) && <Button size="sm" variant="secondary" className="max-sm:h-10" onClick={() => onAdvance(r)}><Banknote />Выдать аванс</Button>}
        {(r.st !== "ok" || (r.man > 0 && !r.auto)) && <Button size="sm" className="max-sm:h-10" onClick={() => onToggle(r)}><Check />{r.st === "ok" ? "Снять отметку" : "Оплачен"}</Button>}
        {r.am.own && <Button variant="outline" size="sm" className="max-sm:h-10" onClick={() => onReset(r.it.id)}><RotateCcw />Вернуть сумму {fmt(baseAmount(d, r.it, M).a)}</Button>}
        <Button type="button" variant="outline" size="sm" className="max-sm:h-10" onClick={() => onEdit(r.it.id)}>Все настройки</Button>
      </div>
    </div>
  );
}

type Props = { d: Data; M: string; rows: MonthRow[]; T: string; mi: string; open: string | null; setOpen: (id: string | null) => void } & Acts;

export function Salary({ d, M, rows, T, mi, open, setOpen, onAdvance, onAdj, onEdit, onToggle, onPlan, onPaid, onReset, onFreeze, onRefresh, onUnfreeze, onKpiSettings, onMasterSettings, onMasterCheck }: Props) {
  const tt = salaryTotals(rows), toFreeze = rows.filter(canFreeze);
  const cols: RowColumn<MonthRow>[] = [
    { key: "name", title: "Сотрудник", main: true, cell: (r) => r.kpi || r.master ? <span className="block min-w-0">{r.it.name}<small className="num block text-[11.5px] font-normal whitespace-normal text-muted-foreground">{kpiLine(r)}</small>{r.master ? <MasterChips r={r} /> : <KpiChips r={r} />}</span> : r.it.name },
    { key: "src", title: "Откуда", sub: true, cell: (r) => srcName(r) },
    { key: "acc", title: "Начислено", cell: (r) => <span className="block text-right">{fmt(r.am.a)}{r.am.adj ? <small className={cn("block text-[11.5px] font-normal", r.am.adj > 0 ? "text-plus" : "text-minus")}>{r.am.adj > 0 ? "+" : "−"}{fmt(Math.abs(r.am.adj))} корр.</small> : null}</span> },
    { key: "paid", title: "Выдано", cell: (r) => <span className={cn("block text-right", r.paid > 0 && "text-plus")}>{r.paid ? fmt(r.paid) : "—"}</span> },
    { key: "left", title: "Осталось", align: "right", cell: (r) => (r.left ? fmt(r.left) : "—") },
    { key: "st", title: "Статус", sub: true, cell: (r) => <StatusChip r={r} T={T} dense onClick={() => onToggle(r)} /> },
  ];
  const cell = (label: string, x: { acc: number; paid: number; left: number; n: number }) => (
    <div className="glass-inner flex min-w-0 flex-col gap-0.5 rounded-2xl px-3.5 py-2.5">
      <span className="text-[11.5px] font-semibold tracking-[.05em] text-muted-foreground uppercase">{label}{x.n ? ` · ${x.n}` : ""}</span>
      <b className="num text-[17px] leading-tight whitespace-nowrap">{x.left ? fmt(x.left) : "выплачено"}</b>
      <small className="text-xs leading-snug text-muted-foreground">начислено {fmtM(x.acc)} · выдано {fmtM(x.paid)}</small>
    </div>
  );
  return (
    <Piece d={[0, 0, 12, 1]} m={[6, 0]} f={[2, 0]} title={`Зарплаты · ${mi}`} right={tt.all.left ? <Chip tone="warn">осталось {fmtM(tt.all.left)}</Chip> : <Chip tone="up">всё выдано</Chip>}>
        <div className="flex flex-col gap-3">
          <i id="pay-salary" aria-hidden="true" className="block h-0" />
          <div className={cn("grid grid-cols-1 gap-2", tt.founder.n ? "@min-[640px]/main:grid-cols-4" : "@min-[640px]/main:grid-cols-3")}>{cell("Наличными", tt.cash)}{cell("Со счёта", tt.bank)}{tt.founder.n > 0 && cell("Учредитель", tt.founder)}{cell("Всего", tt.all)}</div>
          {(onKpiSettings || onMasterSettings || (onFreeze && toFreeze.length > 0)) && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {onFreeze && toFreeze.length > 0 && <Button size="sm" variant="secondary" className={FREEZE_BTN} onClick={() => onFreeze(toFreeze)}><Lock />{freezeTxt(toFreeze, mi)}</Button>}
            {onKpiSettings && <Button size="sm" variant="outline" className="max-sm:h-10" onClick={onKpiSettings}><SlidersHorizontal />Настройки KPI</Button>}
            {onMasterSettings && <Button size="sm" variant="outline" className="max-sm:h-10" onClick={onMasterSettings}><Wrench />Работа мастера</Button>}
          </div>}
          <RowCards<MonthRow> columns={cols} rows={rows} rowKey={(r) => r.it.id} dense cardsBelow="lg" expandedKey={open} onExpandChange={setOpen}
            rowClass={(r) => (r.st === "ok" ? "opacity-90" : undefined)} empty="В этом месяце зарплатных платежей нет."
            expand={(r) => <div className="w-0 min-w-full whitespace-normal"><Details d={d} M={M} T={T} mi={mi} r={r} onAdvance={onAdvance} onAdj={onAdj} onEdit={onEdit} onToggle={onToggle} onPlan={onPlan} onPaid={onPaid} onReset={onReset} onFreeze={onFreeze} onRefresh={onRefresh} onUnfreeze={onUnfreeze} onMasterCheck={onMasterCheck} /></div>} />
          <KpiExtras d={d} M={M} T={T} />
          <MasterExtras d={d} M={M} T={T} onCheck={onMasterCheck} onSettings={onMasterSettings} />
        </div>
    </Piece>
  );
}
