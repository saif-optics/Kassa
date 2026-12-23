// Блок «План-факт месяца» (показатель 70 вкладки «Финансы») и форма «Изменить план». Расчёт — planFact.ts, здесь только показ и запись settings/planfact.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Pencil, Save, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { canFin, useAccess } from "@/lib/access";
import { go } from "@/lib/go";
import { readDoc } from "@/lib/source";
import { useMutations } from "@/lib/useData";
import { useIsPhone, useMedia } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { joinRu } from "@/lib/closed";
import type { Ctx } from "./cost";
import { HIST_TOL } from "./fin";
import { mln } from "./pace";
import { Dim } from "./parts";
import { PF_EDIT, PF_LABEL, PF_NO_CREDIT, pfMerge, pfOwnOf, pfParse, planFact, type PfAvg, type PfItem, type PfKey, type PfRow, type PlanFact } from "./planFact";
import { dShort, fmt, MONTHS_FULL, pl } from "./util";
import { toastDone } from "@/components/Done";

const mName = (M: string) => MONTHS_FULL[+M.slice(5, 7) - 1].toLowerCase();
const signed = (n: number, f: (x: number) => string) => (n > 0 ? "+" : n < 0 ? "−" : "") + f(Math.abs(n));
/** доля отклонения: «+12 %» */
const pctT = (p: number) => `${signed(Math.round(p * 100), String)}\u00a0%`;
const dec1 = (n: number) => n.toFixed(1).replace(".", ",").replace(/,0$/, "");
/** «в 3,3 раза», «в 13 раз»: вместо процента от мелкой базы */
const timesT = (n: number) => { const s = n < 10 ? dec1(n) : String(Math.round(n)); return `в\u00a0${s}\u00a0${s.includes(",") ? "раза" : pl(+s, "раз", "раза", "раз")}`; };
/** «32 % выручки при плане 26 %»; мелкие и почти равные доли — с десятыми */
const shareT = (x: { plan: number; fact: number }) => { const a = x.fact * 100, b = x.plan * 100, f = Math.min(a, b) < 10 || Math.round(a) === Math.round(b) ? dec1 : (n: number) => String(Math.round(n)); return `${f(a)}\u00a0% выручки при плане ${f(b)}\u00a0%`; };
/** короткая сумма для карточек; от миллиарда — с разделителем тысяч: «1 069 млн» */
const short = (n: number) => (Math.abs(n) >= 1e9 ? fmt(n / 1e6) + "\u00a0млн" : mln(n));
const SUMS = new Set<string>(["opex", "before", "profit"]);
const TONE = { plus: "text-plus", minus: "text-minus" } as const;
const Small = ({ children }: { children: ReactNode }) => <small className="block text-[12px] leading-snug font-normal text-muted-foreground">{children}</small>;
/** предупреждение под таблицей: суммы не сходятся */
const Rest = ({ children }: { children: ReactNode }) => <p className="text-[12.5px] leading-snug text-amber-700 dark:text-warn">{children}</p>;
/** ссылка внутри текста на раздел «План» */
const PlanLink = ({ children }: { children: ReactNode }) => <button type="button" onClick={() => go("plan")} className="rounded max-sm:-mx-1 max-sm:-my-2.5 max-sm:px-1 max-sm:py-2.5 font-semibold text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/50">{children}</button>;

/** список записей строки: десять крупнейших и «ещё N на сумму» */
function Items({ title, l, empty }: { title: string; l: PfItem[]; empty: string }) {
  const top = l.slice(0, 10), more = l.slice(10);
  return (
    <div className="min-w-0">
      <b className="text-[12.5px]">{title}</b>
      {!l.length && <p className="text-[12.5px] text-muted-foreground">{empty}</p>}
      {top.map((x, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1 last:border-0">
          <span className="min-w-0 break-words whitespace-normal">{x.n}{(x.d || x.s) && <small className="block text-[11.5px] text-muted-foreground">{[x.d && dShort(x.d), x.s].filter(Boolean).join(" · ")}</small>}</span>
          <span className="num shrink-0 whitespace-nowrap">{signed(x.a, fmt).replace("+", "")}</span>
        </div>
      ))}
      {more.length > 0 && <p className="pt-1 text-[12px] text-muted-foreground">ещё {more.length} на {fmt(more.reduce((a, x) => a + x.a, 0))}</p>}
    </div>
  );
}
/** состав среднего по отчётам: какие статьи каких месяцев вошли — ошибка раскладки видна здесь */
function Avg({ l }: { l: PfAvg[] }) {
  return (
    <ul className="mt-1 flex flex-col gap-0.5">
      {l.map((x) => (
        <li key={x.M}>{mName(x.M)}: <b className="num font-semibold whitespace-nowrap">{fmt(x.a)}</b>
          {x.l.length > 0 && <span className="text-muted-foreground"> — {x.l.slice(0, 8).map((i, k) => <span key={k}>{k > 0 && "; "}{i.n} <span className="num whitespace-nowrap">{fmt(i.a)}</span>{i.s && i.s !== "по отчёту" && ` (${i.s})`}</span>)}{x.l.length > 8 && `; ещё ${x.l.length - 8}`}</span>}
        </li>
      ))}
    </ul>
  );
}
/** раскрытие строки: из чего план, из чего факт и что оплачено деньгами */
function Detail({ r, f, paid }: { r: PfRow; f: PlanFact; paid: boolean }) {
  const parts = new Map<string, number>();
  for (const x of r.items) if (x.part) parts.set(x.part, (parts.get(x.part) || 0) + x.a);
  const sum = SUMS.has(r.key) || r.key === "gap";
  return (
    <div className="flex min-w-0 flex-col gap-2.5 py-1 whitespace-normal">
      <div className="text-[12.5px] leading-snug">
        {r.key === "rev" && <p>План выручки — из раздела «План»: <PlanLink>изменить в Плане</PlanLink>. {f.mode === "hist" ? "Факт — из отчёта." : "Факт — продажи месяца с погашениями долгов, как в P&L."}</p>}
        {r.key === "opex" && <p>Строки от зарплат до прочего, без товара, налога с оборота, кредита и менеджера.</p>}
        {r.key === "before" && <p>Выручка − себестоимость − расходы − налог с оборота − кредит{f.mode === "hist" ? " по отчёту" : ""}. Сравниваем её, а не «Собственнику»: выплата менеджеру сама зависит от прибыли.</p>}
        {r.key === "profit" && <p>Прибыль минус выплата менеджеру — {f.mode === "hist" ? "«Собственнику» из отчёта" : "«Чистая прибыль» из P&L «По месяцу»"}.</p>}
        {SUMS.has(r.key) && r.forecast != null && <p>Показан прогноз на конец месяца, как в P&L «По прогнозу»: на сегодня оклады, аренда и кредит уже начислены целиком, а выручка — только за прошедшие дни.</p>}
        {r.shares && <p>Сравниваем долю от выручки: {shareT(r.shares)}. {r.diff ? <>При фактической выручке плановая доля — это <span className="num whitespace-nowrap">{fmt(r.fact! - r.diff)}</span>.</> : null}</p>}
        {r.note && <p>{["noarts", "gap", "mgr"].includes(r.key) || r.note === PF_NO_CREDIT ? r.note[0].toUpperCase() + r.note.slice(1) : `План: ${r.note}`}.</p>}
        {r.own && r.auto != null && <p>По расчёту было бы <span className="num whitespace-nowrap">{fmt(r.auto)}</span>.</p>}
        {r.pick && <p>{r.own ? "Расчёт" : "План"} — большее из двух: «Платежи» месяца <span className="num whitespace-nowrap">{fmt(r.pick.pay)}</span>, среднее по отчётам <span className="num whitespace-nowrap">{fmt(r.pick.avg)}</span>. Взято {r.pick.took === "pay" ? "из «Платежей»" : "среднее"}.</p>}
        {!r.own && r.parts.length > 0 && <p>План: {r.parts.map((x, i) => <span key={x.n}>{i > 0 && " + "}{x.n} <span className="num whitespace-nowrap">{fmt(x.a)}</span></span>)}.</p>}
        {r.avg && <div className={r.ref != null || r.own ? "text-muted-foreground" : undefined}>{r.ref != null ? <>Справочно: в отчётах в среднем <span className="num whitespace-nowrap">{fmt(r.ref)}</span></> : r.own || r.pick ? "Среднее по отчётам" : "План — среднее по отчётам"}:<Avg l={r.avg} /></div>}
        {parts.size > 1 && <p>Факт: {[...parts].map(([k, a], i) => <span key={k}>{i > 0 && " · "}{k} <span className="num whitespace-nowrap">{fmt(a)}</span></span>)}.</p>}
        {paid && r.paid != null && <p>Оплачено деньгами: <b className="num whitespace-nowrap">{fmt(r.paid)}</b>.</p>}
        {r.key === "turnover" && <p className="text-muted-foreground">Деньгами уплачен налог за прошлый месяц.</p>}
      </div>
      {!sum && r.key !== "rev" && (
        <div className="grid min-w-0 gap-x-8 gap-y-3 @min-[900px]/main:grid-cols-2">
          {r.key !== "cogs" && r.key !== "turnover" && r.key !== "mgr" && r.key !== "noarts" && (r.key !== "credit" || r.items.length > 0) && <Items title={f.mode === "hist" ? "Факт — статьи отчёта" : "Из чего факт"} l={r.items} empty={r.fact == null ? "Факта нет." : "Записей нет."} />}
          {r.key !== "noarts" && <Items title="Оплачено деньгами" l={r.paidItems} empty="В этом месяце оплат нет." />}
        </div>
      )}
    </div>
  );
}

/** блок №70: пояснение, таблица (на телефоне и планшете — карточки), откуда план; «Изменить план» — по праву fin */
export function BlockPlanFact({ c, M }: { c: Ctx; M: string }) {
  const f = useMemo(() => planFact(c, M), [c, M]), cards = useMedia("(max-width: 1023px)"), phone = useIsPhone(), noPaid = useMedia("(max-width: 1439px)"), edit = canFin(useAccess());
  const [open, setOpen] = useState(false), [zero, setZero] = useState(false);
  if (!f) return null;
  // телефон: статьи без сумм и в плане, и в факте свёрнуты в одну кнопку
  const empty = phone ? f.table.filter((r) => r.key !== "rev" && !SUMS.has(r.key) && !r.plan && !r.fact) : [], rows = zero ? f.table : f.table.filter((r) => !empty.includes(r));
  const F = cards ? short : fmt, val = (n: number | null) => (n == null ? <Dim /> : <span className="whitespace-nowrap">{n < 0 ? "−" : ""}{F(Math.abs(n))}</span>);
  const isFc = (r: PfRow) => f.live && SUMS.has(r.key) && r.forecast != null; // итог идущего месяца показан прогнозом
  const dev = (r: PfRow) => r.diff == null ? (r.why ? <span className="text-muted-foreground">{r.why}</span> : <Dim />)
    : <span className={cn("whitespace-nowrap", r.tone && TONE[r.tone])}>{r.diff ? signed(r.diff, F) : "0"}{r.diff !== 0 && (r.pct != null ? <span className="font-normal"> ({pctT(r.pct)})</span> : r.times != null ? <span className="font-normal"> ({timesT(r.times)})</span> : null)}</span>;
  const why = (r: PfRow) => (r.diff != null && !isFc(r) ? r.why : undefined);
  const cols: RowColumn<PfRow>[] = cards ? [
    { key: "n", title: "Статья", main: true, cell: (r) => r.label },
    { key: "f", title: "Факт", align: "right", cell: (r) => val(isFc(r) ? r.forecast : r.fact) },
    { key: "fc", title: "Прогноз", sub: true, cell: (r) => (r.forecast == null ? null : isFc(r) ? <>прогноз на конец месяца · на сегодня {val(r.fact)}</> : <>прогноз {val(r.forecast)}</>) },
    { key: "p", title: "План", sub: true, cell: (r) => (r.plan == null && (r.key === "gap" || r.key === "noarts" || r.key === "mgr" || r.key === "profit") ? null : <>план{r.own ? " (свой)" : ""} {val(r.plan)}</>) },
    { key: "t", title: "План на сегодня", sub: true, cell: (r) => (r.planToday == null ? null : <>на сегодня {val(r.planToday)}</>) },
    { key: "d", title: "Отклонение", sub: true, cell: (r) => (r.diff == null ? r.why ?? null : <>откл. {dev(r)}</>) },
    { key: "s", title: "Доля", sub: true, cell: (r) => (r.shares ? shareT(r.shares) : null) },
    { key: "w", title: "Почему без цвета", sub: true, cell: (r) => why(r) ?? null },
  ] : [
    { key: "n", title: "Статья", main: true, cell: (r) => <span className={cn("block min-w-[220px] whitespace-normal", !SUMS.has(r.key) && "font-medium")}>{r.label}</span> },
    { key: "p", title: "План", align: "right", cell: (r) => <>{val(r.plan)}{r.own && <Small>своя сумма</Small>}{r.planToday != null && <Small>на сегодня {fmt(r.planToday)}</Small>}</> },
    { key: "f", title: f.live ? <Tooltip><TooltipTrigger asChild><span tabIndex={0} className="cursor-help rounded underline decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-primary/50">Факт на сегодня</span></TooltipTrigger><TooltipContent>Оклады, аренда, сервисы, налоги и кредит считаются сразу за весь месяц, остальное — по сегодняшний день</TooltipContent></Tooltip> : "Факт", align: "right",
      cell: (r) => isFc(r) ? <>{val(r.forecast)}<Small>прогноз на конец месяца</Small><Small>на сегодня: {r.fact == null ? "—" : fmt(r.fact)}</Small></> : <>{val(r.fact)}{r.forecast != null && <Small>прогноз {fmt(r.forecast)}</Small>}</> },
    { key: "d", title: "Отклонение", align: "right", cell: (r) => <>{dev(r)}{r.shares && <Small>{shareT(r.shares)}</Small>}{why(r) && <Small>{why(r)}</Small>}</> },
    // уже 1440 колонке «Статья» не хватает места — оплата деньгами уходит в раскрытие строки
    { key: "c", title: "Оплачено деньгами", align: "right", hideMobile: true, cell: (r) => val(r.paid) },
  ];
  const arts = f.rows.some((r) => r.avg);
  const src = [f.base.length ? `среднее по отчётам за ${joinRu(f.base.map(mName))}${arts ? "" : " (статей расходов в них нет — по статьям плана нет)"}` : "отчётов за прошлые месяцы нет — плана расходов нет, показан только факт", f.payPlan ? "оклады, аренда и кредит — из «Платежей», сервисы и налоги — большее из «Платежей» и среднего" : "", f.ownN ? `своя сумма — ${f.ownN} ${pl(f.ownN, "строка", "строки", "строк")}` : ""].filter(Boolean).join("; ");
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="pz-s min-w-0 flex-1 basis-60">
          {f.mode === "none" ? `За ${mName(M)} нет продаж: факт не посчитать, показан план и то, что уже оплачено.`
            : f.live ? `Прошло ${f.elapsed} из ${f.work} рабочих дней. Красное — хуже плана больше чем на 10 %, зелёное — лучше. Оклады, аренда, сервисы, налоги и кредит считаются сразу за весь месяц: их красим, только когда они больше плана месяца на 10 % с лишним.`
              : "Красное — хуже плана больше чем на 10 %, зелёное — лучше."}
        </p>
        {edit && <Button variant="secondary" onClick={() => setOpen(true)} className="max-sm:w-full"><Pencil />Изменить план</Button>}
      </div>
      <RowCards<PfRow> columns={cols} rows={rows} rowKey={(r) => r.key} dense expand={(r) => <Detail r={r} f={f} paid={noPaid} />} rowClass={(r) => (SUMS.has(r.key) ? (cards ? "ring-1 ring-primary/50" : "bg-muted/50 font-bold") : undefined)} />
      {empty.length > 0 && <Button type="button" variant="ghost" aria-expanded={zero} onClick={() => setZero(!zero)} className="w-full"><ChevronDown className={cn("transition-transform", zero && "rotate-180")} />{zero ? "Скрыть статьи без сумм" : `ещё ${empty.length} ${pl(empty.length, "статья", "статьи", "статей")} без сумм`}</Button>}
      {Math.abs(f.rest) > HIST_TOL && <Rest>{f.mode === "hist" ? <>В отчёте не сходится на <span className="num whitespace-nowrap">{signed(f.rest, fmt)}</span> (расхождение в самом отчёте): столько «Расходов» не расписано по статьям.</> : <>Записи не дают расходы P&L: разница <span className="num whitespace-nowrap">{signed(f.rest, fmt)}</span>. В «Расходы всего» она входит.</>}</Rest>}
      {f.paidRest != null && Math.abs(f.paidRest) > HIST_TOL && <Rest>«Оплачено деньгами» не равно «Расходам» в P&L «По деньгам»: разница <span className="num whitespace-nowrap">{signed(f.paidRest, fmt)}</span>.</Rest>}
      <div className="flex flex-col gap-1">
        <p className="pz-s">План: {src}.{f.planRev == null && <> Плана выручки на месяц нет: налог, бонусы и прибыль по плану не посчитать — <PlanLink>задать в Плане</PlanLink>.</>}</p>
        {f.closed.length > 0 && <p className="pz-s">В среднем есть расходы закрытой точки ({joinRu(f.closed)}) — при необходимости задайте свою сумму.</p>}
      </div>
      {edit && <PlanForm c={c} f={f} open={open} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** форма «Изменить план»: своя сумма строки на этот месяц; пустое поле — считать самой. Пишет settings/planfact: перед записью документ читается
 *  из базы заново, и на него накладываются только строки, изменённые с открытия формы, — чужие правки не затираются. Непонятный ввод не стирается
 *  молча: поле с красной рамкой и подсказкой, «Сохранить» неактивна */
function PlanForm({ c, f, open, onClose }: { c: Ctx; f: PlanFact; open: boolean; onClose: () => void }) {
  const mu = useMutations(), phone = useIsPhone(), [v, setV] = useState<Partial<Record<PfKey, string>>>({}), [was, setWas] = useState<Partial<Record<PfKey, number>>>({}), [busy, setBusy] = useState(false);
  // замок от двойного нажатия: после удачной записи держится, пока форму не откроют снова (она ещё видна, пока закрывается)
  const saving = useRef(false);
  useEffect(() => {
    if (!open) return;
    saving.current = false; setBusy(false);
    const own = pfOwnOf((c.d.rows.settings || {}).planfact, f.M);
    setWas(own); setV(Object.fromEntries(PF_EDIT.map((k) => [k, own[k] == null ? "" : fmt(own[k]!)])));
  }, [open, f.M]); // eslint-disable-line react-hooks/exhaustive-deps
  const cell = (k: PfKey, s: string) => setV((x) => ({ ...x, [k]: s }));
  const tidy = (k: PfKey) => { const p = pfParse(v[k] ?? ""); if (!p.err) cell(k, p.v == null ? "" : fmt(p.v)); }; // пробелы между тысячами — когда ушли с поля
  const bad = PF_EDIT.some((k) => pfParse(v[k] ?? "").err);
  const save = async () => {
    if (bad || saving.current) return;
    const ch: Partial<Record<PfKey, number | null>> = {};
    for (const k of PF_EDIT) { const n = pfParse(v[k] ?? "").v; if (n !== (was[k] ?? null)) ch[k] = n; }
    if (!Object.keys(ch).length) { onClose(); return; }
    saving.current = true; setBusy(true);
    let done = false;
    try {
      const fresh = await readDoc("settings", "planfact").catch(() => { toast.error("Нет связи: план не сохранён, попробуйте ещё раз"); throw new Error("read"); });
      const r = pfMerge(fresh, f.M, ch);
      if (r.errors.length) { r.errors.forEach((e) => toast.error(e)); return; }
      await mu.putDoc("settings", "planfact", r.doc);
      done = true; toastDone("План месяца сохранён"); onClose();
    } catch { /* сообщение уже показано */ } finally { if (!done) { saving.current = false; setBusy(false); } }
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-hidden p-0", phone ? "max-h-[calc(92dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-lg")}>
        <SheetHeader className="shrink-0 border-b border-border p-4"><SheetTitle>План на {mName(f.M)} {f.M.slice(0, 4)}</SheetTitle>
          <SheetDescription>Впишите сумму, чтобы заменить расчёт. Пустое поле — считать автоматически.</SheetDescription></SheetHeader>
        <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            <p className="text-[12.5px] leading-snug text-muted-foreground">План выручки: {f.planRev == null ? "не задан" : <span className="num whitespace-nowrap">{fmt(f.planRev)}</span>} — <PlanLink>изменить в Плане</PlanLink>.</p>
            <div className="divide-y divide-border rounded-2xl border border-border bg-muted/30 px-3 py-1">
              {PF_EDIT.map((k) => {
                const auto = f.rows.find((r) => r.key === k)?.auto ?? null, x = v[k] ?? "", err = pfParse(x).err;
                return (
                  <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-1.5">
                    <label htmlFor={"pf-" + k} className="min-w-0"><span className="block text-[13px] leading-tight">{PF_LABEL[k]}</span><span className="block text-[11.5px] text-muted-foreground">расчёт: <span className="num whitespace-nowrap">{auto == null ? "нет" : fmt(auto)}</span></span></label>
                    <div className="flex items-center gap-1">
                      <Input id={"pf-" + k} value={x} inputMode="numeric" autoComplete="off" maxLength={60} placeholder="своя сумма" aria-invalid={!!err} aria-describedby={err ? `pf-${k}-err` : undefined} className={cn("num h-9 w-36 text-right", err && "border-minus")} onChange={(e) => cell(k, e.target.value)} onBlur={() => tidy(k)} />
                      <button type="button" aria-label={`${PF_LABEL[k]}: убрать свою сумму`} disabled={!x} onClick={() => cell(k, "")} className="grid size-9 place-items-center rounded-full text-muted-foreground outline-none enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-30"><X className="size-4" /></button>
                    </div>
                    {err && <p id={`pf-${k}-err`} role="alert" className="col-span-2 pt-1 text-[12px] leading-snug text-minus">{err}</p>}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex shrink-0 gap-2 border-t border-border p-4 max-sm:pb-0"><Button type="submit" disabled={busy || bad} className="max-sm:flex-1"><Save />Сохранить</Button><Button type="button" variant="secondary" onClick={onClose} className="max-sm:flex-1">Отмена</Button></div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
