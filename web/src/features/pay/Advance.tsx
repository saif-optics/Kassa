// Лист «Выдать аванс» (Платежи → Зарплаты): записывает расход Кассы «Аванс — <сотрудник>», который сам попадает в «Выдано».
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import { go } from "@/lib/go";
import { DUR } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { newId } from "../kassa/logic";
import { MN, dLong, fmt, type MonthRow } from "./logic";
import { ADV_MAX, advDate, advDefPoint, advEntry, advInKassa, advName, advPoints, advRange, lastRecDay } from "./advLogic";

const digits = (s: string) => { const v = String(s || "").replace(/[^\d]/g, ""); return v ? parseInt(v, 10) : NaN; };
const Field = ({ label, id, hint, children }: { label: string; id?: string; hint?: React.ReactNode; children: React.ReactNode }) => (
  <div className="grid gap-1.5"><Label htmlFor={id} className="text-[12.5px] font-semibold text-muted-foreground">{label}</Label>{children}{hint && <p className="text-[12px] leading-snug text-muted-foreground">{hint}</p>}</div>
);
const Note = ({ tone, children }: { tone: "warn" | "bad"; children: React.ReactNode }) => (
  <p role={tone === "bad" ? "alert" : "status"} className={cn("rounded-xl px-3 py-2 text-[12.5px] leading-snug", tone === "bad" ? "bg-minus/10 text-minus" : "bg-warn/10 text-warn")}>{children}</p>
);

type Props = { d: Data; M: string; T: string; r: MonthRow; onClose: () => void };

/** открывается на строку сотрудника (r — свежая строка месяца); закрытие — onClose */
export function AdvanceSheet({ d, M, T, r, onClose }: Props) {
  const phone = useIsPhone(), mu = useMutations(), it = r.it;
  const rg = advRange(M, T);
  const [date, setDate] = useState(() => advDate(M, T)), [amount, setAmount] = useState(""), [note, setNote] = useState("");
  const [branch, setBranch] = useState(() => advDefPoint(d, it, advDate(M, T)));
  const [open, setOpen] = useState(true), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const lock = useRef(false), sent = useRef(false); // lock — идёт запись, sent — уже записано (лист закрывается)
  const dOk = !!date && date >= rg.min && date <= rg.max;
  const opts = advPoints(d, it, dOk ? date : rg.max), optKey = opts.join("|");
  // точка закрылась к выбранной дате — сбросить выбор (не подменять молча)
  useEffect(() => { if (branch && !opts.includes(branch)) setBranch(""); }, [optKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // закрытие с анимацией листа, потом снять компонент
  const close = () => { if (lock.current) return; setOpen(false); setTimeout(onClose, DUR.base * 1000); };

  const nm = advName(d, it, M), sum = digits(amount), sOk = sum > 0 && sum <= ADV_MAX;
  const inK = advInKassa(branch), rec = lastRecDay(d), back = inK && !!rec && dOk && date < rec;
  const leftAfter = Math.max(0, r.left - (sOk ? sum : 0));
  const where = !branch ? "" : branch === "Общее" ? "общую кассу" : inK ? `кассу ${branch}` : `кассу точки ${branch}`;
  const can = dOk && sOk && !!branch && nm.ok && !busy && !sent.current;
  const submit = async () => {
    if (lock.current || sent.current) return;
    if (!dOk) { setMsg(`Дата — с ${dLong(rg.min)} по ${dLong(rg.max)}.`); return; }
    if (!sOk) { setMsg(sum > ADV_MAX ? `Не больше ${fmt(ADV_MAX)} сум.` : "Сумма должна быть больше нуля."); return; }
    if (!branch) { setMsg("Выберите, из какой кассы выдано."); return; }
    if (!nm.ok) return;
    lock.current = true; setBusy(true); setMsg("");
    try {
      await mu.putEntry(newId(), advEntry({ name: nm.name, amount: sum, branch, date, note: note.trim().slice(0, 200) }));
      toast.success(`Аванс ${fmt(sum)} сум записан в ${where}`, { description: inK ? "Удалить можно в Кассе → журнал записей" : `Запись — в расходах дня точки ${branch}; удалить можно в «Продажах» → «Расходы дня»` });
      sent.current = true; lock.current = false; close();
    } catch (e) { setMsg("Не удалось сохранить: " + (e instanceof Error ? e.message : String(e))); }
    finally { lock.current = false; setBusy(false); }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(92dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-md")}>
        <SheetHeader className="border-b border-border p-4"><SheetTitle>Выдать аванс</SheetTitle>
          <SheetDescription>{it.name} · {MN[+M.slice(5, 7) - 1].toLowerCase()} · начислено {fmt(r.am.a)}, выдано {fmt(r.paid)}</SheetDescription></SheetHeader>
        <form className="flex flex-col gap-3.5 p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="grid grid-cols-2 gap-3 max-[360px]:grid-cols-1">
            <Field label="Дата" id="adv-date"><Input id="adv-date" type="date" value={date} min={rg.min} max={rg.max} onChange={(e) => setDate(e.target.value)} aria-invalid={!dOk} className="h-10" /></Field>
            <Field label="Сумма, сум" id="adv-sum"><Input id="adv-sum" value={amount} onChange={(e) => { const v = digits(e.target.value); setAmount(isNaN(v) ? "" : fmt(v)); }} inputMode="numeric" placeholder="0" aria-invalid={!!amount && !sOk} className="num h-10" autoFocus={!phone} /></Field>
          </div>
          <Field label="Из какой кассы выдано" hint={!branch ? undefined : branch === "Общее" ? "расход из общей кассы — «на руках» в Кассе уменьшится" : inK ? `расход дня кассы ${branch} — «на руках» в Кассе уменьшится` : "касса этой точки на сайте не считается — расход попадёт только в «Выдано» (и в расходы дня точки)"}>
            <Select value={branch} onValueChange={setBranch}><SelectTrigger aria-label="Из какой кассы выдано" className="h-10 w-full"><SelectValue placeholder="Выберите кассу" /></SelectTrigger>
              <SelectContent>{opts.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select>
          </Field>
          <Field label="Пометка (необязательно)" id="adv-note"><Input id="adv-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Например: по просьбе, до зарплаты" className="h-10" /></Field>

          {!!amount && !sOk && <Note tone="bad">Сумма — от 1 до {fmt(ADV_MAX)} сум.</Note>}
          {!dOk && date && <Note tone="bad">Дата — с {dLong(rg.min)} по {dLong(rg.max)}: аванс за другой месяц выдаётся в его месяце, будущие даты нельзя.</Note>}
          {!nm.ok && (nm.others.length
            ? <Note tone="bad">Слова платежа совпадают ещё с: {nm.others.map((x) => `«${x.name}»`).join(", ")} — аванс засчитался бы дважды. Поправьте слова в платеже («Все настройки»).</Note>
            : <Note tone="bad">Название «{nm.name}» не подходит под слова платежа (его отсекает слово с минусом) — аванс не попал бы в «Выдано». Поправьте слова в платеже («Все настройки»).</Note>)}
          {nm.noMatch && nm.ok && <Note tone="warn">У платежа нет слов для поиска — расход запишется, но в «Выдано» сам не попадёт. Добавьте слова в «Все настройки».</Note>}
          {sOk && sum > r.left && <Note tone="warn">{r.left ? `Больше остатка к выдаче (${fmt(r.left)})` : "За месяц уже всё выдано"} — переплата {fmt(sum - r.left)} сум.</Note>}
          {r.man > 0 && <Note tone="warn">Вручную уже отмечено {fmt(r.man)} — не задвоится ли?</Note>}
          {back && <Note tone="warn">Пересчёт кассы был {dLong(rec)}: запись задним числом покажет ложную недостачу или излишек до следующего пересчёта.</Note>}

          <div className="glass-inner rounded-2xl px-3.5 py-3 text-[13px] leading-snug">
            {sOk && branch
              ? <>Будет записан расход «<b>{nm.name}</b>» на <b className="num">{fmt(sum)}</b> в {where}; к выдаче за месяц останется <b className="num">{fmt(leftAfter)}</b>.</>
              : <span className="text-muted-foreground">Будет записан расход «{nm.name}». Укажите сумму и кассу.</span>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button type="submit" size="lg" disabled={!can} className="max-sm:w-full">{busy ? "Записываю…" : back ? "Всё равно записать" : "Выдать"}</Button>
            <Button type="button" variant="secondary" size="lg" onClick={close} disabled={busy} className="max-sm:w-full">Отмена</Button>
          </div>
          {msg && <p role="alert" className="text-[12.5px] text-minus">{msg}</p>}
          {branch && !inK
            ? <p className="text-[12px] text-muted-foreground">Запись — в расходах дня точки {branch}; ошибочный аванс удаляется в <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => { close(); go("sales", { point: branch }); }}>Продажах</button> → «Расходы дня».</p>
            : <p className="text-[12px] text-muted-foreground">Ошибочный аванс удаляется в <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => { close(); go("kassa"); }}>Кассе</button> → журнал записей.</p>}
        </form>
      </SheetContent>
    </Sheet>
  );
}
