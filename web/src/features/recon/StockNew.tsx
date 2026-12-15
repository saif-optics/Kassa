// «Нет на складе» под таблицей «Склад → Касса»: продажи, которым не нашлась позиция склада, сгруппированные по ключу подтверждения.
// «Завести» (владелец и админ): ручная позиция точки — settings/stockManual { [точка]: ManualItem[] } (снимок склада docs/stock
// при загрузке перезаписывается, туда не пишем), затем подтверждение продаж группы на неё — settings/stockMatch, как «Это он».
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useAccess } from "@/lib/access";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import type { Data } from "@/lib/types";
import { cn } from "@/lib/utils";
import { normS } from "../analytics/util";
import { Field, FIELD } from "../report/ui";
import { manualBItem, newGroups, ovPick, type ManualItem, type NewGroup, type OvPick, type PtManual, type PtRecon } from "../stock-margin/pointRecon";
import { fmt, pl, today } from "./logic";

const KEY = ["kassa-data"];
type Obj = Record<string, unknown>;
const docOf = (d: Data | undefined, id: string): Obj => { const o = (d?.rows.settings || {})[id]; return o && typeof o === "object" && !Array.isArray(o) ? (o as Obj) : {}; };
const NAME_MAX = 120, QTY_MAX = 99_999, PRICE_MAX = 1_000_000_000;
const digits = (v: string) => v.replace(/[\s ]/g, "");

export function StockNew({ r, d, cats }: { r: PtRecon; d: Data; cats: string[] }) {
  const gs = newGroups(r);
  return <>
    {gs.length > 0 && <NewList r={r} d={d} cats={cats} gs={gs} />}
    {r.manuals.length > 0 && <ManualList r={r} d={d} />}
  </>;
}

/** «Заведены вручную»: остаток после списаний; «Убрать» (владелец и админ, с подтверждением) удаляет позицию из settings/stockManual
 *  и снимает подтверждения settings/stockMatch, которые на неё указывают. Заведённые до нового файла склада в сверке не участвуют. */
function ManualList({ r, d }: { r: PtRecon; d: Data }) {
  const { isAdmin } = useAccess(), qc = useQueryClient(), mu = useMutations();
  const [ask, setAsk] = useState(""), [busy, setBusy] = useState(false);
  const fresh = () => qc.getQueryData<Data>(KEY) || d;
  const remove = async (x: ManualItem) => {
    if (busy) return; setBusy(true);
    try {
      const ov = docOf(fresh(), "stockMatch"), next: Obj = { ...ov }; let n = 0;
      for (const [k, v] of Object.entries(ov)) if (v === x.k || (!!v && typeof v === "object" && String((v as OvPick).k) === x.k)) { delete next[k]; n++; }
      if (n) await mu.putDoc("settings", "stockMatch", next);
      const man = docOf(fresh(), "stockManual"), list = (Array.isArray(man[r.pt]) ? man[r.pt] : []) as ManualItem[];
      await mu.putDoc("settings", "stockManual", { ...man, [r.pt]: list.filter((y) => y.k !== x.k) });
      toast.success("Позиция убрана" + (n ? `, снято подтверждений: ${n}` : "")); setAsk("");
    } catch { toast.error("Не удалось убрать позицию"); } finally { setBusy(false); }
  };
  const dd = (s: string) => s.slice(8, 10) + "." + s.slice(5, 7);
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-foreground/8 pt-3">
      <h3 className="text-[14.5px] font-semibold">Заведены вручную <span className="font-normal text-muted-foreground">· {r.manuals.length}</span></h3>
      <ul className="flex min-w-0 flex-col">
        {r.manuals.map(({ x, left, old }: PtManual) => (
          <li key={x.k} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-foreground/8 py-2 first:border-t-0">
            <span className="min-w-0 flex-1 basis-60 text-[13.5px] leading-snug">
              <b className="font-semibold">{x.m}</b>
              <span className="num text-muted-foreground">{" · " + fmt(x.p) + (x.c ? " · " + x.c : "") + (x.s ? " · код " + x.s : "") + ` · заведена ${dd(x.asOf)} с остатком ${fmt(x.qNow)}` + (old ? "" : ` · осталось ${fmt(left)}`)}</span>
              {old && <span className="block text-[12.5px] text-warn">заведена до нового файла склада — уберите или заведите заново</span>}
            </span>
            {isAdmin && (ask === x.k
              ? <span className="flex shrink-0 items-center gap-1.5 max-sm:w-full">
                <span className="text-[12.5px] text-muted-foreground">Убрать позицию?</span>
                <Button size="sm" variant="destructive" disabled={busy} className="max-sm:h-10 max-sm:flex-1" onClick={() => remove(x)}>{busy ? "Убираю…" : "Да, убрать"}</Button>
                <Button size="sm" variant="secondary" disabled={busy} className="max-sm:h-10" onClick={() => setAsk("")}>Нет</Button>
              </span>
              : <Button size="sm" variant="secondary" disabled={busy} className="shrink-0 max-sm:h-10 max-sm:w-full" onClick={() => setAsk(x.k)}>Убрать</Button>)}
          </li>))}
      </ul>
    </div>
  );
}

function NewList({ r, d, cats, gs }: { r: PtRecon; d: Data; cats: string[]; gs: NewGroup[] }) {
  const { isAdmin } = useAccess();
  const [cur, setCur] = useState<NewGroup | null>(null);
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-foreground/8 pt-3">
      <h3 className="text-[14.5px] font-semibold">Нет на складе <span className="font-normal text-muted-foreground">· {gs.length} {pl(gs.length, "позиция", "позиции", "позиций")}</span></h3>
      <p className="text-[12.5px] text-muted-foreground">Проданы, но на складе точки такой позиции нет. {isAdmin ? "«Завести» добавит её в склад точки с остатком, который есть сейчас, и спишет эти продажи на неё." : "Завести позицию может владелец или админ."}</p>
      <ul className="flex min-w-0 flex-col">
        {gs.map((g) => (
          <li key={g.key} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-foreground/8 py-2 first:border-t-0">
            <span className="min-w-0 flex-1 basis-60 text-[13.5px] leading-snug">
              <b className="font-semibold">{g.name || "—"}</b>
              <span className="num text-muted-foreground">{" · " + (g.p > 0 ? fmt(g.p) : "нет цены") + (g.cat ? " · " + g.cat : "") + ` · ${fmt(g.q)} шт за период`}</span>
            </span>
            {isAdmin && (g.p > 0
              ? <Button size="sm" variant="secondary" className="shrink-0 max-sm:h-10 max-sm:w-full" onClick={() => setCur(g)}>Завести</Button>
              : <span className="flex shrink-0 flex-col items-end gap-0.5 max-sm:w-full max-sm:items-stretch">
                <Button size="sm" variant="secondary" disabled className="max-sm:h-10" title="у продажи нет цены — сначала поправьте продажу">Завести</Button>
                <span className="text-[12px] text-muted-foreground">у продажи нет цены — сначала поправьте продажу</span>
              </span>)}
          </li>))}
      </ul>
      {isAdmin && <NewSheet g={cur} pt={r.pt} from={r.from} d={d} cats={cats} onClose={() => setCur(null)} />}
    </div>
  );
}

function NewSheet({ g, pt, from, d, cats, onClose }: { g: NewGroup | null; pt: string; from: string; d: Data; cats: string[]; onClose: () => void }) {
  const phone = useIsPhone();
  return (
    <Sheet open={!!g} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("gap-3 overflow-y-auto p-4", phone ? "max-h-[92dvh] rounded-t-[28px] pb-[calc(1.25rem+env(safe-area-inset-bottom))]" : "w-full sm:max-w-[min(440px,calc(92vw/var(--ui-z)))] sm:p-6")}>
        <SheetTitle className="text-[18px] font-bold">Завести позицию · {pt}</SheetTitle>
        <SheetDescription className="text-[13px]">Позиция появится в складе точки для сверки, продажи «{g?.name}» спишутся на неё.</SheetDescription>
        {g && <NewForm key={g.key} g={g} pt={pt} from={from} d={d} cats={cats} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}

function NewForm({ g, pt, from, d, cats, onClose }: { g: NewGroup; pt: string; from: string; d: Data; cats: string[]; onClose: () => void }) {
  const qc = useQueryClient(), mu = useMutations(), { email } = useAccess();
  const catList = [...new Set([...(g.cat ? [g.cat] : []), ...cats])];
  const [name, setName] = useState(g.name.slice(0, NAME_MAX)), [sku, setSku] = useState(g.sku), [cat, setCat] = useState(g.cat || catList[0] || "");
  const [price, setPrice] = useState(g.p > 0 ? String(g.p) : ""), [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [dup, setDup] = useState<ManualItem | null>(null), [retry, setRetry] = useState<ManualItem | null>(null);
  /** свежие данные запроса на момент нажатия (а не из замыкания) */
  const fresh = () => qc.getQueryData<Data>(KEY) || d;
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { f(e.target.value); setErr(""); setDup(null); };

  const check = (): string | { nm: string; P: number; Q: number } => {
    const nm = name.trim().replace(/\s+/g, " "), P = Number(digits(price)), qs = digits(qty), Q = Number(qs);
    if (!nm) return "Укажите название";
    if (nm.length > NAME_MAX) return `Название — не длиннее ${NAME_MAX} знаков`;
    if (!/^\d+$/.test(digits(price)) || !(P > 0) || P > PRICE_MAX) return "Цена — целое число больше нуля";
    if (!/^\d+$/.test(qs) || Q > QTY_MAX) return `Сколько есть сейчас — целое число от 0 до ${fmt(QTY_MAX)}`;
    return { nm, P, Q };
  };
  /** подтверждение продаж группы на позицию (как «Это он»): settings/stockMatch, ключ группы */
  const confirm = async (item: ManualItem) => {
    try {
      await mu.putDoc("settings", "stockMatch", { ...docOf(fresh(), "stockMatch"), [g.key]: ovPick(manualBItem(item, pt)) });
      toast.success("Позиция заведена, продажи списаны на неё"); onClose();
    } catch { setRetry(item); setErr("Позиция заведена, но подтвердить продажи не удалось. Нажмите «Повторить» или выберите её через «Это он»."); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return;
    const v = check(); if (typeof v === "string") { setErr(v); return; }
    setBusy(true); setErr("");
    try {
      const man = docOf(fresh(), "stockManual"), list = (Array.isArray(man[pt]) ? man[pt] : []) as ManualItem[];
      // дубль — только среди действующих (заведённые до нового файла склада в сверке не участвуют)
      const same = list.find((x) => normS(x.m) === normS(v.nm) && Math.round(+x.p) === v.P && !!from && x.asOf >= from);
      if (same) { setDup(same); return; } // та же точка, название и цена — не заводим второй раз
      const item: ManualItem = { k: "man-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), m: v.nm, n: v.nm, p: v.P, qNow: v.Q, asOf: today(), at: Date.now() };
      if (cat) item.c = cat;
      if (sku.trim()) item.s = sku.trim().slice(0, 60);
      if (email) item.by = email;
      try { await mu.putDoc("settings", "stockManual", { ...man, [pt]: [...list, item] }); }
      catch { setErr("Не удалось завести позицию — попробуйте ещё раз."); return; }
      await confirm(item);
    } finally { setBusy(false); }
  };
  const again = async (item: ManualItem) => { if (busy) return; setBusy(true); setErr(""); try { await confirm(item); } finally { setBusy(false); } };

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <Field label="Название"><input className={FIELD} value={name} maxLength={NAME_MAX} onChange={edit(setName)} required /></Field>
      <div className="grid grid-cols-2 gap-3 max-[420px]:grid-cols-1">
        <Field label="Код (необязательно)"><input className={FIELD} value={sku} maxLength={60} onChange={edit(setSku)} placeholder="с бирки" /></Field>
        <Field label="Категория"><select className={FIELD} value={cat} onChange={edit(setCat)}>{catList.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
        <Field label="Цена, сум"><input className={cn(FIELD, "num")} inputMode="numeric" value={price} onChange={edit(setPrice)} required /></Field>
        <Field label="Есть на складе сейчас, шт"><input className={cn(FIELD, "num")} inputMode="numeric" value={qty} onChange={edit(setQty)} placeholder="0" required /></Field>
      </div>
      <p className="text-[12.5px] text-muted-foreground">Остаток — сколько лежит на полке сейчас: продажи до сегодняшнего заведения с него не списываются, следующие — списываются.</p>
      {err && <p role="alert" className="text-[13px] text-minus">{err}</p>}
      {dup && <div role="alert" className="flex flex-col gap-2 rounded-2xl bg-warn-soft/60 px-3 py-2 text-[13px]">
        <span>Уже заведена: «{dup.m}» · {fmt(dup.p)} · есть было {fmt(dup.qNow)} шт на {dup.asOf.slice(8, 10)}.{dup.asOf.slice(5, 7)}.</span>
        <Button type="button" size="sm" disabled={busy} onClick={() => again(dup)}>Уже заведена — использовать её</Button>
      </div>}
      {retry && <Button type="button" variant="secondary" disabled={busy} onClick={() => again(retry)}>Повторить</Button>}
      {!retry && <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={busy || !!dup}>{busy ? "Сохраняю…" : "Сохранить"}</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Отмена</Button>
      </div>}
    </form>
  );
}
