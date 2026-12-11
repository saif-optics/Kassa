// Форма «Новая продажа» / «Изменить продажу»: одна строка — одна позиция; смешанная оплата, долг.
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/Card";
import { Segments } from "@/components/Segments";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { Field, Sel, digits, fmtIn } from "./parts";
import { PAYS, dLong, dShort, fmt, normPay, normS, payOf, pointColor, todayTash, type SaleX, type Settings } from "./logic";
import { formPoints, isClosed } from "@/lib/closed";

export type SaleRec = Record<string, unknown>;
type St = { date: string; point: string; check: string; cat: string; product: string; sku: string; qty: string; price: string; sum: string; pay: string; mx: string[]; debt: string; note: string };
const empty = (s: Settings, date = todayTash(), point = formPoints(s.points, s.closed, date)[0] || ""): St => ({ date, point, check: "", cat: s.cats[0], product: "", sku: "", qty: "1", price: "", sum: "", pay: PAYS[0], mx: ["", "", "", ""], debt: "", note: "" });
const MIXED = "Смешанная";
/** код с бирки: одна строка без переносов, не длиннее 40 знаков (так же проверяет сервер для кассира) */
const cleanSku = (v: string) => v.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").slice(0, 40);
const isBillz = (s: SaleX | null) => !!s && (!!s.billz || s.src === "billz");

export function SaleForm({ sales, settings, editing, onSave, onCancel, dates, extra, onTall, i = 0 }: { i?: number; extra?: React.ReactNode; onTall?: (tall: boolean) => void; dates?: { min: string; max: string }; sales: SaleX[]; settings: Settings; editing: SaleX | null; onSave: (id: string | null, rec: SaleRec) => Promise<void>; onCancel: () => void }) {
  const phone = useIsPhone();
  const [f, setF] = useState<St>(() => empty(settings)), [touched, setTouched] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [busy, setBusy] = useState(false);
  const productRef = useRef<HTMLInputElement>(null), priceRef = useRef<HTMLInputElement>(null), qtyRef = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null);
  const set = <K extends keyof St>(k: K, v: St[K]) => setF((x) => ({ ...x, [k]: v }));
  const note = (t: string, bad?: boolean) => { setMsg({ t, bad }); window.clearTimeout((note as unknown as { t?: number }).t); (note as unknown as { t?: number }).t = window.setTimeout(() => setMsg(null), 5000); };
  const names = useMemo(() => [...new Set(sales.map((s) => s.product).filter(Boolean) as string[])].sort().slice(0, 400), [sales]);

  useEffect(() => {
    if (!editing) return;
    const s = editing, mixed = !!(s.pays && Object.keys(s.pays).length > 1), o = payOf(s);
    setF({ date: s.date, point: s.point, check: s.check || "", cat: s.cat || settings.cats[0], product: s.product || "", sku: s.sku || "", qty: String(s.qty ?? 1), price: fmt(s.price || 0), sum: fmt(s.sum), pay: mixed ? MIXED : normPay(s.pay), mx: PAYS.map((p) => (mixed && o[p] ? fmt(o[p]) : "")), debt: s.debt ? fmt(s.debt) : "", note: s.note || "" });
    setTouched(true); root.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [editing, settings.cats]);
  // точки на дату продажи: закрытая точка (settings.closed) — только по её последний рабочий день; точка правимой записи остаётся всегда
  const pts = useMemo(() => formPoints(settings.points, settings.closed, f.date, editing?.point), [settings.points, settings.closed, f.date, editing?.point]);
  // точка могла исчезнуть из настроек или закрыться к выбранной дате
  // закрытая к новой дате точка не подменяется молча: выбор сбрасывается и просим выбрать другую; пропавшая из настроек — первая из списка
  const [gonePt, setGonePt] = useState("");
  useEffect(() => {
    if (!f.point || pts.includes(f.point)) return;
    if (isClosed(settings.closed, f.point, f.date)) { setGonePt(f.point); setF((x) => ({ ...x, point: "" })); }
    else if (pts.length) setF((x) => ({ ...x, point: pts[0] }));
  }, [pts, f.point, f.date, settings.closed]);
  useEffect(() => { if (f.point) setGonePt(""); }, [f.point]);
  const shut = settings.points.filter((p) => isClosed(settings.closed, p, f.date || todayTash()));

  const autoSum = (qty: string, price: string, t = touched) => { if (t) return ""; const q = digits(qty), p = digits(price); return q && p ? fmt(q * p) : ""; };
  const setQty = (v: string) => { const n = digits(v); const qty = isNaN(n) ? "" : String(n); setF((x) => ({ ...x, qty, sum: touched ? x.sum : autoSum(qty, x.price) })); };
  const setPrice = (v: string) => { const price = fmtIn(v, fmt); setF((x) => ({ ...x, price, sum: touched ? x.sum : autoSum(x.qty, price) })); };
  const setSum = (v: string) => { const sum = fmtIn(v, fmt); setTouched(sum !== ""); setF((x) => ({ ...x, sum })); };
  const pickProduct = () => {
    const n = normS(f.product); if (!n) return;
    const last = [...sales].filter((s) => normS(s.product) === n).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    if (!last) return;
    setF((x) => { const price = x.price || fmt(last.price || 0); return { ...x, price, cat: last.cat && settings.cats.includes(last.cat) ? last.cat : x.cat, sum: touched ? x.sum : autoSum(x.qty, price) }; });
  };
  const reset = (keep?: boolean) => { setF((x) => ({ ...empty(settings, keep ? x.date : todayTash(), x.point), check: keep ? x.check : "", cat: x.cat, pay: x.pay })); setTouched(false); };
  const cancel = () => { reset(); onCancel(); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const product = f.product.trim(), qty = digits(f.qty) || 0, price = digits(f.price) || 0;
    let sum = digits(f.sum); if (isNaN(sum)) sum = qty * price;
    if (!f.date) return note("Укажите дату.", true);
    // закрытая точка: новые продажи — только по последний рабочий день (старую запись можно поправить, не меняя точку и дату)
    if (!f.point || (isClosed(settings.closed, f.point, f.date) && !(editing && editing.point === f.point && editing.date === f.date)))
      return note(f.point ? `${f.point} закрыта ${dLong(settings.closed[f.point])}: продажи после этой даты не вносятся.` : pts.length ? "Выберите точку." : "Нет открытой точки на эту дату.", true);
    if (!product) { note("Впишите товар.", true); productRef.current?.focus(); return; }
    if (!qty) { note("Количество должно быть больше нуля.", true); qtyRef.current?.focus(); return; }
    if (!sum) { note("Укажите цену или сумму.", true); priceRef.current?.focus(); return; }
    const rec: SaleRec = { date: f.date, point: f.point, cat: f.cat, product, qty, price: price || Math.round(sum / qty), sum, check: f.check.trim() };
    if (f.pay === MIXED) {
      const pays: Record<string, number> = {}; PAYS.forEach((p, i) => { const v = digits(f.mx[i]); if (v) pays[p] = v; });
      const tot = Object.values(pays).reduce((a, v) => a + v, 0);
      if (!tot) return note("Впишите, сколько оплачено каждым способом.", true);
      if (tot !== sum) return note(`Сумма частей (${fmt(tot)}) не равна оплаченному (${fmt(sum)}).`, true);
      rec.pays = pays; rec.pay = MIXED;
    } else { rec.pay = f.pay; rec.pays = null; }
    // код с бирки: пустое поле при правке явно убирает код из записи; у продаж Billz код не трогаем (только чтение)
    if (!isBillz(editing)) rec.sku = cleanSku(f.sku).trim() || undefined;
    const nt = f.note.trim(); if (nt || editing?.note) rec.note = nt;
    const debt = digits(f.debt); rec.debt = !isNaN(debt) && debt > 0 ? debt : undefined;
    setBusy(true);
    try {
      if (editing) { await onSave(editing.id, rec); note("Продажа обновлена"); reset(true); }
      else { await onSave(null, { ...rec, createdAt: Date.now() }); note(`Добавлено: ${product}, ${fmt(sum)} сум`); reset(true); }
      productRef.current?.focus();
    } catch { note("Не удалось сохранить. Попробуйте ещё раз.", true); } finally { setBusy(false); }
  };
  const mixed = f.pay === MIXED;
  const mxTot = f.mx.reduce((a, v) => a + (digits(v) || 0), 0);
  // смешанная оплата добавляет строку: блок мозаики на странице становится на ряд выше
  useEffect(() => { onTall?.(mixed); return () => onTall?.(false); }, [mixed]); // eslint-disable-line react-hooks/exhaustive-deps

  const IN = "h-9 text-[15px]";
  return (
    <div ref={root} className="h-full"><Card title={editing ? "Изменить продажу" : "Новая продажа"} i={i}
      action={<span role="status" className={cn("text-[13px] font-normal", msg ? (msg.bad ? "text-minus" : "text-plus") : "text-muted-foreground")}>{msg ? msg.t : "чек можно дополнить позже"}</span>}>
      <form onSubmit={submit} autoComplete="off" className="flex min-h-0 flex-1 flex-col gap-2.5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 @min-[640px]/main:grid-cols-12">
          <Field label="Дата" className="col-span-2 @min-[640px]/main:col-span-4"><Input type="date" value={f.date} min={dates?.min} max={dates?.max} onChange={(e) => set("date", e.target.value)} aria-label="Дата" className={cn("num", IN)} /></Field>
          <div className="col-span-2 grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-1.5 @min-[640px]/main:col-span-8"><span className="text-[13px] text-muted-foreground">Точка</span>
            {!pts.length ? <span role="status" className="inline-flex min-h-10 items-center text-[14px] text-muted-foreground">{shut.length === 1 ? `Точка закрыта ${dLong(settings.closed[shut[0]])}, новые записи не вносятся` : "На эту дату нет открытых точек"}</span>
            : pts.length < 2 && f.point === pts[0] ? <span className="inline-flex h-10 w-fit items-center gap-2 text-[15px] font-medium"><i className="size-2.5 rounded-full" style={{ background: pointColor(pts[0], settings.points) }} />{pts[0]}</span>
            : phone
              ? <Segments size="sm" aria-label="Точка" value={f.point} onChange={(v) => set("point", v)} items={pts.map((p) => ({ key: p, label: <><i className="size-2.5 rounded-full" style={{ background: pointColor(p, settings.points) }} />{p}</> }))} />
              : <div role="radiogroup" aria-label="Точка" className="flex flex-wrap gap-1">{pts.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={f.point === p} onClick={() => set("point", p)}
                className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-2 text-[13px] @min-[1600px]/main:gap-2 @min-[1600px]/main:px-3 @min-[1600px]/main:text-[14px] font-medium transition outline-none focus-visible:ring-3 focus-visible:ring-primary/30", f.point === p ? "border-primary bg-accent text-accent-foreground" : "border-border hover:bg-muted")}>
                <i className="size-2.5 rounded-full" style={{ background: pointColor(p, settings.points) }} />{p}</button>))}</div>}
            {!f.point && pts.length > 0 && <span role="status" className="text-[13px] text-warn">{gonePt ? `Точка ${gonePt} закрыта ${dShort(settings.closed[gonePt])} — выберите другую` : "Выберите точку"}</span>}</div>
          <Field label="Товар" className="col-span-2 @min-[640px]/main:col-span-8"><Input ref={productRef} list="sales-products" value={f.product} onChange={(e) => set("product", e.target.value)} onBlur={pickProduct} onInput={(e) => { if (!(e.nativeEvent as InputEvent).inputType) pickProduct(); }} placeholder="Например: Оправа 5802 или Линзы 1.61 блок" aria-label="Товар" className={IN} /></Field>
          <datalist id="sales-products">{names.map((n) => <option key={n} value={n} />)}</datalist>
          <Field label="Код с бирки" className="@min-[640px]/main:col-span-4"><Input value={f.sku} maxLength={40} readOnly={isBillz(editing)} title={isBillz(editing) ? "код из Billz" : "если на оправе есть код"} onChange={(e) => set("sku", cleanSku(e.target.value))} placeholder="если есть на оправе" aria-label="Код с бирки" className={cn(IN, isBillz(editing) && "text-muted-foreground")} /></Field>
          <Field label="Чек №" className="@min-[640px]/main:col-span-3"><Input value={f.check} onChange={(e) => set("check", e.target.value)} placeholder="если есть" aria-label="Чек №" className={IN} /></Field>
          <Field label="Категория" className="@min-[640px]/main:col-span-4"><Sel label="Категория" value={f.cat} onChange={(v) => set("cat", v)} options={settings.cats.includes(f.cat) ? settings.cats : [f.cat, ...settings.cats]} className="data-[size=default]:h-9 text-[15px]" /></Field>
          <Field label="Кол-во" className="@min-[640px]/main:col-span-2"><Input ref={qtyRef} inputMode="numeric" value={f.qty} onChange={(e) => setQty(e.target.value)} aria-label="Количество" className={cn("num", IN)} /></Field>
          <Field label="Цена, сум" className="@min-[640px]/main:col-span-3"><Input ref={priceRef} inputMode="numeric" value={f.price} onChange={(e) => setPrice(e.target.value)} placeholder="450 000" aria-label="Цена" className={cn("num", IN)} /></Field>
          <Field label="Оплачено, сум" className="@min-[640px]/main:col-span-4"><Input inputMode="numeric" value={f.sum} onChange={(e) => setSum(e.target.value)} placeholder="авто" aria-label="Оплачено" className={cn("num", IN)} /></Field>
          <Field label="Оплата" className="@min-[640px]/main:col-span-4"><Sel label="Оплата" value={f.pay} onChange={(v) => set("pay", v)} options={[...PAYS, MIXED]} className="data-[size=default]:h-9 text-[15px]" /></Field>
          <Field label="Долг, сум" className="@min-[640px]/main:col-span-4"><Input inputMode="numeric" value={f.debt} onChange={(e) => set("debt", fmtIn(e.target.value, fmt))} placeholder="если ещё должен" aria-label="Долг" className={cn("num", IN)} /></Field>
        </div>
        {mixed && <div className="glass-inner grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl p-3 @min-[640px]/main:grid-cols-4">
          {PAYS.map((p, k) => <Field key={p} label={p}><Input inputMode="numeric" value={f.mx[k]} aria-label={"Оплачено: " + p} className={cn("num", IN)} onChange={(e) => setF((x) => ({ ...x, mx: x.mx.map((v, j) => (j === k ? fmtIn(e.target.value, fmt) : v)) }))} /></Field>)}
          <p className={cn("col-span-2 text-[13px] @min-[640px]/main:col-span-4", mxTot && mxTot === (digits(f.sum) || 0) ? "text-plus" : "text-muted-foreground")}>Сумма частей: <b className="num">{fmt(mxTot)}</b> из <b className="num">{fmt(digits(f.sum) || 0)}</b></p></div>}
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <Button type="submit" disabled={busy || !pts.length || !f.point} className="h-9 rounded-full px-5 text-[15px] max-sm:h-11 max-sm:w-full">{editing ? "Сохранить изменения" : "Добавить продажу"}</Button>
          {editing && <Button type="button" variant="secondary" onClick={cancel} className="h-9 rounded-full px-5 text-[15px] max-sm:h-11 max-sm:w-full">Отменить правку</Button>}
          {extra}
          <div className="min-w-[10rem] flex-1 max-sm:min-w-full"><Input value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="скидка, долг, задаток" aria-label="Пометка" className={IN} /></div>
        </div>
      </form>
    </Card></div>
  );
}
