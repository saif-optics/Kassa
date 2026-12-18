// «Офис»: панели Диспетчер / Писарь / Лента / Легенда и список «кто где».
import { useMemo, useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MODEL_COLOR } from "./scene/model";
import type { OfficeData } from "./types";
import type { UseOffice } from "./useOffice";
import { dayOf, dur, hm, roomName, stageRoom, type WhoRow } from "./view";

const H = ({ children }: { children: React.ReactNode }) => <h3 className="mt-1 text-[13px] font-semibold text-muted-foreground">{children}</h3>;
const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;
const Li = ({ children }: { children: React.ReactNode }) => <li className="min-w-0 rounded-xl bg-muted/50 px-3 py-2 text-sm break-words">{children}</li>;

const Act = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => <button type="button" onClick={onClick} className="mt-1.5 inline-flex h-8 items-center rounded-full border border-border bg-background/70 px-3 text-[13px] font-medium hover:bg-muted max-sm:h-10">{children}</button>;

export function Dispatcher({ d, now, onReply }: { d: OfficeData; now: number; onReply?: (text: string) => void }) {
  const wait = d.runs.filter((r) => r.status === "waiting_owner");
  const work = d.runs.filter((r) => r.status === "active");
  const today = dayOf(now), done = d.runs.filter((r) => r.status === "done" && dayOf(r.updatedAt) === today);
  const helpersOf = (id: string) => d.helpers.filter((h) => h.runId === id && h.status === "work" && !h.stale);
  return (
    <div className="grid gap-2">
      <H>Ждём вас</H>
      {wait.length ? <ul className="grid gap-1.5">{wait.map((r) => <Li key={r.id}><b title={r.title}>{r.title}</b><div className="num text-[13px] text-amber-600 dark:text-amber-400">ждёт {dur(now - r.stageAt)}{r.council?.verdict ? ` · ${r.council.verdict}` : ""}</div>
        {onReply && <Act onClick={() => onReply(`${r.id}: `)}>Ответить</Act>}</Li>)}</ul> : <Empty>Ничего не ждёт вас</Empty>}
      <H>В работе</H>
      {work.length ? <ul className="grid gap-1.5">{work.map((r) => <Li key={r.id}><b title={r.title}>{r.title}</b>
        <div className="text-[13px] text-muted-foreground">{roomName(stageRoom(r.stage))} · <span className="num">{dur(now - r.stageAt)}</span>{helpersOf(r.id).length ? ` · ${helpersOf(r.id).map((h) => `${h.agent.replace("kassa-", "")}${h.model ? ` (${h.model})` : ""}`).join(", ")}` : ""}</div>
        {onReply && <Act onClick={() => onReply(`/отмена ${r.id}`)}>Отменить</Act>}</Li>)}</ul> : <Empty>Сейчас задач в работе нет</Empty>}
      <H>Закрыто сегодня</H>
      {done.length ? <ul className="grid gap-1.5">{done.map((r) => <Li key={r.id}><b>{r.title}</b>{r.commit?.sha ? <span className="num text-[13px] text-muted-foreground"> · {r.commit.sha.slice(0, 7)}</span> : null}</Li>)}</ul> : <Empty>Сегодня ещё ничего не закрыто</Empty>}
    </div>
  );
}

export function Scribe({ d }: { d: OfficeData }) {
  const m = d.state.memo;
  const block = (t: string, a: string[]) => a.length ? <><H>{t}</H><ul className="grid gap-1.5">{a.map((x, i) => <Li key={i}>{x}</Li>)}</ul></> : null;
  return (
    <div className="grid gap-2">
      {m ? <>{block("Первые три дела", m.first3)}{block("Вопросы", m.questions)}{block("Не забыть", m.dontForget)}{block("Сделано сегодня", m.doneToday)}</> : <Empty>Памятки пока нет</Empty>}
      <H>Выучено</H>
      {d.lessons.length ? <ul className="grid gap-1.5">{d.lessons.slice(0, 20).map((l) => <Li key={l.id}>
        <div className="num text-[12px] text-muted-foreground">{l.date} · {l.kind} · сработало {l.uses}</div>{l.rule}</Li>)}</ul> : <Empty>Уроков пока нет</Empty>}
    </div>
  );
}

export function Feed({ d, rep }: { d: OfficeData; rep: ReportApi }) {
  const day = dayOf(Date.now()), [q, setQ] = useState(""), [room, setRoom] = useState("all"), [lim, setLim] = useState(50);
  const all = useMemo(() => d.events.filter((e) => dayOf(e.at) === day), [d.events, day]);
  const rooms = useMemo(() => { const m = new Map<string, string>(); for (const e of all) { const r = stageRoom(e.stage); if (r) m.set(r, roomName(r)); } return [...m]; }, [all]);
  const qq = q.trim().toLowerCase();
  const ev = all.filter((e) => (room === "all" || stageRoom(e.stage) === room) && (!qq || `${e.text} ${e.agent ?? ""}`.toLowerCase().includes(qq)));
  return (
    <div className="grid gap-2">
      <ReportBtn {...rep} />
      <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLim(50); }} aria-label="Поиск по ленте" placeholder="Поиск по ленте…" className="h-9 w-full min-w-0 rounded-full border border-border bg-background/70 px-3.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:text-sm" />
      <select value={room} onChange={(e) => { setRoom(e.target.value); setLim(50); }} aria-label="Комната" className="h-9 w-full min-w-0 rounded-full border border-border bg-background/70 px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:text-sm">
        <option value="all">Все комнаты</option>{rooms.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
      </select>
      {ev.length ? <ul className="grid gap-1">{ev.slice(0, lim).map((e) => <li key={e.id} className="flex min-w-0 gap-2 rounded-lg px-2 py-1 text-[13px] hover:bg-muted/50">
        <span className="num shrink-0 text-muted-foreground">{hm(e.at)}</span>
        <span className="min-w-0 break-words"><span className="text-muted-foreground">{roomName(stageRoom(e.stage))}{e.agent ? ` · ${e.agent}` : ""} · </span>{e.text}</span></li>)}</ul> : <Empty>{all.length ? "Ничего не найдено" : "Сегодня событий нет"}</Empty>}
      {ev.length > lim && <Button type="button" variant="outline" className="w-fit" onClick={() => setLim(lim + 50)}>Показать ещё {Math.min(50, ev.length - lim)}</Button>}
    </div>
  );
}

export function Legend({ rep }: { rep: ReportApi }) {
  const chip = (c: string) => <span className="inline-block size-3.5 shrink-0 rounded-sm" style={{ background: c }} />;
  return (
    <div className="grid gap-2 text-sm">
      <H>Каски</H>
      <ul className="grid gap-1.5">
        {(["haiku", "sonnet", "opus", "fable"] as const).map((k) => <li key={k} className="flex items-center gap-2">{chip(MODEL_COLOR[k])}{k === "fable" ? "Fable — управляющая" : k[0].toUpperCase() + k.slice(1)}</li>)}
      </ul>
      <H>Состояния</H>
      <ul className="grid gap-1.5 text-muted-foreground">
        <li className="flex items-center gap-2">{chip("#f5b301")}золотой куб — задача; мигает у двери директора, когда ждёт вас</li>
        <li className="flex items-center gap-2">{chip("#4aa3ff")}синяя рамка комнаты — там идёт работа</li>
        <li className="flex items-center gap-2">{chip("#9aa0aa")}серый силуэт — вакансия; серый помощник — завис (больше 2 ч)</li>
        <li className="flex items-center gap-2">{chip("#25324d")}пузырь «готово» — помощник закончил</li>
      </ul>
      <ReportBtn {...rep} />
    </div>
  );
}

export interface ReportApi { copy: UseOffice["copyReport"]; json: UseOffice["reportJson"] }
function ReportBtn({ copy, json }: ReportApi) {
  const [raw, setRaw] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <Button type="button" variant="outline" className="w-fit" onClick={async () => { const ok = await copy(); if (ok) { setRaw(null); toast.success("Отчёт дня скопирован"); } else setRaw(json()); }}>
        <Copy /> Скопировать отчёт дня
      </Button>
      {raw != null && <div className="grid gap-1.5 rounded-xl bg-muted/60 p-3">
        <p className="text-[13px] font-medium">Буфер недоступен — скопируйте вручную</p>
        <textarea readOnly value={raw} rows={6} aria-label="Отчёт дня" onClick={(e) => e.currentTarget.select()} onFocus={(e) => e.currentTarget.select()} className="w-full min-w-0 resize-y rounded-lg border border-border bg-background/70 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40" />
      </div>}
    </div>
  );
}

export function WhoList({ rows, cols }: { rows: WhoRow[]; cols?: boolean }) {
  return (
    <ul className={"grid gap-1 " + (cols ? "grid-cols-2 2xl:grid-cols-3" : "")} aria-label="Кто где">
      {rows.map((r) => <li key={r.id} className={"flex min-w-0 items-baseline gap-2 rounded-lg px-2 py-1 text-[13px] " + (r.vacancy ? "opacity-60" : "")}>
        <b className="shrink-0" title={r.role}>{r.name}</b><span className="min-w-0 truncate text-muted-foreground" title={`${r.room} · ${r.doing}`}>{r.room} · {r.doing}</span></li>)}
    </ul>
  );
}
