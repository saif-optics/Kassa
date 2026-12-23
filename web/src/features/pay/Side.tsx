// Блоки правой колонки «пазла»: ближайшие 7 дней, долги, суммы по статьям, откуда платим.
import { Check } from "lucide-react";
import { Bar, Chip, Piece, Scroll } from "../analytics/Puzzle";
import { Glow, TONE_VAR } from "@/components/TileDeco";
import type { PayItem } from "@/lib/types";
import { CATS, dDiff, dLong, dueLeft, fmt, groupName, type MonthRow } from "./logic";
import { fmtM, monthTitle } from "../plan/logic";
import { pointColor } from "../analytics/base";

const dotCol = (r: MonthRow) => (r.st === "late" ? "var(--minus)" : r.st === "today" || r.st === "part" ? "var(--warn)" : "var(--muted-foreground)");
const empty = (t: string) => <p className="text-[13px] text-muted-foreground">{t}</p>;
// чтобы свечение (-z-10) рисовалось поверх фона блока, а не под ним
const ISO = "[&>.pz-in]:isolate";

type SoonP = { rows: MonthRow[]; T: string; cur: boolean; onOpen: (id: string) => void; onToggle: (r: MonthRow) => void };
/** «Ближайшие 7 дней»: только то, что уже пора платить, — работа мастера идущего месяца копится до его конца и сюда не входит (dueLeft) */
export function Soon({ rows, T, cur, onOpen, onToggle }: SoonP) {
  const L = cur ? rows.filter((r) => r.st !== "ok" && dueLeft(r) > 0 && (r.due < T || dDiff(T, r.due) <= 7)) : [];
  const need = L.reduce((s, r) => s + dueLeft(r), 0);
  return (
    <Piece d={[7, 0, 5, 1]} m={[3, 230]} f={[2, 0]} title="Ближайшие 7 дней" className={ISO}
      right={L.length ? <Chip tone="bad">нужно {fmtM(need)}</Chip> : undefined}>
      <Glow tone="minus" />
      <Scroll>
        {L.length ? L.map((r) => (
          <div key={r.it.id} className="flex min-h-[35px] items-center gap-2.5 border-t border-foreground/8 first:border-t-0">
            <i className="h-7 w-[3px] shrink-0 rounded-full" style={{ background: dotCol(r) }} />
            <button type="button" onClick={() => onOpen(r.it.id)} className="flex min-w-0 flex-1 flex-col text-left leading-tight outline-none hover:underline max-sm:min-h-10 max-sm:justify-center">
              <b className="truncate text-[14px] font-semibold">{r.it.name}</b>
              <small className="truncate text-xs text-muted-foreground">{dLong(r.due)}{r.st === "late" ? " · просрочено" : r.st === "part" ? " · частично" : ""}</small>
            </button>
            <b className="num shrink-0 text-[15px]">{fmt(dueLeft(r))}</b>
            <button type="button" onClick={() => onToggle(r)} title="Отметить оплаченным" aria-label={`${r.it.name}: отметить оплаченным`}
              className="grid size-7 max-sm:size-10 shrink-0 place-items-center rounded-lg bg-plus-soft text-plus outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-primary/50"><Check className="size-4" /></button>
          </div>
        )) : empty(cur ? "На неделю вперёд всё оплачено." : "Показывается для текущего месяца.")}
      </Scroll>
    </Piece>
  );
}

export type DebtRow = { it: PayItem; total: number; paid: number; left: number | null; pct: number | null };
/** подпись долга, который копится: «+1 млн в месяц с мар 2026» */
export const accrueText = (it: PayItem) => (+(it.accrue || 0) > 0 ? `+${fmtM(+(it.accrue || 0))} в месяц${it.from ? " с " + monthTitle(it.from) : ""}` : "");

function DebtLine({ d, onEdit }: { d: DebtRow; onEdit: (id: string) => void }) {
  const acc = accrueText(d.it);
  return (
    <button type="button" onClick={() => onEdit(d.it.id)} className="flex flex-col gap-1 text-left outline-none hover:brightness-110">
      <span className="flex items-baseline justify-between gap-3"><b className="truncate text-[14px] font-semibold">{d.it.name}</b><b className="num shrink-0 text-[15px]">{d.left == null ? "сумма не указана" : fmt(d.left)}</b></span>
      {acc && <small className="num truncate text-xs text-muted-foreground">{acc}</small>}
      <span className="flex items-center gap-3">{d.total > 0 ? <Bar v={d.pct || 0} color={TONE_VAR.brand} h={6} className="flex-1" /> : <span className="flex-1" />}
        <small className="shrink-0 text-xs text-muted-foreground" title={`погашено ${fmt(d.paid)}`}>{fmtM(d.paid)}{d.total ? ` из ${fmtM(d.total)} · ${Math.round((d.pct || 0) * 100)}%` : " погашено"}</small></span>
    </button>
  );
}

/** долги одного кредитора (group): заголовок с общим остатком и строки по точкам цветом точки */
function DebtGroup({ name, rows, points, onEdit }: { name: string; rows: DebtRow[]; points: string[]; onEdit: (id: string) => void }) {
  const left = rows.reduce((s, r) => s + (r.left || 0), 0), none = rows.every((r) => r.left == null);
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3"><b className="truncate text-[14px] font-semibold">{name}</b><b className="num shrink-0 text-[15px]">{none ? "сумма не указана" : fmt(left)}</b></span>
      {rows.map((r) => {
        const p = r.it.point && r.it.point !== "Общее" ? r.it.point : "", acc = accrueText(r.it);
        return (
          <button key={r.it.id} type="button" onClick={() => onEdit(r.it.id)} title={r.it.name} className="flex min-h-7 items-center justify-between gap-3 pl-3 text-left text-[13px] outline-none hover:brightness-110 max-sm:min-h-10">
            <span className="flex min-w-0 items-center gap-1.5">{p && <i className="size-2 shrink-0 rounded-full" style={{ background: pointColor(points, p) }} />}
              <span className="truncate" style={p ? { color: pointColor(points, p) } : undefined}>{p || r.it.name}</span>{acc && <small className="num truncate text-xs text-muted-foreground">{acc}</small>}</span>
            <span className="num shrink-0 font-semibold">{r.left == null ? "—" : fmt(r.left)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Debts({ debts, points, onEdit, onAdd }: { debts: DebtRow[]; points: string[]; onEdit: (id: string) => void; onAdd: () => void }) {
  // строки одной группы — вместе, на месте первой из них; без группы — как раньше
  const out: { key: string; group?: string; rows: DebtRow[] }[] = [];
  debts.forEach((d) => { const g = d.it.group; const o = g ? out.find((x) => x.group === g) : undefined; if (o) o.rows.push(d); else out.push({ key: g ? "g:" + g : d.it.id, group: g, rows: [d] }); });
  return (
    <Piece d={[7, 1, 5, 1]} m={[3, 230]} f={[2, 0]} title="Долги"
      right={<button type="button" onClick={onAdd} className="text-[13px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/50 max-sm:-my-3 max-sm:py-3">+ долг</button>}>
      <Scroll>
        <div className="flex flex-col gap-3">
          {out.map((x) => x.group ? <DebtGroup key={x.key} name={groupName(x.group)} rows={x.rows} points={points} onEdit={onEdit} /> : <DebtLine key={x.key} d={x.rows[0]} onEdit={onEdit} />)}
          {!debts.length && empty("Долгов нет.")}
        </div>
      </Scroll>
    </Piece>
  );
}

export function ByCat({ rows }: { rows: MonthRow[] }) {
  const by: Record<string, number> = {}; rows.forEach((r) => (by[r.it.cat || "other"] = (by[r.it.cat || "other"] || 0) + r.am.a));
  const E = Object.entries(by).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...E.map((e) => e[1]));
  return (
    <Piece d={[7, 2, 5, 1]} m={[3, 230]} f={[2, 0]} title="По статьям" note="млн">
      <Scroll>
        {E.length ? (
          <div className="grid grid-flow-col grid-cols-1 gap-x-6 @min-[640px]/main:grid-cols-2" style={{ gridTemplateRows: `repeat(${Math.ceil(E.length / 2)}, 28px)` }}>
            {E.map(([k, v], i) => (
              <div key={k} className="grid min-w-0 grid-cols-[76px_minmax(0,1fr)_auto] items-center gap-2.5 text-[13.5px]">
                <span className="truncate text-foreground/85">{CATS[k] || CATS.other}</span>
                <Bar v={v / mx} color={`var(--chart-${(i % 5) + 1})`} h={6} />
                <b className="num min-w-[36px] text-right">{(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(".", ",")}</b>
              </div>
            ))}
          </div>
        ) : empty("Платежей нет.")}
      </Scroll>
    </Piece>
  );
}

const SRC_ROWS: [PayItem["src"], string, string, string][] = [
  ["bank", "Р/с", "банк, перечисления", TONE_VAR.brand], ["cash", "Касса", "наличными с точек", TONE_VAR.warn], ["founder", "Учредитель", "из своих средств", TONE_VAR.info],
];
export function Source({ rows, mi }: { rows: MonthRow[]; mi: string }) {
  const sums = SRC_ROWS.map(([k, name, cap, col]) => ({ k, name, cap, col, v: rows.filter((r) => r.it.src === k).reduce((s, r) => s + r.am.a, 0) }));
  const tot = sums.reduce((s, x) => s + x.v, 0), shown = sums.filter((x) => x.v > 0 || x.k !== "founder");
  return (
    <Piece d={[7, 3, 5, 1]} m={[3, 230]} f={[2, 0]} title="Откуда платим" note={mi}>
      <Scroll>
        <div className="flex flex-col gap-3">
          {shown.map((x) => (
            <div key={x.k} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-3"><b className="text-[15px] font-semibold">{x.name}</b><b className="num text-[17px]">{fmt(x.v)}</b></span>
              <span className="flex items-center gap-3"><Bar v={tot ? x.v / tot : 0} color={x.col} h={6} className="flex-1" />
                <small className="shrink-0 text-xs text-muted-foreground">{x.cap} · {tot ? Math.round((x.v / tot) * 100) : 0}%</small></span>
            </div>
          ))}
        </div>
      </Scroll>
    </Piece>
  );
}
