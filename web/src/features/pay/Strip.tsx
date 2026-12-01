// Полоса «Платежи за месяц»: четыре плитки — всего, оплачено, осталось, просрочено (оформление как в полосе Аналитики).
import { PzStrip } from "../analytics/Puzzle";
import { BadgeCheck, CircleAlert, Clock, Wallet, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Glow, IconBox, type Tone } from "@/components/TileDeco";
import { useCountUp } from "@/lib/motion";
import { fmt } from "./logic";

const Num = ({ v }: { v: number }) => <span className="pz-v">{fmt(useCountUp(Math.round(v)))}</span>;

function Frame({ tone, accent, icon: Icon, label, value, dash, chip }: { tone?: "b"; accent?: Tone; icon: LucideIcon; label: string; value: number; dash?: boolean; chip: ReactNode }) {
  return (
    <section className="pz-i pz-t" data-tone={tone} style={{ "--sp": 1, "--sm": 3, "--sd": 3 } as CSSProperties}>
      <div className="pz-in isolate">
        {accent && <Glow tone={accent} />}
        <div className="flex items-start justify-between gap-2">
          <span className="pz-lbl" style={tone ? { color: "rgb(255 255 255 / .9)" } : undefined}>{label}</span>
          <span className="@max-[1499px]/main:hidden">
            {tone ? <span aria-hidden="true" className="grid size-10 place-items-center rounded-[13px] bg-white/20"><Icon className="size-5" strokeWidth={1.9} /></span> : <IconBox icon={Icon} tone={accent} />}
          </span>
        </div>
        <div className="flex items-end justify-between gap-2">
          {dash ? <span className="pz-v">—</span> : <Num v={value} />}
          <span className="pz-s min-w-0 line-clamp-2 text-right @max-[639px]/main:hidden">{chip}</span>
        </div>
      </div>
    </section>
  );
}

type P = { total: number; paid: number; left: number; late: number; lateSum: number; sub: ReactNode; lateChip: ReactNode; allChip: ReactNode; okChip: ReactNode };
export function PayStrip({ total, paid, left, lateSum, late, sub, lateChip, allChip, okChip }: P) {
  return (
    <PzStrip>
      <Frame tone="b" icon={Wallet} label="Платежи за месяц" value={total} chip={allChip} />
      <Frame accent="plus" icon={BadgeCheck} label="Оплачено" value={paid} chip={okChip} />
      <Frame accent="warn" icon={Clock} label="Осталось оплатить" value={left} chip={sub} />
      <Frame accent="minus" icon={CircleAlert} label="Просрочено" value={lateSum} dash={!late} chip={lateChip} />
    </PzStrip>
  );
}
