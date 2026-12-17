// KPI в блоке «Зарплаты»: пометки в строке, раскрытие (диапазоны, ожидающие долги, план точки, дни «уточнить»),
// фиксация месяца и карточка «без продавца / не сопоставлено». Расчёт — kpiLogic.ts, здесь только показ.
import { Lock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/Tile";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { fmt, planVal, type MonthRow } from "./logic";
import { kpiCfgOf, kpiMonthOf, modeOf } from "./kpiLogic";
import { fmtM } from "../plan/logic";
import { dShort } from "../sales/logic";

export const KPI_MODE_RU = { off: "выкл", shared: "общий", shift: "по сменам" } as const;
const sellerName = (d: Data, pay?: string, sid?: string) => (pay && d.items[pay]?.name) || sid || "—";

/** разница фиксации и живого расчёта: null — совпадают или сравнивать нечего */
export function kpiDiff(r: MonthRow) {
  const k = r.kpi; if (!k || !k.frozen || !k.live) return null;
  const was = k.lens + k.planBonus, now = k.live.lens + k.live.planBonus;
  return was === now ? null : { was, now };
}

/** строка «оклад · линзы · план» под названием сотрудника */
/** «оклад» — если месяц без своей суммы и надбавок, иначе «сумма месяца» */
const baseWord = (r: MonthRow) => (r.mk?.plan != null || (r.mk?.adj || []).length ? "сумма месяца" : "оклад");
export const kpiLine = (r: MonthRow) => {
  const k = r.kpi!;
  return `${baseWord(r)} ${fmt(planVal(r))} · линзы ${fmt(k.lens)} · план ${k.planBonus ? "+" + fmt(k.planBonus) : "0"}`;
};

/** значки строки: ожидает, уточнить, двойной счёт, зафиксировано, пересчёт */
export function KpiChips({ r }: { r: MonthRow }) {
  const k = r.kpi; if (!k) return null;
  const diff = kpiDiff(r), un = k.live?.unclear ?? k.unclear;
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {k.pending > 0 && <Chip tone="info">ожидает {fmt(k.pending)}</Chip>}
      {un > 0 && <Chip tone="warn">уточнить {un} дн.</Chip>}
      {k.dup && <Chip tone="minus">возможен двойной счёт</Chip>}
      {k.frozen && <Chip tone="muted">зафиксировано</Chip>}
      {diff && <Chip tone="warn">пересчёт: было {fmt(diff.was)}, сейчас {fmt(diff.now)}</Chip>}
    </span>
  );
}

const H = ({ children }: { children: React.ReactNode }) => <h4 className="mb-1 text-[13px] font-semibold">{children}</h4>;

/** раскрытие строки продавца; onFreeze / onUnfreeze — только у owner/admin */
export function KpiDetails({ d, M, T, r, onFreeze, onUnfreeze }: { d: Data; M: string; T: string; r: MonthRow; onFreeze?: (rows: MonthRow[]) => void; onUnfreeze?: (r: MonthRow) => void }) {
  const k = r.kpi!, cfg = kpiCfgOf(d), km = kpiMonthOf(d, M, T), s = k.sid ? km.sellers[k.sid] : undefined, diff = kpiDiff(r);
  const pts = s ? Object.keys(s.byPoint) : [];
  const pend = pts.flatMap((p) => km.points[p]?.pending.items || []);
  const plan = s?.plan, left = plan ? Math.max(0, plan.total - plan.fact) : 0;
  const planText = !plan ? null : plan.closed ? "точка закрыта — без надбавки" : plan.total <= 0 ? "план точки не задан" : plan.hit ? "надбавка за план получена"
    : plan.forecastHit === true ? "по прогнозу надбавка будет" : plan.forecastHit === false ? "по прогнозу надбавки не будет" : "надбавки нет";
  const order = s?.point ? cfg?.shifts[s.point]?.order || [] : [];
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3 text-[13px]" onClick={(e) => e.stopPropagation()}>
      <div>
        <H>KPI за месяц{k.frozen ? " · зафиксировано" : ""}</H>
        <p className="num text-muted-foreground">{baseWord(r)} {fmt(planVal(r))} + линзы {fmt(k.lens)} + план {fmt(k.planBonus)} = <b className="text-foreground">{fmt(r.am.a)}</b></p>
        {diff && <p className="mt-1 flex flex-wrap items-center gap-2 text-warn">пересчёт: было {fmt(diff.was)}, сейчас {fmt(diff.now)}
          {onFreeze && <Button type="button" size="xs" variant="secondary" className="max-sm:h-10" onClick={() => onFreeze([r])}><RefreshCw />Обновить</Button>}</p>}
        {k.dup && <p className="mt-1 text-minus">В надбавках месяца есть строка про бонус, KPI или план — возможен двойной счёт.</p>}
      </div>
      {pts.map((p) => {
        const pr = km.points[p], bp = s!.byPoint[p], rows = pr.byBand.map((b, i, a) => ({ ...b, from: i ? a[i - 1].to : 0 })).filter((b) => b.n !== 0);
        return (
          <div key={p}>
            <H>{p} · {KPI_MODE_RU[modeOf(cfg!, p)]}</H>
            <p className="mb-1 text-muted-foreground">Линзы точки за месяц: {pr.lenses}, бонус точки {fmt(pr.bonus)}; продавцу — {fmt(bp.lens)} ({bp.lenses} шт.)</p>
            {rows.length ? <div className="num grid grid-cols-[minmax(0,1.3fr)_minmax(0,.6fr)_minmax(0,1fr)_minmax(0,1.2fr)] gap-x-2 gap-y-1 text-[12.5px]">
              {["Цена линзы", "Штук", "Ставка", "Сумма"].map((h, i) => <span key={h} className={cn("text-muted-foreground", i && "text-right")}>{h}</span>)}
              {rows.map((b, i) => [
                <span key={i + "a"} className="whitespace-nowrap">{b.to == null ? "и выше" : "до " + fmt(b.to)}</span>,
                <span key={i + "b"} className="text-right">{b.n}</span>,
                <span key={i + "c"} className="text-right whitespace-nowrap">{fmt(b.a)}</span>,
                <span key={i + "d"} className="text-right whitespace-nowrap">{fmt(b.sum)}</span>])}
            </div> : <p className="text-muted-foreground">Линз в этом месяце нет.</p>}
          </div>
        );
      })}
      {pend.length > 0 && <div>
        <H>Ждут оплаты долга · {pend.length}</H>
        {pend.slice(0, 8).map((x) => <div key={x.id} className="flex justify-between gap-3 border-b border-border py-1 last:border-0"><span className="min-w-0 truncate">{dShort(x.date)} · {x.product}</span><b className="num shrink-0 whitespace-nowrap">{fmt(x.bonus)}</b></div>)}
        {pend.length > 8 && <p className="mt-1 text-muted-foreground">и ещё {pend.length - 8}</p>}
      </div>}
      {plan && <div>
        <H>План точки {s!.point}</H>
        <p className="num">{plan.total > 0 ? <>факт {fmtM(plan.fact)} из {fmtM(plan.total)} · <b>{plan.pct}%</b>{!plan.hit && !plan.closed ? ` · до надбавки ${fmtM(left)}` : ""}</> : "план не задан"}</p>
        <p className={cn(plan.hit ? "text-plus" : "text-muted-foreground")}>{planText}</p>
      </div>}
      {!!s?.unclearDays.length && <div>
        <H>Уточнить, кто работал · {s.unclearDays.length} дн.</H>
        <p className="text-muted-foreground">По графику продавец дня не определён, бонус этих дней поделён. По графику точки: {order.length ? order.map((x) => sellerName(d, cfg?.sellers.find((y) => y.sid === x)?.pay, x)).join(", ") : "график не задан"}.</p>
        <p className="num">{[...s.unclearDays].sort().map(dShort).join(", ")}</p>
      </div>}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {onFreeze && !k.frozen && k.live && <Button size="sm" variant="secondary" className="max-sm:h-10" onClick={() => onFreeze([r])}><Lock />Зафиксировать KPI месяца</Button>}
        {onUnfreeze && k.frozen && <Button size="sm" variant="outline" className="max-sm:h-10" onClick={() => onUnfreeze(r)}>Снять фиксацию</Button>}
      </div>
    </div>
  );
}

/** карточка внизу блока: бонус дней без продавца и погашения без найденной продажи (только если есть) */
export function KpiExtras({ d, M, T }: { d: Data; M: string; T: string }) {
  const km = kpiMonthOf(d, M, T), no = km.nobody, orp = km.orphans;
  if (!no.sum && !no.days.length && !orp.length) return null;
  return (
    <div className="glass-inner flex flex-col gap-2 rounded-2xl px-3.5 py-3 text-[13px]">
      {(no.sum !== 0 || no.days.length > 0) && <div>
        <H>KPI без продавца: {fmt(no.sum)}</H>
        <p className="text-muted-foreground">В эти дни на точке не числился ни один продавец — бонус никому не начислен: {no.days.map((x) => `${x.point} ${dShort(x.date)}`).join(", ")}.</p>
      </div>}
      {orp.length > 0 && <div>
        <H>Не сопоставленные погашения · {orp.length}</H>
        {orp.slice(0, 6).map((x) => <div key={x.id} className="flex justify-between gap-3 border-b border-border py-1 last:border-0"><span className="min-w-0 truncate">{dShort(x.date)} · {x.point} · {x.product}</span><b className="num shrink-0 whitespace-nowrap">{fmt(x.sum)}</b></div>)}
        {orp.length > 6 && <p className="mt-1 text-muted-foreground">и ещё {orp.length - 6}</p>}
        <p className="mt-1 text-muted-foreground">Продажу, с которой погашено, найти не удалось — бонус за неё не начислен.</p>
      </div>}
    </div>
  );
}
