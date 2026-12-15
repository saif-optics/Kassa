// Листы чата: новая личная беседа (владелец и админ) и «Очистить старые фото» (только владелец).
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, PointChip } from "@/features/users/common";
import { ROLES, initials, type Role } from "@/features/users/logic";
import { useIsPhone } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import type { Access } from "@/lib/access";
import { chatApi, removePhotos } from "./api";
import { errMsg, plural, type Person } from "./logic";

function Shell({ open, onClose, title, hint, children }: { open: boolean; onClose(): void; title: string; hint: string; children: React.ReactNode }) {
  const phone = useIsPhone();
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={cn("glass gap-0 overflow-y-auto p-0", phone ? "max-h-[calc(88dvh/var(--ui-z))] rounded-t-[24px]" : "sm:max-w-md")}>
        <SheetHeader className="border-b border-border p-4"><SheetTitle>{title}</SheetTitle><SheetDescription>{hint}</SheetDescription></SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}

/** кому написать лично: список людей с доступом (RPC chat_people) */
export function NewDmSheet({ a, open, onClose, onPick, color }: { a: Access; open: boolean; onClose(): void; onPick(p: Person): void; color(p: string | null): string }) {
  const [list, setList] = useState<Person[] | null>(null), [err, setErr] = useState(""), [q, setQ] = useState("");
  useEffect(() => {
    if (!open) return; let dead = false; setErr(""); setQ("");
    chatApi(a).then((x) => x.people()).then((r) => { if (!dead) setList(r.filter((p) => p.active)); }).catch((e) => { if (!dead) setErr(errMsg(e)); });
    return () => { dead = true; };
  }, [open, a]);
  const shown = (list || []).filter((p) => !q.trim() || `${p.label || ""} ${p.point || ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Shell open={open} onClose={onClose} title="Личная беседа" hint="Её видите только вы и сотрудник">
      <div className="flex flex-col gap-2 p-3">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти человека" aria-label="Найти человека" className="h-10 text-[16px] sm:text-[14px]" />
        {err && <p role="alert" className="px-1 text-[13px] text-minus">{err}</p>}
        {!list && !err && <p className="flex items-center gap-2 px-1 py-4 text-[13.5px] text-muted-foreground"><Loader2 className="size-4 animate-spin" />Загрузка…</p>}
        {list && !shown.length && <p className="px-1 py-4 text-center text-[13.5px] text-muted-foreground">Никого не нашли</p>}
        <ul className="flex flex-col gap-1">
          {shown.map((p) => (
            <li key={p.email}>
              <button type="button" onClick={() => { onPick(p); onClose(); }} className="flex w-full min-w-0 items-center gap-3 rounded-2xl px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/50">
                <Avatar text={initials(p.label || "Сотрудник")} color="var(--chart-2)" size={40} />
                <span className="min-w-0 flex-1"><b className="block truncate text-[14px]">{p.label || "Сотрудник"}</b><small className="text-[12px] text-muted-foreground">{ROLES[p.role as Role] || p.role}</small></span>
                {p.point && <PointChip color={color(p.point)}>{p.point}</PointChip>}
              </button>
            </li>))}
        </ul>
      </div>
    </Shell>
  );
}

/** старые фото: сервер отдаёт список, файлы убираем из хранилища, затем отмечаем готовым */
export function CleanupSheet({ a, open, onClose }: { a: Access; open: boolean; onClose(): void }) {
  const [info, setInfo] = useState<{ paths: string[]; orphans: string[] } | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return; let dead = false; setErr(""); setInfo(null);
    chatApi(a).then((x) => x.trash()).then((r) => { if (!dead) setInfo(r); }).catch((e) => { if (!dead) setErr(errMsg(e)); });
    return () => { dead = true; };
  }, [open, a]);
  const n = info ? info.paths.length + info.orphans.length : 0;
  const run = async () => {
    if (!info || busy) return; setBusy(true);
    try {
      const all = [...info.paths, ...info.orphans];
      let removed = 0;
      for (let i = 0; i < all.length; i += 100) removed += await removePhotos(all.slice(i, i + 100));
      if (info.paths.length) await (await chatApi(a)).trashDone(info.paths); // сервер уберёт из корзины только те, чьих файлов уже нет
      if (removed >= all.length) toast.success(`Удалено файлов: ${removed}`); else toast.error(`Удалено файлов: ${removed} из ${all.length}. Остальные не удалились — попробуйте ещё раз`);
      onClose();
    } catch (e) { toast.error(errMsg(e)); }
    setBusy(false);
  };
  return (
    <Shell open={open} onClose={onClose} title="Очистить старые фото" hint="Фото старше 90 дней из сообщений и загрузки без сообщения">
      <div className="flex flex-col gap-3 p-4">
        {err && <p role="alert" className="text-[13px] text-minus">{err}</p>}
        {!info && !err && <p className="flex items-center gap-2 text-[13.5px] text-muted-foreground"><Loader2 className="size-4 animate-spin" />Считаем…</p>}
        {info && <p className="text-[14px]">{n ? <>К удалению: <b className="num">{n}</b> {plural(n, "файл", "файла", "файлов")} (старых фото {info.paths.length}, неотправленных {info.orphans.length}). Сами сообщения останутся, фото в них исчезнут.</> : "Старых фото нет — чистить нечего."}</p>}
        <div className="flex gap-2">
          <Button type="button" variant="destructive" className="h-10 flex-1 rounded-full" disabled={!n || busy} onClick={run}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}Удалить файлы</Button>
          <Button type="button" variant="secondary" className="h-10 flex-1 rounded-full" onClick={onClose}>Закрыть</Button>
        </div>
      </div>
    </Shell>
  );
}

/** подтверждение удаления сообщения */
export function ConfirmSheet({ open, title, hint, ok, busy, onOk, onClose }: { open: boolean; title: string; hint: string; ok: string; busy?: boolean; onOk(): void; onClose(): void }) {
  return (
    <Shell open={open} onClose={onClose} title={title} hint={hint}>
      <div className="flex gap-2 p-4">
        <Button type="button" variant="destructive" className="h-10 flex-1 rounded-full" disabled={busy} onClick={onOk}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}{ok}</Button>
        <Button type="button" variant="secondary" className="h-10 flex-1 rounded-full" onClick={onClose}>Отмена</Button>
      </div>
    </Shell>
  );
}
