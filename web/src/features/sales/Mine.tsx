// Блоки «Продаж» для ограниченных ролей: план месяца и расходы дня (плитки), список расходов дня, «моя точка за период».
import { useMemo } from "react";
import { Card } from "@/components/Card";
import { Row, RowCell, RowName, Rows } from "@/components/Rows";
import { Tile, TileBody, TileLabel, TileSub, TileValue } from "@/components/Tile";
import type { Data } from "@/lib/types";
import { plCalc, plStats, planEnv } from "../plan/logic";
import { kpiCfgOf, kpiForSeller, type KpiSellerRes } from "../pay/kpiLogic";
import { dShort, expTitle, expVal, fmt, fmtM, plural, type Agg, type DayExp, type SaleX } from "./logic";

/** план месяца своей точки (по урезанному settings/plan): выполнено и сколько нужно в день */
export function useMonthPlan(d: Data, today: string, enabled = true) {
  return useMemo(() => {
    if (!enabled) return { total: 0, fact: 0, pct: null as number | null, need: null as number | null, left: 0 };
    const K = plCalc(planEnv(d, today), today.slice(0, 7)), total = K.c.total;
    const S = total ? plStats(planEnv(d, today), total, K.fact, K.factBefore, K.work, K.done, K.left, K.past) : null;
    return { total, fact: K.fact, pct: total ? K.fact / total : null, need: S && !K.past ? S.needDay : null, left: K.left.length };
  }, [d, today, enabled]);
}
export type MonthPlan = ReturnType<typeof useMonthPlan>;

export const PlanTile = ({ p, i = 0 }: { p: MonthPlan; i?: number }) => (
  <Tile i={i}>
    <TileLabel>План месяца</TileLabel>
    <TileBody>{p.pct != null ? <TileValue>{Math.round(p.pct * 100)}%</TileValue> : <TileValue>—</TileValue>}
      <TileSub><span>{p.total ? (p.need != null ? `нужно ${fmtM(p.need)} в день` : `${fmtM(p.fact)} из ${fmtM(p.total)}`) : "план месяца не задан"}</span></TileSub></TileBody>
  </Tile>
);

export const ExpTile = ({ sum, n, i = 0 }: { sum: number; n: number; i?: number }) => (
  <Tile i={i}>
    <TileLabel>Расходы дня</TileLabel>
    <TileBody><TileValue count={sum} compact /><TileSub><span>{n ? `${n} ${plural(n, "запись", "записи", "записей")} сегодня` : "сегодня расходов нет"}</span></TileSub></TileBody>
  </Tile>
);

/** список расходов дня своей точки; onAdd — кнопка «Внести» (если можно добавлять) */
export function ExpDayCard({ exp, onAdd, chips = [], onPick, yest, i = 0 }: { exp: DayExp[]; onAdd?: () => void; chips?: string[]; onPick?: (name: string) => void; yest?: number; i?: number }) {
  const sum = exp.reduce((x, e) => x + expVal(e), 0);
  return (
    <Card title="Расходы дня" note={exp.length ? <>−<span className="num">{fmt(sum)}</span></> : "сегодня пусто"} action={onAdd ? { label: "Внести", onClick: onAdd } : undefined} i={i} className="gap-1.5">
      {exp.length ? (
        <Rows cols="1fr auto" phone="1fr auto">
          {exp.slice(0, 6).map((e) => (
            <Row key={e.id} className="min-h-10"><RowName title={expTitle(e)} sub={dShort(e.date)} /><RowCell right>−{fmt(expVal(e))}</RowCell></Row>))}
        </Rows>) : <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          <p className="text-[15px] text-muted-foreground">Расходов за сегодня нет.{yest ? <> Вчера: <span className="num font-semibold text-foreground">−{fmt(yest)}</span></> : null}</p>
          {onPick && chips.length > 0 && <div className="flex flex-col gap-1.5"><span className="text-[13px] text-muted-foreground">Внести: {chips.slice(0, 4).join(" · ")}{chips.length > 4 ? " …" : ""}</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Шаблоны расходов">
              {chips.map((n) => <button key={n} type="button" onClick={() => onPick(n)} className="inline-flex h-8 items-center rounded-full border border-input bg-muted/50 px-3.5 text-[13px] font-medium transition-colors hover:bg-muted active:scale-[.97] max-sm:h-11">{n}</button>)}</div></div>}
        </div>}
    </Card>
  );
}

/** «Моя точка за период»: выручка, чеки, лучший день, расходы дня за период */
/** showExp=false — без строки «Расходы дня» (точки просмотра) */
export function MineCard({ a, list, expSum, title = "Моя точка за период", showExp = true, i = 0 }: { a: Agg; list: SaleX[]; expSum: number; title?: string; showExp?: boolean; i?: number }) {
  const best = useMemo(() => { const m: Record<string, number> = {}; list.forEach((s) => { m[s.date] = (m[s.date] || 0) + (+s.sum || 0); }); return Object.entries(m).sort((x, y) => y[1] - x[1])[0] || null; }, [list]);
  return (
    <Card title={title} i={i} className="gap-1.5">
      <Rows cols="1fr auto" phone="1fr auto">
        <Row className="min-h-10"><RowName title="Выручка" /><RowCell right>{fmt(a.rev)}</RowCell></Row>
        <Row className="min-h-10"><RowName title="Чеков" sub={a.checks ? `средний ${fmt(a.avg)}` : undefined} /><RowCell right>{fmt(a.checks)}</RowCell></Row>
        <Row className="min-h-10"><RowName title="Лучший день" sub={best ? dShort(best[0]) : undefined} /><RowCell right>{best ? fmt(best[1]) : "—"}</RowCell></Row>
        {showExp && <Row className="min-h-10"><RowName title="Расходы дня" /><RowCell right>{expSum ? "−" + fmt(expSum) : "—"}</RowCell></Row>}
      </Rows>
    </Card>
  );
}

/** свой KPI за месяц (null — связки нет, режим точки «выкл» или KPI не настроен): только цифры самого продавца */
export function useKpiMine(d: Data, today: string, enabled = true) {
  return useMemo(() => {
    if (!enabled) return null;
    const cfg = kpiCfgOf(d), me = cfg?.me;
    if (!cfg || !me) return null;
    const M = today.slice(0, 7), r = kpiForSeller(d, M, cfg, me, today);
    // прежние точки продавца вне его точек: их продаж у роли нет — в плитке эти дни не посчитаны
    const s = cfg.sellers.find((x) => x.sid === me), from = M + "-01", to = M + "-31";
    const away = (s?.extra || []).some((p) => !!p.point && !(p.point in cfg.points) && (!p.from || p.from <= to) && (!p.to || p.to >= from));
    return r && r.mode !== "off" ? { r, bonus: cfg.planBonus, away } : null;
  }, [d, today, enabled]);
}
export type KpiMine = NonNullable<ReturnType<typeof useKpiMine>>;

/** плитка «Мой бонус за месяц»: линзы + надбавка за план; at — время загрузки данных (мс) */
export function KpiTile({ k, planV, at, i = 0 }: { k: KpiMine; planV: boolean; at?: number; i?: number }) {
  const r: KpiSellerRes = k.r, p = r.plan, hhmm = at ? new Date(at + 5 * 3600e3).toISOString().slice(11, 16) : "";
  const planText = !planV ? "надбавка за план: — (нет доступа к плану)" : !p || p.total <= 0 || p.closed ? "план точки не задан" : p.hit ? `надбавка ${fmt(k.bonus)} получена` : `план точки ${p.pct} % · до надбавки осталось ${fmtM(Math.max(0, p.total - p.fact))}`;
  return (
    <Tile i={i}>
      <TileLabel>Мой бонус за месяц</TileLabel>
      <TileBody><TileValue count={planV ? r.total : r.lens} />
        <TileSub>{[r.mode === "shift" ? `ваших линз ${r.lenses} · начислено` : `линз точки ${r.lenses} · ваша доля ${fmt(r.lens)}`, planText, k.away && "без прежней точки", r.pending.sum > 0 && `ждёт оплаты долга ${fmtM(r.pending.sum)}`, r.unclearDays.length > 0 && `уточняет владелец: ${r.unclearDays.length} дн.`, hhmm && `на ${hhmm}`]
          .filter((x): x is string => !!x).map((x, j) => <span key={j}>{j ? "· " : ""}{x}</span>)}</TileSub></TileBody>
    </Tile>
  );
}
