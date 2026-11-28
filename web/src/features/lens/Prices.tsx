// Лист «Цены пары по видам»: цена пары по каждому виду, откуда она взята, правка и сохранение (settings/lensCost).
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { useMutations } from "@/lib/useData";
import type { makeCtx } from "../analytics/cost";
import { fmt } from "../analytics/util";
import type { lensCostView } from "./logic";

type Cost = NonNullable<ReturnType<typeof lensCostView>>;
type Rule = Cost["rules"][number];

export function PricesSheet({ c, cost, open, onOpenChange }: { c: ReturnType<typeof makeCtx>; cost: Cost; open: boolean; onOpenChange: (o: boolean) => void }) {
  const mu = useMutations();
  const [edit, setEdit] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const val = (i: number, pair: number | null | undefined) => (i in edit ? edit[i] : pair && pair > 0 ? fmt(pair) : "");
  const save = async () => {
    const nr = cost.rules.map((r, i) => { const t = (i in edit ? edit[i] : "").replace(/\D/g, ""); return Object.assign({}, r, { pair: i in edit ? (t ? +t : null) : r.pair == null ? null : r.pair }); });
    setBusy(true);
    try { await mu.putDoc("settings", "lensCost", Object.assign({}, c.lensCfg, { rules: nr, updatedAt: Date.now() })); setEdit({}); toast.success("Цены пары сохранены"); }
    catch { toast.error("Не удалось сохранить"); } finally { setBusy(false); }
  };
  const rcols: RowColumn<Rule & { i: number }>[] = [
    { key: "k", title: "Вид", main: true, cell: (r) => r.k },
    { key: "p", title: "Цена пары, сум", align: "right", cell: (r) => (
      <Input inputMode="numeric" value={val(r.i, r.pair)} placeholder="нет цены" aria-label={"Цена пары: " + r.k} className="num ml-auto h-8 w-36 max-w-full text-right" onChange={(e) => { const t = e.target.value.replace(/\D/g, ""); setEdit((x) => ({ ...x, [r.i]: t ? fmt(+t) : "" })); }} />) },
    { key: "s", title: "Откуда цена", sub: true, cell: (r) => r.src || "" },
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-4 max-sm:w-full! max-sm:max-w-none! sm:w-[min(640px,calc(94vw/var(--ui-z)))]! sm:max-w-none!">
        <SheetTitle className="mb-1 text-[18px] font-bold">Цены пары по видам</SheetTitle>
        <SheetDescription className="mb-3 text-[13px]">Можно поправить: от этих цен считается себестоимость и маржа.</SheetDescription>
        <RowCards columns={rcols} rows={cost.rules.map((r, i) => Object.assign({ i }, r))} rowKey={(r) => r.k + r.i} dense />
        <div className="mt-4"><Button onClick={save} disabled={busy}>Сохранить цены</Button></div>
      </SheetContent>
    </Sheet>
  );
}
