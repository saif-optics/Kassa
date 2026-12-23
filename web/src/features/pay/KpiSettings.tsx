// «Настройки KPI» (owner/admin): шкала бонуса за линзу, надбавка за план, режим точек, график смен, связки продавцов.
// Сохраняется документ settings/kpi после validateKpiCfg; ошибки — toast, запись не идёт. Непонятный ввод в числовом поле не стирается:
// красная рамка, подсказка под полем, «Сохранить» неактивна.
import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Segments } from "@/components/Segments";
import { useAccess } from "@/lib/access";
import { parseAmount } from "@/lib/amount";
import { cn } from "@/lib/utils";
import { useMutations } from "@/lib/useData";
import type { Data, KpiCfg, KpiMode } from "@/lib/types";
import { useUsers } from "../tasks/common";
import { fmt } from "./logic";
import { KPI_DEFAULT_PLAN_BONUS, KPI_DEFAULT_SCALE, kpiCfgOf, validateKpiCfg } from "./kpiLogic";
import { toastDone } from "@/components/Done";

type DPer = { point: string; from: string; to: string };
type DSeller = { sid: string; email: string; pay: string; emp: string; point: string; from: string; to: string; extra: DPer[] };
type DShift = { anchor: string; days: string; order: string[]; override: { date: string; sid: string }[] };
type Draft = { scale: { to: string; a: string }[]; planBonus: string; points: Record<string, KpiMode>; shifts: Record<string, DShift>; sellers: DSeller[] };
const NONE = "__none";
const MODES = [{ key: "off", label: "выкл" }, { key: "shared", label: "общий" }, { key: "shift", label: "по сменам" }];

const toDraft = (c: KpiCfg | null): Draft => {
  const sc = c?.scale?.length ? c.scale : KPI_DEFAULT_SCALE;
  return {
    scale: sc.map((b) => ({ to: b.to == null ? "" : fmt(b.to), a: fmt(b.a) })), planBonus: fmt(c ? c.planBonus : KPI_DEFAULT_PLAN_BONUS), points: { ...(c?.points || {}) },
    shifts: Object.fromEntries(Object.entries(c?.shifts || {}).map(([p, s]) => [p, { anchor: s.anchor, days: String(s.days), order: [...s.order], override: Object.entries(s.override || {}).sort().map(([date, sid]) => ({ date, sid })) }])),
    sellers: (c?.sellers || []).map((s) => ({ sid: s.sid, email: s.email || "", pay: s.pay || "", emp: s.emp || "", point: s.point || "", from: s.from || "", to: s.to || "", extra: (s.extra || []).map((e) => ({ point: e.point || "", from: e.from || "", to: e.to || "" })) })),
  };
};
const sum = (v: string) => parseAmount(v).v;
const DAYS_ERR = "Впишите число дней цифрами, например 2";
/** замечание к полю «дней подряд»: только цифры */
const badDays = (v: string) => (/^\s*\d*\s*$/.test(v) ? "" : DAYS_ERR);
const Err = ({ id, t }: { id: string; t?: string }) => (t ? <small id={id} role="alert" className="block pt-1 text-[12.5px] leading-snug text-minus">{t}</small> : null);
const toRaw = (x: Draft) => ({
  scale: x.scale.map((b, i, a) => ({ to: i === a.length - 1 ? null : sum(b.to), a: sum(b.a) })),
  planBonus: sum(x.planBonus),
  points: x.points,
  shifts: Object.fromEntries(Object.entries(x.shifts).filter(([p]) => x.points[p] === "shift").map(([p, s]) => [p, { anchor: s.anchor, days: sum(s.days), order: s.order.filter(Boolean), override: Object.fromEntries(s.override.filter((o) => o.date || o.sid).map((o) => [o.date, o.sid])) }])),
  sellers: x.sellers.map((s) => ({ sid: s.sid, email: s.email.trim().toLowerCase(), ...(s.pay ? { pay: s.pay } : {}), ...(s.emp ? { emp: s.emp } : {}), point: s.point, from: s.from || null, to: s.to || null, extra: s.extra.map((e) => ({ point: e.point, from: e.from || null, to: e.to || null })) })),
});

/** подпись поля, блок и поля формы настроек — общие с «Работой мастера» (MasterSettings.tsx) */
export const Lab = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-muted-foreground">{children}</span>;
export const Sec = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-2"><div><h3 className="text-[15px] font-bold">{title}</h3>{hint && <p className="text-[12.5px] text-muted-foreground">{hint}</p>}</div>{children}</section>
);
export function Pick({ value, onChange, options, label, none }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string; none?: string }) {
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger size="sm" className="w-full max-sm:h-10" aria-label={label}><SelectValue placeholder={none || "Выбрать"} /></SelectTrigger>
      <SelectContent>{none != null && <SelectItem value={NONE}>{none}</SelectItem>}{options.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}
export const Date2 = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <Input type="date" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="max-sm:h-10" />;

function Form({ d, onClose }: { d: Data; onClose: () => void }) {
  const mu = useMutations(), access = useAccess(), users = useUsers(access);
  const [x, setX] = useState<Draft>(() => toDraft(kpiCfgOf(d))), [busy, setBusy] = useState(false);
  const pts = useMemo(() => [...new Set([...d.points, ...Object.keys(x.points)])], [d.points, x.points]);
  const pays = useMemo<[string, string][]>(() => Object.values(d.items).filter((it) => it.cat === "salary").sort((a, b) => a.name.localeCompare(b.name, "ru")).map((it) => [it.id, it.name]), [d.items]);
  const sidName = (sid: string) => { const s = x.sellers.find((y) => y.sid === sid); return (s && s.pay && d.items[s.pay]?.name) || sid; };
  const sids: [string, string][] = x.sellers.map((s) => [s.sid, sidName(s.sid)]);
  const set = (f: (o: Draft) => Draft) => setX((o) => f(structuredClone(o)));
  const setShift = (p: string, f: (s: DShift) => void) => set((o) => { const s = (o.shifts[p] ||= { anchor: "", days: "2", order: [], override: [] }); f(s); return o; });
  const addSeller = () => set((o) => { const n = Math.max(0, ...o.sellers.map((s) => +s.sid.replace(/\D/g, "") || 0)) + 1; o.sellers.push({ sid: "s" + n, email: "", pay: "", emp: "", point: d.points[0] || "", from: "", to: "", extra: [] }); return o; });
  const delSeller = (sid: string) => set((o) => { o.sellers = o.sellers.filter((s) => s.sid !== sid); Object.values(o.shifts).forEach((s) => { s.order = s.order.filter((v) => v !== sid); s.override = s.override.filter((v) => v.sid !== sid); }); return o; });
  // есть поле с непонятным вводом — сохранять нельзя (последняя граница шкалы и графики выключенных режимов не видны — не считаются)
  const bad = x.scale.some((b, i, a) => (i < a.length - 1 && !!parseAmount(b.to).err) || !!parseAmount(b.a).err) || !!parseAmount(x.planBonus).err
    || pts.some((p) => x.points[p] === "shift" && !!badDays(x.shifts[p]?.days ?? ""));
  /** поле суммы: введённое остаётся как есть; пробелы между тысячами ставятся, когда ушли с поля и ввод понятен */
  const sumField = ({ id, value, put, label, ph, className }: { id: string; value: string; put: (o: Draft, v: string) => void; label: string; ph?: string; className?: string }) => {
    const p = parseAmount(value);
    return (
      <div className="min-w-0">
        <Input inputMode="numeric" value={value} maxLength={60} placeholder={ph} aria-label={label} aria-invalid={!!p.err} aria-describedby={p.err ? id : undefined} className={cn("max-sm:h-10", p.err && "border-minus", className)}
          onChange={(e) => set((o) => { put(o, e.target.value); return o; })} onBlur={() => { if (p.v != null && fmt(p.v) !== value) set((o) => { put(o, fmt(p.v!)); return o; }); }} />
        <Err id={id} t={p.err} />
      </div>
    );
  };
  const save = async () => {
    if (bad) return;
    const v = validateKpiCfg(toRaw(x));
    if (!v.ok || !v.cfg) { toast.error(v.errors.slice(0, 4).join("; ") + (v.errors.length > 4 ? ` … и ещё ${v.errors.length - 4}` : "")); return; }
    setBusy(true);
    try { await mu.putDoc("settings", "kpi", { ...v.cfg, updatedAt: Date.now() }); toastDone("Настройки KPI сохранены"); onClose(); } catch { /* текст ошибки показала запись */ } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-5 text-[13px]">
      <datalist id="kpi-emails">{users.map((u) => <option key={u.email} value={u.email}>{u.label || u.point || ""}</option>)}</datalist>
      <Sec title="Бонус за линзу" hint="Цена одной линзы меньше границы — берётся сумма строки. Последняя строка — «и выше».">
        <div className="flex flex-col gap-2">
          {x.scale.map((b, i, a) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
              {i === a.length - 1 ? <span className="px-1 py-1.5 text-muted-foreground max-sm:py-2.5">и выше</span>
                : sumField({ id: `kpi-to-${i}`, value: b.to, put: (o, v) => { o.scale[i].to = v; }, label: `Строка ${i + 1}: цена линзы до`, ph: "до, сум" })}
              {sumField({ id: `kpi-a-${i}`, value: b.a, put: (o, v) => { o.scale[i].a = v; }, label: `Строка ${i + 1}: ставка`, ph: "ставка, сум" })}
              {i < a.length - 1 && a.length > 2 ? <Button type="button" variant="ghost" size="icon-xs" className="mt-1 max-sm:mt-0" aria-label={`Убрать строку ${i + 1}`} onClick={() => set((o) => { o.scale.splice(i, 1); return o; })}><X /></Button> : <span className="size-6 max-sm:size-10" />}
            </div>))}
          <Button type="button" variant="outline" size="sm" className="self-start max-sm:h-10" disabled={x.scale.length >= 12} onClick={() => set((o) => { o.scale.splice(o.scale.length - 1, 0, { to: "", a: "" }); return o; })}><Plus />Строка</Button>
        </div>
        <label className="flex flex-col gap-1"><Lab>Надбавка за выполненный план точки, сум</Lab>
          {sumField({ id: "kpi-plan-bonus", value: x.planBonus, put: (o, v) => { o.planBonus = v; }, label: "Надбавка за план", className: "sm:max-w-60" })}</label>
      </Sec>
      <Sec title="Режим по точкам" hint="Общий — бонус дня делится поровну между продавцами точки; по сменам — бонус дня получает продавец по графику.">
        {pts.map((p) => (
          <div key={p} className="flex flex-wrap items-center justify-between gap-2"><b className="min-w-20">{p}</b>
            <Segments size="sm" aria-label={`Режим: ${p}`} value={x.points[p] || "off"} onChange={(k) => set((o) => { o.points[p] = k as KpiMode; return o; })} items={MODES} /></div>))}
      </Sec>
      {pts.filter((p) => x.points[p] === "shift").map((p) => {
        const s = x.shifts[p] || { anchor: "", days: "2", order: [], override: [] };
        return (
          <Sec key={p} title={`График смен · ${p}`} hint="Продавец дня = порядок по кругу, каждый работает «дней подряд» от даты старта. Дни до старта — «уточнить».">
            <div className="grid grid-cols-2 items-start gap-2 max-sm:grid-cols-1">
              <label className="flex flex-col gap-1"><Lab>Дата старта</Lab><Date2 value={s.anchor} onChange={(v) => setShift(p, (z) => { z.anchor = v; })} label={`Старт графика ${p}`} /></label>
              <label className="flex flex-col gap-1"><Lab>Дней подряд</Lab><Input inputMode="numeric" value={s.days} onChange={(e) => setShift(p, (z) => { z.days = e.target.value; })} aria-label={`Дней подряд ${p}`} aria-invalid={!!badDays(s.days)} className={cn("max-sm:h-10", badDays(s.days) && "border-minus")} />
                <Err id={`kpi-days-${p}`} t={badDays(s.days)} /></label>
            </div>
            <Lab>Порядок продавцов</Lab>
            {s.order.map((sid, i) => (
              <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2"><span className="num w-5 text-muted-foreground">{i + 1}</span>
                <Pick value={sid} onChange={(v) => setShift(p, (z) => { z.order[i] = v; })} options={sids} label={`Продавец ${i + 1} графика ${p}`} none="Выбрать" />
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Убрать из порядка" onClick={() => setShift(p, (z) => { z.order.splice(i, 1); })}><X /></Button></div>))}
            <Button type="button" variant="outline" size="sm" className="self-start max-sm:h-10" onClick={() => setShift(p, (z) => { z.order.push(""); })}><Plus />В порядок</Button>
            <Lab>Правка дня (замена по графику)</Lab>
            {s.override.map((o, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                <Date2 value={o.date} onChange={(v) => setShift(p, (z) => { z.override[i].date = v; })} label="Дата правки" />
                <Pick value={o.sid} onChange={(v) => setShift(p, (z) => { z.override[i].sid = v; })} options={sids} label="Продавец дня" none="Выбрать" />
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Убрать правку дня" onClick={() => setShift(p, (z) => { z.override.splice(i, 1); })}><X /></Button></div>))}
            <Button type="button" variant="outline" size="sm" className="self-start max-sm:h-10" onClick={() => setShift(p, (z) => { z.override.push({ date: "", sid: "" }); })}><Plus />Правка дня</Button>
          </Sec>);
      })}
      <Sec title="Продавцы" hint="Связка: строка зарплаты, почта входа (её продавец видит свой бонус), точка и период. Почты хранятся только в базе.">
        {x.sellers.map((s, i) => (
          <div key={s.sid} className="glass-inner flex flex-col gap-2 rounded-2xl p-3">
            <div className="flex items-center justify-between gap-2"><b>{sidName(s.sid)} <span className="font-normal text-muted-foreground">· {s.sid}</span></b>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Убрать продавца ${s.sid}`} onClick={() => delSeller(s.sid)}><X /></Button></div>
            <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
              <label className="flex flex-col gap-1"><Lab>Строка зарплаты</Lab><Pick value={s.pay} onChange={(v) => set((o) => { o.sellers[i].pay = v; return o; })} options={pays} label="Строка зарплаты" none="— нет —" /></label>
              <label className="flex flex-col gap-1"><Lab>Почта входа</Lab><Input list="kpi-emails" type="email" value={s.email} onChange={(e) => set((o) => { o.sellers[i].email = e.target.value; return o; })} placeholder="почта@…" aria-label="Почта входа" className="max-sm:h-10" /></label>
              <label className="flex flex-col gap-1"><Lab>Точка</Lab><Pick value={s.point} onChange={(v) => set((o) => { o.sellers[i].point = v; return o; })} options={pts.map((p) => [p, p])} label="Точка" /></label>
              <div className="grid grid-cols-2 gap-2"><label className="flex flex-col gap-1"><Lab>С</Lab><Date2 value={s.from} onChange={(v) => set((o) => { o.sellers[i].from = v; return o; })} label="Работает с" /></label>
                <label className="flex flex-col gap-1"><Lab>По</Lab><Date2 value={s.to} onChange={(v) => set((o) => { o.sellers[i].to = v; return o; })} label="Работает по" /></label></div>
            </div>
            {s.extra.map((e, j) => (
              <div key={j} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 max-sm:grid-cols-1">
                  <label className="flex flex-col gap-1"><Lab>Прежняя точка</Lab><Pick value={e.point} onChange={(v) => set((o) => { o.sellers[i].extra[j].point = v; return o; })} options={pts.map((p) => [p, p])} label="Прежняя точка" /></label>
                  <label className="flex flex-col gap-1"><Lab>С</Lab><Date2 value={e.from} onChange={(v) => set((o) => { o.sellers[i].extra[j].from = v; return o; })} label="Прежняя точка с" /></label>
                  <label className="flex flex-col gap-1"><Lab>По</Lab><Date2 value={e.to} onChange={(v) => set((o) => { o.sellers[i].extra[j].to = v; return o; })} label="Прежняя точка по" /></label></div>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Убрать прежнюю точку" onClick={() => set((o) => { o.sellers[i].extra.splice(j, 1); return o; })}><X /></Button></div>))}
            <Button type="button" variant="outline" size="sm" className="self-start max-sm:h-10" onClick={() => set((o) => { o.sellers[i].extra.push({ point: "", from: "", to: "" }); return o; })}><Plus />Прежняя точка</Button>
          </div>))}
        <Button type="button" variant="secondary" size="sm" className="self-start max-sm:h-10" onClick={addSeller}><Plus />Продавец</Button>
      </Sec>
      <div className="sticky -bottom-4 z-20 -mx-4 -mb-4 flex gap-2 border-t border-border bg-background px-4 py-3 max-sm:flex-col">
        <Button className="max-sm:h-10" disabled={busy || bad} onClick={save}>Сохранить</Button>
        <Button variant="outline" className="max-sm:h-10" onClick={onClose}>Отмена</Button>
        {bad && <span className="self-center text-minus max-sm:order-first" role="status">Исправьте отмеченное поле.</span>}
      </div>
    </div>
  );
}

export function KpiSettings({ d, open, onClose }: { d: Data; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-4 max-sm:w-full! max-sm:max-w-none! sm:w-[min(640px,calc(94vw/var(--ui-z)))]! sm:max-w-none!">
        <SheetTitle className="mb-1 text-lg font-bold">Настройки KPI</SheetTitle><SheetDescription className="mb-3 text-[13px]">Бонус продавцам за линзы и надбавка за выполненный план точки</SheetDescription>
        {open && <Form d={d} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}
