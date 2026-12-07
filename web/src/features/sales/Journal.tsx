// «Журнал продаж по дням»: день за днём, строка на точку (итоги слева, чеки карточками в ряд); правка, удаление, выгрузка.
import { useState } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/Card";
import { cn } from "@/lib/utils";
import { PAYCOL, PAYS, PAYSHORT, WD, discOf, fmt, journalOf, payOf, plural, pointColor, wdIdx, type Ctx, type Filter, type SaleX } from "./logic";
import { Note, Pager, usePager } from "./parts";
import { useWidth } from "./useWidth";

type J = ReturnType<typeof journalOf>;

/** высота чека в строках: заголовок (≈ 0,6 строки) + позиции */
const chkH = (g: { items: unknown[] }) => g.items.length + 0.6;
/** число колонок: чеков не больше, чем помещается, — по колонке на чек; иначе наибольшее k (не больше, чем влезает по 24rem), где пустота от растяжения ≤ 17% высоты всех чеков;
 *  нет такого — k с наименьшей пустотой (не меньше двух колонок); один столбец — только если по ширине влезает один */
function pickCols<T extends { items: unknown[] }>(gs: T[], fit: number): T[][] {
  if (gs.length <= fit) return gs.map((g) => [g]);
  if (fit < 2) return [gs];
  const total = gs.reduce((a, g) => a + chkH(g), 0); let best: T[][] = [], bs = Infinity;
  for (let k = fit; k >= 2; k--) {
    const lay = splitCols(gs, k), hs = lay.map((c) => c.reduce((a, g) => a + chkH(g), 0)), mx = Math.max(...hs), st = hs.reduce((a, h) => a + (mx - h), 0);
    if (st <= 0.17 * total) return lay;
    if (st < bs) { bs = st; best = lay; }
  }
  return best;
}

/** чеки по порядку ровно в n колонок так, чтобы самая высокая колонка была как можно ниже (линейное разбиение, DP) */
function splitCols<T extends { items: unknown[] }>(gs: T[], n: number): T[][] {
  const m = gs.length; n = Math.max(1, Math.min(n, m));
  const pre = [0]; gs.forEach((g) => pre.push(pre[pre.length - 1] + chkH(g)));
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity)), cut = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  dp[0][0] = 0;
  for (let j = 1; j <= n; j++) for (let i = j; i <= m; i++) for (let p = j - 1; p < i; p++) {
    const v = Math.max(dp[j - 1][p], pre[i] - pre[p]);
    if (v < dp[j][i] - 1e-9) { dp[j][i] = v; cut[j][i] = p; }
  }
  const out: T[][] = []; let i = m;
  for (let j = n; j >= 1; j--) { const p = cut[j][i]; out.unshift(gs.slice(p, i)); i = p; }
  return out;
}

function Row({ s, payW, editingId, onEdit, onDelete, canEdit }: { payW: string; canEdit: boolean; s: SaleX; editingId: string | null; onEdit: (s: SaleX) => void; onDelete: (id: string) => void }) {
  const [ask, setAsk] = useState(false), d = discOf(s), p = payOf(s);
  const del = () => { if (!ask) { setAsk(true); setTimeout(() => setAsk(false), 3000); return; } onDelete(s.id); };
  return (
    <div style={{ gridTemplateColumns: `minmax(0,1fr) ${payW} auto` }} className={cn("grid items-center gap-x-2 rounded-lg px-2 py-1.5", s.id === editingId && "bg-accent")}>
      <span className="flex min-w-0 items-baseline gap-1 text-[13.5px] leading-snug" title={`${s.cat || ""} · ${s.product || ""}${(s.qty || 0) > 1 ? ` · ${s.qty} шт × ${fmt(s.price || 0)}` : ""}${d ? ` · скидка ${fmt(d)}` : ""}${s.debt ? ` · долг ${fmt(s.debt)}` : ""}`}>
        <span className="min-w-0 truncate max-sm:line-clamp-2 max-sm:whitespace-normal">{s.product}</span>
        {(s.qty || 0) > 1 && <small className="shrink-0 whitespace-nowrap text-muted-foreground">{s.qty}×{fmt(s.price || 0)}</small>}{d ? <small className="shrink-0 whitespace-nowrap text-muted-foreground">−{fmt(d)}</small> : null}
        {s.debt ? <small className="shrink-0 whitespace-nowrap font-semibold text-minus">долг {fmt(s.debt)}</small> : null}</span>
      <span className="flex shrink-0 flex-nowrap justify-end gap-1">{Object.keys(p).filter((k) => p[k]).map((k) => <span key={k} title={`${k}: ${fmt(p[k])}`} className="rounded px-1.5 py-px text-[10.5px] font-semibold" style={{ color: PAYCOL[k] || "var(--muted-foreground)", background: `color-mix(in oklab, ${PAYCOL[k] || "var(--muted-foreground)"} 16%, transparent)` }}>{PAYSHORT[k] || k}</span>)}</span>
      <span className={cn("flex shrink-0 items-center justify-end gap-0.5 whitespace-nowrap", canEdit ? "w-[9.5rem]" : "w-[6.25rem]")}><b className="num mr-1 text-[13.5px]">{fmt(s.sum)}</b>
        {canEdit && <><Button type="button" variant="ghost" size="icon-xs" data-se={s.id} aria-label="Изменить" title="Изменить" onClick={() => onEdit(s)}><Pencil /></Button>
        <Button type="button" variant="ghost" size="icon-xs" data-sd={s.id} aria-label="Удалить" title="Удалить" onClick={del} className={cn(ask && "bg-minus-soft px-1 text-minus")}>{ask ? <span className="text-[11px] font-semibold">удалить?</span> : <Trash2 />}</Button></>}</span>
    </div>
  );
}

/** что из денег точки показывать в строке журнала: Б/Ч → в кассу (cash) и расходы дня (exp); без money — всё */
export type JournalMoney = (pt: string) => { cash: boolean; exp: boolean };
function Col({ col, points, editingId, onEdit, onDelete, canEdit, money }: { canEdit: (s: SaleX) => boolean; col: J["cols"][number]; points: string[]; editingId: string | null; onEdit: (s: SaleX) => void; onDelete: (id: string) => void; money?: JournalMoney }) {
  const mo = money ? money(col.pt) : { cash: true, exp: true };
  const pg = usePager(col.groups.length), color = pointColor(col.pt, points), cash = (col.pay["Наличные"] || 0) - col.ex;
  const sumOf = (g: { items: SaleX[] }) => g.items.reduce((x, s) => x + (+s.sum || 0), 0);
  // зона значков оплаты — по самому широкому набору значков внутри этого чека
  const payW = (g: { items: SaleX[] }) => { const m = Math.max(1, ...g.items.map((s) => Object.keys(payOf(s)).filter((k) => payOf(s)[k]).length)); return `${(m * 2.15 + (m - 1) * 0.25).toFixed(2)}rem`; };
  const [wrap, w] = useWidth<HTMLDivElement>(), page = pg.slice(col.groups);
  const rem = typeof document === "undefined" ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const fit = Math.max(1, Math.floor((w - 20 + 8) / (24 * rem + 8))), lay = pickCols(page, fit);
  // строка точки: слева итоги точки, справа чеки карточками в ряд
  return (
    <div ref={wrap} className="glass-inner flex min-w-0 flex-col overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-border px-3.5 py-2.5" style={{ boxShadow: `inset 3px 0 0 ${color}` }}>
        <span className="flex min-w-0 items-center gap-2 font-semibold"><i className="size-2.5 shrink-0 rounded-full" style={{ background: color }} /><span className="truncate">{col.pt}</span><small className="shrink-0 font-normal text-muted-foreground">{col.items.length} поз.</small></span>
        <b className="num text-[20px] leading-tight tracking-tight">{fmt(col.sum)}</b>
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px]">
          {PAYS.filter((p) => col.pay[p]).map((p) => <span key={p} className="flex gap-1.5"><span className="text-muted-foreground">{PAYSHORT[p] || p}</span><span className="num">{fmt(col.pay[p])}</span></span>)}
          {!Object.keys(col.pay).length && <span className="text-muted-foreground">продаж нет</span>}
          {mo.exp && col.ex ? <span className="flex gap-1.5"><span className="text-muted-foreground">Расходы дня</span><span className="num text-minus">−{fmt(col.ex)}</span></span> : null}
          {mo.cash && (col.ex || col.pay["Наличные"]) ? <span className="flex gap-1.5"><span className="text-muted-foreground">Б/Ч {col.kassa ? "→ в кассу" : "· на точке"}</span><b className="num">{fmt(cash)}</b></span> : null}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2 p-2.5">
        {col.items.length ? <>
          {/* чеки по порядку номеров, колонки заполняются до одинаковой высоты (по числу строк); число колонок — см. pickCols (ширина колонки ≥ 24rem) */}
          <div className="grid items-stretch gap-2" style={{ gridTemplateColumns: `repeat(${lay.length}, minmax(0, 1fr))` }}>
            {lay.map((cc, k) => (
              <div key={k} className="flex min-w-0 flex-col gap-2">
                {cc.map((g, j) => (
                  <div key={(g.c || g.items[0].id) + j} className={cn("flex min-w-0 flex-col rounded-xl border border-border bg-muted/40 py-1", j === cc.length - 1 && "flex-1")}>
                    <div className="flex justify-between gap-2 px-2.5 pt-0.5 text-[11.5px] font-semibold text-muted-foreground"><span className="truncate">{g.c ? "Чек №" + g.c : "Без чека"}</span>{g.items.length > 1 && <span className="num">{fmt(sumOf(g))}</span>}</div>
                    {g.items.map((s) => <Row key={s.id} s={s} payW={payW(g)} canEdit={canEdit(s)} editingId={editingId} onEdit={onEdit} onDelete={onDelete} />)}
                  </div>))}
              </div>))}
          </div>
          <Pager pg={pg} className="px-1" /></>
          : <div className="grid h-full place-items-center py-4 text-[13px] text-muted-foreground">Продаж нет</div>}
      </div>
    </div>
  );
}

export function Journal({ c, F, list, jDay, setJDay, editingId, onEdit, onDelete, onCsv, onXlsx, msg, canEdit = () => true, money, i = 0 }: { i?: number; canEdit?: (s: SaleX) => boolean; money?: JournalMoney;
  c: Ctx; F: Filter; list: SaleX[]; jDay: string; setJDay: (d: string) => void; editingId: string | null; onEdit: (s: SaleX) => void; onDelete: (id: string) => void;
  onCsv: () => void; onXlsx: () => void; msg: { t: string; bad?: boolean } | null;
}) {
  const J = journalOf(c, F, list, jDay), n = J.dayList.length;
  return (
    <Card title="Журнал продаж по дням" i={i}>
      <Note>{`Стрелки листают дни с продажами. Выгрузка CSV и Excel берёт все записи за период фильтра (${list.length} ${plural(list.length, "позиция", "позиции", "позиций")}).`}</Note>
      <div className="grid grid-cols-2 gap-2 sm:flex"><Button type="button" variant="secondary" onClick={onCsv} className="max-sm:h-11"><FileText />CSV</Button><Button type="button" variant="secondary" onClick={onXlsx} className="max-sm:h-11"><FileSpreadsheet />Excel</Button></div>
      <p role="status" className={cn("text-[13px] empty:hidden", msg?.bad ? "text-minus" : "text-plus")}>{msg?.t}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="icon" aria-label="Предыдущий день" disabled={!J.prev} onClick={() => setJDay(J.prev)}><ChevronLeft /></Button>
        <Input type="date" aria-label="День журнала" value={J.day} onChange={(e) => e.target.value && setJDay(e.target.value)} className="num w-40" />
        <Button type="button" variant="secondary" size="icon" aria-label="Следующий день" disabled={!J.next} onClick={() => setJDay(J.next)}><ChevronRight /></Button>
        <span className="text-[13px] text-muted-foreground">{WD[wdIdx(J.day)]} · {n} {plural(n, "позиция", "позиции", "позиций")} · {fmt(J.tot)} сум</span>
      </div>
      {n ? <div className="flex flex-col gap-3">
        {J.cols.map((col) => <Col key={col.pt} col={col} canEdit={canEdit} money={money} points={c.settings.points} editingId={editingId} onEdit={onEdit} onDelete={onDelete} />)}</div>
        : <p className="py-6 text-center text-[13px] text-muted-foreground">В этот день продаж нет. Выберите другой день.</p>}
    </Card>
  );
}
