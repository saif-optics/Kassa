// «Работа мастера» (owner/admin): дата начала, шкала за пару, точки, получатель по точке и датам.
// Сохраняется документ settings/master после validateMasterCfg; ручные поправки чеков (skip, force) форма не меняет.
import { useMemo, useRef, useState } from "react";
import { Plus, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useMutations } from "@/lib/useData";
import { cn } from "@/lib/utils";
import type { Data, MasterCfg } from "@/lib/types";
import { strictSum } from "@/lib/amount";
import { fmt } from "./logic";
import { Date2, Lab, Pick, Sec } from "./KpiSettings";
import { MASTER_DEFAULT_SCALE, MASTER_FROM, masterCfgOf, validateMasterCfg } from "./masterLogic";
import { toastDone } from "@/components/Done";

type Draft = { scale: { to: string; a: string }[]; points: Record<string, boolean>; from: string; workers: { pay: string; point: string; from: string; to: string }[] };

const toDraft = (c: MasterCfg | null): Draft => ({
  scale: (c?.scale.length ? c.scale : MASTER_DEFAULT_SCALE).map((b) => ({ to: b.to == null ? "" : fmt(b.to), a: fmt(b.a) })),
  points: { ...(c?.points || {}) }, from: c?.from || MASTER_FROM,
  workers: (c?.workers || []).map((w) => ({ pay: w.pay, point: w.point, from: w.from || "", to: w.to || "" })),
});
const toRaw = (x: Draft) => ({
  scale: x.scale.map((b, i, a) => ({ to: i === a.length - 1 ? null : strictSum(b.to), a: strictSum(b.a) })),
  points: x.points, from: x.from,
  workers: x.workers.map((w) => ({ pay: w.pay, point: w.point, from: w.from || null, to: w.to || null })),
});
const ONLY_DIGITS = "Только цифры, например 1 000 000";
/** замечание к полю шкалы сразу при вводе: лишние знаки не выбрасываем молча («1.000.000» иначе стало бы 1) */
const badSum = (v: string) => (v.trim() && strictSum(v) == null ? ONLY_DIGITS : "");
const Err = ({ t }: { t?: string }) => (t ? <small role="alert" className="block text-[12.5px] leading-snug text-minus">{t}</small> : null);

function Form({ d, onClose }: { d: Data; onClose: () => void }) {
  const mu = useMutations(), saved = masterCfgOf(d), root = useRef<HTMLDivElement>(null);
  const [x, setX] = useState<Draft>(() => toDraft(saved)), [start] = useState(() => JSON.stringify(toRaw(toDraft(saved)))), [early, setEarly] = useState(false), [busy, setBusy] = useState(false);
  // ошибки по местам формы (at из validateMasterCfg); любое изменение их снимает — новые появятся при сохранении
  const [errs, setErrs] = useState<Record<string, string>>({});
  const pts = useMemo(() => [...new Set([...d.points, ...Object.keys(x.points)])], [d.points, x.points]);
  const pays = useMemo<[string, string][]>(() => Object.values(d.items).filter((it) => it.cat === "salary" && it.on !== false).sort((a, b) => a.name.localeCompare(b.name, "ru")).map((it) => [it.id, it.name]), [d.items]);
  const edit = (f: (o: Draft) => void) => setX((o) => { const n = structuredClone(o); f(n); return n; });
  const set = (f: (o: Draft) => void) => { setErrs({}); edit(f); };
  const isEarly = !!x.from && x.from < MASTER_FROM, changed = !!saved && JSON.stringify(toRaw(x)) !== start;
  // точку включили — сразу строка получателя, чтобы было что выбрать
  const onPoint = (p: string, on: boolean) => set((o) => { o.points[p] = on; if (on && !o.workers.some((w) => w.point === p)) o.workers.push({ pay: "", point: p, from: "", to: "" }); });
  const save = async () => {
    const raw = toRaw(x), cur = masterCfgOf(d);
    // у выключенной точки получатель не виден: пустую или удалённую строку зарплаты молча убираем, действующую храним (idx — номер в форме, для места ошибки)
    const kept = raw.workers.map((w, idx) => ({ w, idx })).filter(({ w }) => x.points[w.point] || pays.some(([id]) => id === w.pay));
    const v = validateMasterCfg({ ...raw, workers: kept.map((k) => k.w), skip: cur?.skip || [], force: cur?.force || [] }, d.items);
    const bad: Record<string, string> = {}, put = (at: string, t: string) => { if (!bad[at]) bad[at] = t; };
    x.scale.forEach((b, i, a) => { if (i < a.length - 1 && badSum(b.to)) put("to-" + i, ONLY_DIGITS); if (badSum(b.a)) put("a-" + i, ONLY_DIGITS); });
    v.errors.forEach((t, i) => { const m = /^worker-(\d+)$/.exec(v.at[i]); put(m ? "worker-" + kept[+m[1]].idx : v.at[i], t.replace(/^(Шкала, строка|Получатель) \d+: /, "")); });
    if (isEarly && !early) put("from", "Дата раньше 01.01.2027 — подтвердите галочкой");
    if (Object.keys(bad).length || !v.cfg) {
      setErrs(bad);
      // прокрутить к первой ошибке — после перерисовки: место под текст ошибки уже занято
      requestAnimationFrame(() => {
        const el = root.current?.querySelector<HTMLElement>('[data-bad="1"]'); if (!el) return;
        el.scrollIntoView({ block: "center" }); el.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
      });
      return;
    }
    setBusy(true);
    try { await mu.putDoc("settings", "master", { ...v.cfg, updatedAt: Date.now() }); toastDone("Работа мастера сохранена"); onClose(); } catch { /* текст ошибки показала запись */ } finally { setBusy(false); }
  };
  const nBad = Object.keys(errs).length, mark = (k: string) => (errs[k] ? { "data-bad": "1" } : {});
  /** поле шкалы: число с пробелами; посторонний знак — ошибка у поля, а введённое остаётся как есть */
  const sumField = ({ i, f, label, ph }: { i: number; f: "to" | "a"; label: string; ph: string }) => {
    const k = `${f}-${i}`, v = x.scale[i][f], t = badSum(v) || errs[k];
    return (
      <div {...mark(k)} className="min-w-0">
        <Input inputMode="numeric" value={v} aria-invalid={!!t} aria-label={label} placeholder={ph} className={cn("max-sm:h-10", t && "border-minus")}
          onChange={(e) => set((o) => { o.scale[i][f] = e.target.value; })} onBlur={() => { const n = strictSum(v); if (n != null && fmt(n) !== v) edit((o) => { o.scale[i][f] = fmt(n); }); }} />
        <Err t={t} />
      </div>
    );
  };
  return (
    <div ref={root} className="flex flex-col gap-5 text-[13px]">
      <p className="glass-inner rounded-2xl p-3 leading-snug">Считаются чеки, где есть очковые линзы и нет нашей оправы: линзы поставлены в оправу клиента. Плата мастеру уже внутри цены линз.</p>
      <Sec title="С какой даты считать" hint="Продажи раньше этой даты не начисляются.">
        <div {...mark("from")} className="flex flex-col gap-1">
          <div className="sm:max-w-60"><Date2 value={x.from} onChange={(v) => { setEarly(false); set((o) => { o.from = v; }); }} label="Дата начала" /></div>
          {isEarly && <label className="flex min-h-10 items-center gap-2 text-warn"><Checkbox checked={early} onCheckedChange={(v) => { setErrs({}); setEarly(v === true); }} />Считать и продажи раньше 01.01.2027</label>}
          <Err t={errs.from} />
        </div>
      </Sec>
      <p className={cn("rounded-2xl px-3 py-2 leading-snug", changed ? "bg-warn-soft text-warn" : "bg-muted/50 text-muted-foreground")} role="status">Новая дата или шкала пересчитает все месяцы, которые не зафиксированы. Чтобы прошлый месяц не поменялся, сначала зафиксируйте его в блоке «Зарплаты».</p>
      <Sec title="Шкала за пару" hint="Берём цену пары без доплаты мастеру. Пример: пара 1 030 000 = линзы 980 000 + мастеру 50 000 → ставка 50 000.">
        <div {...mark("scale")} className="flex flex-col gap-2">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2"><Lab>Цена пары линз до</Lab><Lab>Мастеру за работу</Lab><span className="size-6 max-sm:size-10 max-sm:h-0" /></div>
          {x.scale.map((_, i, a) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
              {i === a.length - 1 ? <span className="px-1 py-1.5 text-muted-foreground max-sm:py-2.5">и выше</span> : sumField({ i, f: "to", label: `Строка ${i + 1}: цена пары линз до`, ph: "до, сум" })}
              {sumField({ i, f: "a", label: `Строка ${i + 1}: мастеру за работу`, ph: "сум" })}
              {i < a.length - 1 ? <Button type="button" variant="ghost" size="icon-xs" className="mt-1 max-sm:mt-0 max-sm:size-10" aria-label={`Убрать строку ${i + 1}`} onClick={() => set((o) => { o.scale.splice(i, 1); })}><X /></Button> : <span className="size-6 max-sm:size-10" />}
            </div>))}
          <Err t={errs.scale} />
          <Button type="button" variant="outline" size="sm" className="self-start max-sm:h-10" disabled={x.scale.length >= 12} onClick={() => set((o) => { o.scale.splice(o.scale.length - 1, 0, { to: "", a: "" }); })}><Plus />Строка</Button>
        </div>
      </Sec>
      <Sec title="Точки и мастера" hint="Включите точку и выберите строку зарплаты мастера. Сменился мастер — добавьте второго и укажите даты.">
        {pts.map((p) => (
          <div key={p} {...mark("point-" + p)} className="glass-inner flex flex-col gap-2 rounded-2xl p-3">
            <label className="flex min-h-6 items-center justify-between gap-2"><b>{p}</b><Switch tap checked={!!x.points[p]} onCheckedChange={(on) => onPoint(p, on)} aria-label={`Считать работу мастера: ${p}`} /></label>
            <Err t={errs["point-" + p]} />
            {x.points[p] && <>
              {x.workers.map((w, i) => w.point === p && (
                <div key={i} {...mark("worker-" + i)} className="flex flex-col gap-2 border-t border-border pt-2">
                  <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 max-sm:grid-cols-1">
                    <label className="flex min-w-0 flex-col gap-1"><Lab>Строка зарплаты</Lab><Pick value={w.pay} onChange={(v) => set((o) => { o.workers[i].pay = v; })} options={pays} label={`Мастер точки ${p}`} none="Выбрать" /></label>
                    <label className="flex flex-col gap-1"><Lab>С (можно пусто)</Lab><Date2 value={w.from} onChange={(v) => set((o) => { o.workers[i].from = v; })} label="Работает с" /></label>
                    <label className="flex flex-col gap-1"><Lab>По (можно пусто)</Lab><Date2 value={w.to} onChange={(v) => set((o) => { o.workers[i].to = v; })} label="Работает по" /></label></div>
                  <Err t={errs["worker-" + i]} />
                  <Button type="button" variant="ghost" size="sm" className="self-start text-muted-foreground max-sm:h-10" onClick={() => set((o) => { o.workers.splice(i, 1); })}><UserMinus />Убрать мастера</Button>
                </div>))}
              <Button type="button" variant="outline" size="sm" className="self-start max-sm:h-10" onClick={() => set((o) => { o.workers.push({ pay: "", point: p, from: "", to: "" }); })}><Plus />Мастер</Button>
            </>}
          </div>))}
      </Sec>
      <div className="sticky -bottom-4 z-20 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-border bg-background px-4 py-3 max-sm:flex-col max-sm:items-stretch">
        <Button className="max-sm:h-10" disabled={busy} onClick={save}>Сохранить</Button>
        <Button variant="outline" className="max-sm:h-10" onClick={onClose}>Отмена</Button>
        {nBad > 0 && <span className="text-minus max-sm:order-first" role="status">Не сохранено: исправьте отмеченное поле{nBad > 1 ? ` (всего ${nBad})` : ""}.</span>}
      </div>
    </div>
  );
}

/** боковой лист «Работа мастера»; при открытии фокус — на самом листе, а не на первом поле: на телефоне не выскакивает клавиатура */
export function MasterSettings({ d, open, onClose }: { d: Data; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus(); }}
        className="w-full gap-0 overflow-y-auto p-4 outline-none max-sm:w-full! max-sm:max-w-none! sm:w-[min(640px,calc(94vw/var(--ui-z)))]! sm:max-w-none!">
        <SheetTitle className="mb-1 text-lg font-bold">Работа мастера</SheetTitle><SheetDescription className="mb-3 text-[13px]">Плата мастеру за линзы в оправу клиента</SheetDescription>
        {open && <Form d={d} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}
