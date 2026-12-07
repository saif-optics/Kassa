// Плитка «Долги и деньги»: что есть сейчас (счёт и наличные), сколько нужно до конца текущего месяца и сколько должны всего.
// Порядка погашения нет — только суммы. Видят только владелец и админ (раздел «Платежи»).
import { Piece } from "../analytics/Puzzle";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { fmtM } from "../plan/logic";
import { debtTotals, fmt, needMonth } from "./logic";

const dm = (d: string) => d.slice(8, 10) + "." + d.slice(5, 7);
const Sum = ({ v, className }: { v: number; className?: string }) => <b className={cn("num shrink-0 whitespace-nowrap", className)} title={fmt(v) + " сум"}>{fmtM(v)}</b>;
const Line = ({ k, children, className }: { k: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <div className={cn("flex min-w-0 items-baseline justify-between gap-3 text-[13.5px]", className)}><span className="min-w-0 truncate text-foreground/85">{k}</span>{children}</div>
);
const Head = ({ t }: { t: string }) => <span className="pz-lbl">{t}</span>;
/** хватает ли: остаётся X (зелёным) или не хватает X (красным); без суммы на руках — нет данных */
function Enough({ have, need }: { have: number | null; need: number }) {
  if (have == null) return <span className="text-xs whitespace-nowrap text-muted-foreground">нет выписки</span>;
  const r = have - need;
  return r >= 0 ? <span className="text-xs whitespace-nowrap text-plus">Остаётся <b className="num">{fmtM(r)}</b></span> : <span className="text-xs whitespace-nowrap text-minus">Не хватает <b className="num">{fmtM(-r)}</b></span>;
}

export function Money({ d, T, start }: { d: Data; T: string; start: { cash: number; bank: number; bankDay: string | null } }) {
  const bank = start.bankDay ? start.bank : null, cash = start.cash;
  const need = needMonth(d, T), late = need.lateBank + need.lateCash;
  const dt = debtTotals(d, T);
  return (
    <Piece d={[0, 0, 12, 1]} m={[6, 0]} f={[2, 0]} title="Долги и деньги">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-x-8 gap-y-4 @min-[640px]/main:grid-cols-3">
        <section className="flex min-w-0 flex-col gap-1.5" aria-label="Есть">
          <Head t="Есть" />
          <Line k={<>На счёте <small className="text-xs text-muted-foreground">{start.bankDay ? "по выписке " + dm(start.bankDay) : ""}</small></>}>
            {bank == null ? <span className="text-xs whitespace-nowrap text-muted-foreground">нет выписки</span> : <Sum v={bank} />}
          </Line>
          <Line k="Наличными"><Sum v={cash} /></Line>
          <Line k={<b>{bank == null ? "Итого без счёта" : "Итого"}</b>} className="border-t border-foreground/8 pt-1.5"><Sum v={(bank || 0) + cash} className="text-[15px]" /></Line>
        </section>
        <section className="flex min-w-0 flex-col gap-1.5" aria-label="Нужно до конца месяца">
          <Head t="Нужно до конца месяца" />
          <Line k="Со счёта"><span className="flex items-baseline gap-2"><Enough have={bank} need={need.bank} /><Sum v={need.bank} /></span></Line>
          <Line k="Наличными"><span className="flex items-baseline gap-2"><Enough have={cash} need={need.cash} /><Sum v={need.cash} /></span></Line>
          {late > 0 && <Line k={<span className="text-minus">просрочено с прошлых месяцев</span>}><Sum v={late} className="text-minus" /></Line>}
          <small className="text-xs leading-snug text-muted-foreground">без будущей выручки; с выручкой — прогноз в календаре</small>
        </section>
        <section className="flex min-h-0 min-w-0 flex-col gap-1.5" aria-label="Должны всего">
          <Line k={<span className="pz-lbl">Должны всего</span>}><Sum v={dt.sum} className="text-[15px]" /></Line>
            <div className="flex flex-col gap-1">
              {dt.lines.map((l) => (
                <div key={l.key} className="flex min-w-0 flex-col">
                  <Line k={l.name}><Sum v={l.left} /></Line>
                  {l.rate ? <small className="num truncate text-xs text-muted-foreground">по курсу {fmt(l.rate)}</small> : null}
                </div>
              ))}
              {dt.noSum > 0 && <small className="text-xs text-muted-foreground">сумма не указана · {dt.noSum}</small>}
              {!dt.lines.length && !dt.noSum && <small className="text-xs text-muted-foreground">Долгов нет.</small>}
            </div>
        </section>
      </div>
    </Piece>
  );
}
