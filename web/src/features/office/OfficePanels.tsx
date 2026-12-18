// «Офис»: панели Диспетчер / Писарь / Лента / Легенда и список «кто где».
import { useState } from "react";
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

export function Dispatcher({ d, now }: { d: OfficeData; now: number }) {
  const wait = d.runs.filter((r) => r.status === "waiting_owner");
  const work = d.runs.filter((r) => r.status === "active");
  const today = dayOf(now), done = d.runs.filter((r) => r.status === "done" && dayOf(r.updatedAt) === today);
  const helpersOf = (id: string) => d.helpers.filter((h) => h.runId === id && h.status === "work" && !h.stale);
  return (
    <div className="grid gap-2">
      <H>Ждём вас</H>
      {wait.length ? <ul className="grid gap-1.5">{wait.map((r) => <Li key={r.id}><b>{r.title}</b><div className="num text-[13px] text-amber-600 dark:text-amber-400">ждёт {dur(now - r.stageAt)}{r.council?.verdict ? ` · ${r.council.verdict}` : ""}</div></Li>)}</ul> : <Empty>Ничего не ждёт вас</Empty>}
      <H>В работе</H>
      {work.length ? <ul className="grid gap-1.5">{work.map((r) => <Li key={r.id}><b>{r.title}</b>
        <div className="text-[13px] text-muted-foreground">{roomName(stageRoom(r.stage))} · <span className="num">{dur(now - r.stageAt)}</span>{helpersOf(r.id).length ? ` · ${helpersOf(r.id).map((h) => `${h.agent.replace("kassa-", "")}${h.model ? ` (${h.model})` : ""}`).join(", ")}` : ""}</div></Li>)}</ul> : <Empty>Сейчас задач в работе нет</Empty>}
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
  const day = dayOf(Date.now()), ev = d.events.filter((e) => dayOf(e.at) === day).slice(0, 200);
  return (
    <div className="grid gap-2">
      <ReportBtn {...rep} />
      {ev.length ? <ul className="grid gap-1">{ev.map((e) => <li key={e.id} className="flex min-w-0 gap-2 rounded-lg px-2 py-1 text-[13px] hover:bg-muted/50">
        <span className="num shrink-0 text-muted-foreground">{hm(e.at)}</span>
        <span className="min-w-0 break-words"><span className="text-muted-foreground">{roomName(stageRoom(e.stage))}{e.agent ? ` · ${e.agent}` : ""} · </span>{e.text}</span></li>)}</ul> : <Empty>Сегодня событий нет</Empty>}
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
      {raw != null && <pre className="max-h-64 min-w-0 overflow-auto rounded-xl bg-muted/60 p-3 text-[12px] whitespace-pre-wrap break-all" data-scroll-ok>{raw}</pre>}
    </div>
  );
}

export function WhoList({ rows, cols }: { rows: WhoRow[]; cols?: boolean }) {
  return (
    <ul className={"grid gap-1 " + (cols ? "grid-cols-2 2xl:grid-cols-3" : "")} aria-label="Кто где">
      {rows.map((r) => <li key={r.id} className={"flex min-w-0 items-baseline gap-2 rounded-lg px-2 py-1 text-[13px] " + (r.vacancy ? "opacity-60" : "")}>
        <b className="shrink-0">{r.name}</b><span className="min-w-0 truncate text-muted-foreground">{r.room} · {r.doing}</span></li>)}
    </ul>
  );
}
