// Настройки заданий (шестерёнка, только владелец и админ): памятка «Что делать» по типам проблем с точки.
// Хранится в docs settings/problem_types {types:[{key,name,hint}]}; продавец видит памятку сразу при выборе типа в форме проблемы.
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useMutations } from "@/lib/useData";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { MAXLEN, errMsg, type PType, type ProblemType } from "./logic";

export function TypesSheet({ open, onClose, types }: { open: boolean; onClose: () => void; types: ProblemType[] }) {
  const phone = useIsPhone();
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(92dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-md")}>
        <SheetHeader className="border-b border-border p-4"><SheetTitle>Настройки заданий</SheetTitle><SheetDescription>Памятка «Что делать» для продавца по типам проблем</SheetDescription></SheetHeader>
        {open && <TypesForm types={types} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}

function TypesForm({ types, onClose }: { types: ProblemType[]; onClose: () => void }) {
  const m = useMutations();
  const [hints, setHints] = useState<Record<string, string>>(() => Object.fromEntries(types.map((t) => [t.key, t.hint])));
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true);
    try {
      await m.putDoc("settings", "problem_types", { types: types.map((t) => ({ key: t.key, name: t.name, hint: (hints[t.key] || "").trim().slice(0, MAXLEN.hint) })) });
      toast.success("Памятка сохранена"); onClose();
    } catch (x) { toast.error(errMsg(x)); }
    setBusy(false);
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-3.5 p-4">
      <p className="text-[12.5px] text-muted-foreground">Пустая памятка не показывается. Пишите коротко: кому звонить, что проверить, что не делать.</p>
      {types.map((t) => (
        <div key={t.key} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2"><Label htmlFor={"hint-" + t.key} className="text-[13px] font-semibold">{t.name}</Label><span className="num text-[11px] text-muted-foreground">{(hints[t.key] || "").length}/{MAXLEN.hint}</span></div>
          <Textarea id={"hint-" + t.key} value={hints[t.key] || ""} maxLength={MAXLEN.hint} onChange={(e) => setHints((h) => ({ ...h, [t.key as PType]: e.target.value }))} placeholder="Что делать продавцу" className="min-h-16 text-[14px]" />
        </div>
      ))}
      <div className="flex gap-2 pt-1">
        <Button type="submit" disabled={busy} className="h-10 flex-1 rounded-full">{busy ? "Сохраняем…" : "Сохранить"}</Button>
        <Button type="button" variant="secondary" onClick={onClose} className="h-10 flex-1 rounded-full">Отмена</Button>
      </div>
    </form>
  );
}
