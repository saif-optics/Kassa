// «Настроить расходы» окупаемости (owner/admin): проценты переменных расходов, деление общих, ручные суммы статей по точкам.
// Пустое поле = считать автоматически (серым — значение из «Платежей»); пишет docs settings/breakeven.
import { useEffect, useState } from "react";
import { Save, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Segments } from "@/components/Segments";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import type { BeArt, BeCfg, Data } from "@/lib/types";
import { BE_ARTS, BE_COMMON_ARTS, BE_CREDIT_NAME, beCfgOf, beDefaultRates, fmtM1, validateBeCfg, type BeMonth } from "./beLogic";
import { fmt, parseAmt } from "./logic";

const COMMON = "__common";
const RATES = [{ k: "cogs", t: "Товар, %" }, { k: "tax", t: "Налог с оборота, %" }, { k: "bonus", t: "Бонус продавцам, %" }] as const;
type Man = Record<string, Record<string, string>>;
const numTxt = (v: number | null | undefined) => (v == null ? "" : fmt(v));

/** строка статьи: название, авто-значение серым, поле «вручную», сброс (вне формы: иначе поле теряет фокус при вводе) */
function Row({ col, k, name, auto, man, setMan, setCell }: { col: string; k: string; name: string; auto: number; man: Man; setMan: React.Dispatch<React.SetStateAction<Man>>; setCell: (col: string, k: string, v: string) => void }) {
  const v = man[col]?.[k] ?? "";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-1.5">
      <div className="min-w-0"><span className="block text-[13px] leading-tight">{name}</span><span className="num block text-[11.5px] text-muted-foreground">авто: {auto > 0 ? fmtM1(auto) : "0"}</span></div>
      <div className="flex items-center gap-1">
        <Input value={v} inputMode="numeric" autoComplete="off" placeholder="вручную" aria-label={`${name} — вручную`} className="num h-8 w-32 text-right" onChange={(e) => setCell(col, k, e.target.value)} />
        <button type="button" aria-label={`${name}: сбросить на автоматическое`} disabled={!v} onClick={() => setMan((s) => ({ ...s, [col]: { ...s[col], [k]: "" } }))}
          className="grid size-8 place-items-center rounded-full text-muted-foreground outline-none enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-30"><X className="size-4" /></button>
      </div>
    </div>
  );
}
const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-border bg-muted/30 px-3 py-2"><h3 className="text-[13.5px] font-bold">{title}</h3><div className="divide-y divide-border">{children}</div></section>
);

export function PaybackSettings({ d, res, open, onClose }: { d: Data; res: BeMonth; open: boolean; onClose: () => void }) {
  const mu = useMutations(), phone = useIsPhone(), [busy, setBusy] = useState(false);
  const [rates, setRates] = useState<Record<string, string>>({}), [alloc, setAlloc] = useState<"revenue" | "equal">("revenue"), [man, setMan] = useState<Man>({});
  // при каждом открытии — свежие значения из базы
  useEffect(() => {
    if (!open) return;
    const c = beCfgOf(d), m: Man = { [COMMON]: {} };
    for (const k of BE_COMMON_ARTS.map((a) => a.key)) m[COMMON][k] = numTxt(c?.common.manual[k]);
    m[COMMON].credit = numTxt(c?.credit.manual);
    for (const p of d.points) { m[p] = {}; for (const a of [...BE_ARTS.map((x) => x.key), "credit" as BeArt]) m[p][a] = numTxt(c?.points[p]?.manual[a]); }
    setMan(m);
    setRates(Object.fromEntries(RATES.map(({ k }) => [k, c?.rates[k] != null ? String(c.rates[k]).replace(".", ",") : ""])));
    setAlloc(c?.alloc === "equal" ? "equal" : "revenue");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const def = beDefaultRates(d).rates;
  const setCell = (col: string, k: string, v: string) => { const n = parseAmt(v); setMan((s) => ({ ...s, [col]: { ...s[col], [k]: isNaN(n) ? "" : fmt(n) } })); };

  const save = async () => {
    const num = (s: string | undefined) => (s ? parseAmt(s) : null);
    const pts: Record<string, { manual: Record<string, number | null> }> = {};
    for (const p of d.points) pts[p] = { manual: Object.fromEntries(Object.entries(man[p] || {}).map(([k, v]) => [k, num(v)])) };
    const raw = {
      rates: Object.fromEntries(RATES.map(({ k }) => [k, rates[k]?.trim() ? parseFloat(rates[k].replace(",", ".")) : null])), alloc, points: pts,
      common: { manual: Object.fromEntries(BE_COMMON_ARTS.map((a) => [a.key, num(man[COMMON]?.[a.key])])) }, credit: { manual: num(man[COMMON]?.credit) }, updatedAt: Date.now(),
    };
    const v = validateBeCfg(raw, d.points);
    if (!v.ok || !v.cfg) { v.errors.forEach((e) => toast.error(e)); return; }
    setBusy(true);
    try { await mu.putDoc("settings", "breakeven", v.cfg satisfies BeCfg); toast.success("Расходы окупаемости сохранены"); onClose(); }
    catch { toast.error("Не удалось сохранить"); }
    finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(92dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-lg")}>
        <SheetHeader className="border-b border-border p-4"><SheetTitle>Настроить расходы</SheetTitle>
          <SheetDescription>Пустое поле — считать автоматически по «Платежам». Впишите сумму, чтобы заменить её.</SheetDescription></SheetHeader>
        <form className="flex flex-col gap-3.5 p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <section className="flex flex-col gap-2">
            <h3 className="text-[13.5px] font-bold">Проценты с выручки</h3>
            <p className="text-[12px] leading-snug text-muted-foreground">Одни на все точки; налог по умолчанию из настроек финансов. «Менеджеру 10 %» в расчёт не входит.</p>
            <p className="text-[12px] leading-snug text-muted-foreground">Платёж без слов поиска не исключает одноимённый расход Кассы из расходов дня — задайте слова поиска в «Платежах».</p>
            <div className="grid grid-cols-3 gap-2 max-[420px]:grid-cols-1">
              {RATES.map(({ k, t }) => (
                <div key={k} className="grid gap-1"><Label htmlFor={"be-" + k} className="text-[12px] text-muted-foreground">{t}</Label>
                  <Input id={"be-" + k} value={rates[k] ?? ""} inputMode="decimal" autoComplete="off" placeholder={String(def[k]).replace(".", ",")} className="num h-9" onChange={(e) => setRates((s) => ({ ...s, [k]: e.target.value.replace(/[^\d,.]/g, "") }))} /></div>
              ))}
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-[13.5px] font-bold">Как делить общие расходы между точками</h3>
            <Segments aria-label="Деление общих расходов" items={[{ key: "revenue", label: "По выручке" }, { key: "equal", label: "Поровну" }]} value={alloc} onChange={(k) => setAlloc(k === "equal" ? "equal" : "revenue")} />
          </section>
          {res.pts.map((p) => (
            <Block key={p} title={p}>
              {BE_ARTS.map((a) => <Row man={man} setMan={setMan} setCell={setCell} key={a.key} col={p} k={a.key} name={a.name} auto={res.points[p].arts.find((x) => x.key === a.key)?.auto ?? 0} />)}
              <Row man={man} setMan={setMan} setCell={setCell} col={p} k="credit" name={BE_CREDIT_NAME + " точки"} auto={res.points[p].creditOwn.auto} />
            </Block>
          ))}
          <Block title="Общие расходы сети">
            {BE_COMMON_ARTS.map((a) => <Row man={man} setMan={setMan} setCell={setCell} key={a.key} col={COMMON} k={a.key} name={a.name} auto={res.common.arts.find((x) => x.key === a.key)?.auto ?? 0} />)}
            <Row man={man} setMan={setMan} setCell={setCell} col={COMMON} k="credit" name={"Общий " + BE_CREDIT_NAME.toLowerCase()} auto={res.credit.common.auto} />
          </Block>
          {res.other.length > 0 && (
            <Block title="Другие точки (в расчёт не входят)">
              {res.other.map((r, i) => <div key={r.id ?? i} className="flex min-w-0 items-baseline justify-between gap-3 py-1.5 text-[12.5px]"><span className="min-w-0 truncate">{r.name}{r.point ? ` · ${r.point}` : ""}</span><span className="num shrink-0 whitespace-nowrap text-muted-foreground">{fmtM1(r.a)}</span></div>)}
            </Block>
          )}
          <div className="flex flex-col gap-2 sm:flex-row"><Button type="submit" disabled={busy} className="max-sm:w-full"><Save />Сохранить</Button><Button type="button" variant="secondary" onClick={onClose} className="max-sm:w-full">Отмена</Button></div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
