// Полоса «Линз»: четыре плитки — продано, выручка, средняя цена, чеки с оправой (оформление как в полосе Платежей).
import { PzStrip } from "../analytics/Puzzle";
import { Banknote, ScanEye, TrendingUp, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";
import { Glow, IconBox, TONE_VAR, type Tone } from "@/components/TileDeco";
import { DUR, EASE, useCountUp, useReducedMotion } from "@/lib/motion";
import { Spark } from "../analytics/charts";
import { fmt, fmtM, pctF } from "../analytics/util";

/** кольцо доли 40 px с плавным заполнением */
export function Ring({ p, tone }: { p: number; tone: Tone }) {
  const R = 16, C = 2 * Math.PI * R, v = Math.max(0, Math.min(1, p)), reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 40 40" className="size-10 shrink-0" role="img" aria-label={pctF(v)}>
      <circle cx="20" cy="20" r={R} fill="none" strokeWidth="5" stroke="var(--border)" />
      <motion.circle cx="20" cy="20" r={R} fill="none" strokeWidth="5" strokeLinecap="round" stroke={TONE_VAR[tone]} strokeDasharray={C} transform="rotate(-90 20 20)"
        initial={{ strokeDashoffset: reduce ? C * (1 - v) : C }} animate={{ strokeDashoffset: C * (1 - v) }} transition={{ duration: DUR.land, ease: EASE.expo }} />
    </svg>
  );
}

function Frame({ blue, glow, icon: Icon, ring, spark, full, label, value, sub, hint, sp, className }: {
  blue?: boolean; glow?: Tone; icon?: LucideIcon; ring?: { p: number; tone: Tone }; spark?: number[]; full?: string; label: string; value: ReactNode; sub: ReactNode; hint?: string; sp: number; className?: string;
}) {
  return (
    <section className={"pz-i pz-t " + (className ?? "")} data-tone={blue ? "b" : undefined} style={{ "--sp": sp, "--sm": 3, "--sd": 3 } as CSSProperties}>
      <div className="pz-in isolate" title={hint}>
        {glow && <Glow tone={glow} />}
        <div className="flex items-start justify-between gap-2">
          <span className="pz-lbl" style={blue ? { color: "rgb(255 255 255 / .9)" } : undefined}>{label}</span>
          {ring ? <Ring {...ring} /> : spark ? <Spark vals={spark} color="var(--primary)" /> : Icon && (
            <span className="@max-[1499px]/main:hidden">
              {blue ? <span aria-hidden="true" className="grid size-10 place-items-center rounded-[13px] bg-white/20"><Icon className="size-5" strokeWidth={1.9} /></span> : <IconBox icon={Icon} tone={glow} />}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <span className="pz-v">{value}</span>
          <span className="pz-s min-w-0 truncate text-right">{sub}</span>
        </div>
        {full && <span className="pz-s -mt-1 @min-[640px]/main:hidden">{full}</span>}
      </div>
    </section>
  );
}

export interface StripIn { units: number; n: number; checks: number; rev: number; share: number; unitPrice: number; spark?: number[]; both: number; fr: number }
export function LensStrip({ s }: { s: StripIn }) {
  const u = Math.round(useCountUp(s.units)), rev = useCountUp(s.rev), up = Math.round(useCountUp(s.unitPrice));
  const pc = s.fr ? s.both / s.fr : 0;
  return (
    <PzStrip>
      <Frame sp={2} blue icon={ScanEye} label="Очковых линз продано" value={fmt(u) + " шт"} sub={`${fmt(s.n)} поз. · ${fmt(s.checks)} чеков`} hint={`${fmt(s.n)} позиций в ${fmt(s.checks)} чеках`} />
      <Frame sp={1} glow="info" ring={{ p: s.share, tone: "info" }} label="Выручка с линз" value={fmtM(rev)} sub={`${pctF(s.share)} всей выручки`} hint={`${fmt(s.rev)} сум`} full={`${fmt(s.rev)} сум`} />
      <Frame sp={1} glow="brand" icon={Banknote} spark={s.spark} label="Средняя цена линзы" value={fmt(up)} sub="сум за 1 шт" hint={"Линия на мини-графике — средняя цена по дням"} />
      <Frame sp={2} glow="plus" ring={s.fr ? { p: pc, tone: "plus" } : undefined} icon={TrendingUp} label="Чеки с оправой и линзами" value={s.fr ? pctF(pc) : "—"} sub={`${s.both} из ${s.fr} чеков с оправой`} />
    </PzStrip>
  );
}
