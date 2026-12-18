// «Офис» (#office, только владелец): сцена-офис, чат с Fable и панели Диспетчер / Писарь / Лента / Легенда.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Segments } from "@/components/Segments";
import { Card } from "@/components/Card";
import { useReducedMotion } from "@/lib/motion";
import { useIsPhone, useMedia } from "@/lib/useMedia";
import { cn } from "@/lib/utils";
import { fableMood } from "./logic";
import { OfficeChat } from "./OfficeChat";
import { Dispatcher, Feed, Legend, Scribe, WhoList } from "./OfficePanels";
import { createScene, MODEL_COLOR, type SceneApi, type SceneHit } from "./scene";
import { ROOM_BY_ID } from "./scene/map";
import { peopleOf, toSceneState } from "./sceneAdapter";
import { useOffice } from "./useOffice";
import { dur, hm, roomName, stageRoom, whoIs } from "./view";

const LIVE: Record<string, string> = { realtime: "база: живые данные", poll: "база: опрос раз в 20 с", demo: "база: демо", connecting: "база: подключение…" };
const TABS_ALL = [{ key: "chat", label: "Чат" }, { key: "disp", label: "Диспетчер" }, { key: "scribe", label: "Писарь" }, { key: "feed", label: "Лента" }, { key: "who", label: "Кто где" }, { key: "legend", label: "Ключ" }];


function useDark() {
  const [d, setD] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const mo = new MutationObserver(() => setD(document.documentElement.classList.contains("dark")));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return d;
}

export function OfficePage() {
  const o = useOffice(), d = o.data, phone = useIsPhone(), wide = useMedia("(min-width: 1280px)"), reduced = !!useReducedMotion(), dark = useDark();
  const [now, setNow] = useState(() => Date.now()), [tab, setTab] = useState("chat"), [hit, setHit] = useState<SceneHit | null>(null);
  const TABS = phone ? TABS_ALL.filter((t) => t.key !== "who") : TABS_ALL;
  const [open, setOpen0] = useState<boolean | null>(() => { try { const v = localStorage.getItem("kassa-web.office.panel"); return v === "open" ? true : v === "min" ? false : null; } catch { return null; } }); // null — по ширине окна
  const setOpen = (v: boolean) => { setOpen0(v); try { localStorage.setItem("kassa-web.office.panel", v ? "open" : "min"); } catch { /* нет хранилища */ } };
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), scene = useRef<SceneApi | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const show = phone || (open ?? wide);
  const people = useMemo(() => peopleOf(d.state.people), [d.state.people]);
  const sst = useMemo(() => toSceneState(d, now, dark ? "dark" : "light", reduced), [d, now, dark, reduced]);
  const stRef = useRef(sst); stRef.current = sst;
  const noTable = o.error === "no_table";
  // сцена живёт, пока открыт раздел; при уходе rAF и наблюдатели снимаются
  useEffect(() => {
    if (!cv.current || !box.current || noTable) return;
    const s = createScene(cv.current, box.current); scene.current = s;
    s.onClick(setHit); s.update(stRef.current);
    return () => { s.destroy(); scene.current = null; };
  }, [noTable]);
  useEffect(() => { scene.current?.update(sst); }, [sst]);
  const mood = fableMood(d, now), who = useMemo(() => whoIs(d, people), [d, people]);
  const empty = !o.loading && !d.runs.length && !d.chat.length && !d.events.length;
  const rep = { copy: o.copyReport, json: o.reportJson };

  if (noTable) return <div className="grid min-h-60 place-items-center"><Card title="Офис" className="max-w-md"><p className="text-sm text-muted-foreground">Офис появится после обновления базы.</p></Card></div>;

  const info = hit && cardOf(hit, o, people, now);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm">
        <h1 className="text-base font-bold">Офис Кассы · <span className="num">{hm(now)}</span></h1>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[12px]">{LIVE[o.live]}</span>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[12px]", mood.mode === "work" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted")}>{mood.label}</span>
        {o.demo && <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[12px] font-medium text-amber-800 dark:text-amber-300">демо-данные</span>}
        {o.error === "offline" && <span className="text-[12px] text-destructive">нет связи, показаны последние данные</span>}
        {o.error === "denied" && <span className="text-[12px] text-destructive">нет доступа к данным офиса</span>}
        {o.error === "error" && <span className="text-[12px] text-destructive">ошибка загрузки, показаны последние данные</span>}
        {o.loading && <span className="text-[12px] text-muted-foreground">загрузка…</span>}
        {!phone && show && <button type="button" aria-label="Свернуть колонку" onClick={() => setOpen(false)} className="ml-auto inline-flex h-8 items-center gap-1 rounded-full px-3 text-[12px] hover:bg-muted">Свернуть чат<ChevronRight className="size-4" /></button>}
      </div>
      <div className={cn("min-w-0", phone ? "flex flex-col gap-3" : "relative")}>
        <div className="min-w-0">
          <div className="relative">
          <div className={cn("glass overflow-hidden rounded-3xl", phone ? "max-h-[55dvh]" : "h-[calc(100dvh-8.5rem)]", o.loading && "animate-pulse")}>
            <div ref={box} data-scroll-ok {...(phone ? {} : { "data-fit-h": "" })} aria-label="Сцена офиса"
              className={cn("overflow-x-auto overflow-y-hidden transition-[margin] duration-(--dur-base) ease-(--ease-out)", phone ? "max-h-[55dvh]" : "h-full", !phone && show && "mr-[352px]")}>
              <canvas ref={cv} role="img" aria-label="Офис: комнаты, помощники и задачи" />
            </div>
          </div>
          {empty && <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm font-medium text-muted-foreground">Напишите первую задачу</p>}
          {info && (
            <div className="absolute bottom-2 left-2 z-10 w-[min(22rem,calc(100%-1rem))]">
              <Card title={info.title} action={<button type="button" aria-label="Закрыть карточку" onClick={() => setHit(null)} className="grid size-8 place-items-center rounded-full hover:bg-muted max-sm:size-10"><X className="size-4" /></button>} className="shadow-xl">
                <p className="text-[13px] text-muted-foreground">{info.sub}</p>
                {info.lines.length > 0 && <ul className="grid gap-1 text-[13px]">{info.lines.map((l, i) => <li key={i} className="min-w-0 break-words">{l}</li>)}</ul>}
              </Card>
            </div>
          )}
          </div>
          {phone && <section className="glass mt-3 rounded-3xl p-3"><h2 className="mb-1 text-sm font-bold">Кто где</h2><WhoList rows={who} /></section>}
        </div>
        {!show ? (
          <button type="button" aria-label="Развернуть чат и панели" onClick={() => setOpen(true)} className="glass z-20 flex w-11 shrink-0 flex-col items-center gap-2 rounded-3xl py-3 text-sm font-semibold [writing-mode:vertical-rl] sm:absolute sm:top-2 sm:right-2"><ChevronLeft className="size-4" />Чат и панели</button>
        ) : (
          <aside className={cn("glass flex min-w-0 shrink-0 flex-col gap-2.5 rounded-3xl p-2", phone ? "w-full" : "absolute top-2 right-2 bottom-2 z-20 w-[340px] bg-background/65 shadow-xl backdrop-blur-xl")} aria-label="Чат и панели">
            <div className="flex items-center gap-2">
              <Segments items={TABS} value={tab} onChange={setTab} size="sm" dense aria-label="Панели" className="min-w-0 flex-1" />
            </div>
            <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "chat" && "overflow-y-auto pr-1", phone && tab === "chat" && "h-[28rem]")}>
              {tab === "chat" && <OfficeChat o={o} />}
              {tab === "disp" && <Dispatcher d={d} now={now} />}
              {tab === "scribe" && <Scribe d={d} />}
              {tab === "feed" && <Feed d={d} rep={rep} />}
              {tab === "who" && <WhoList rows={who} />}
              {tab === "legend" && <Legend rep={rep} />}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

// карточка по клику на сцене: персонаж, комната, фишка задачи
function cardOf(h: SceneHit, o: ReturnType<typeof useOffice>, people: ReturnType<typeof peopleOf>, now: number) {
  const d = o.data;
  if (h.kind === "person") {
    const p = people.find((x) => x.id === h.id); if (!p) return null;
    const row = whoIs(d, people).find((x) => x.id === p.id);
    const ev = p.agent ? d.events.filter((e) => e.agent === p.agent).slice(0, 5) : [];
    const model = p.model ? p.model : "—";
    return { title: p.name, sub: `${p.role} · модель: ${model}${p.vacancy ? "" : ` · ${row?.room ?? "—"}: ${row?.doing ?? "—"}`}`, lines: ev.map((e) => `${hm(e.at)} · ${e.text}`), color: p.model ? MODEL_COLOR[p.model] : undefined };
  }
  if (h.kind === "room") {
    const r = ROOM_BY_ID[h.id as keyof typeof ROOM_BY_ID]; if (!r) return null;
    const runs = d.runs.filter((x) => (x.status === "active" || x.status === "waiting_owner") && stageRoom(x.stage) === h.id);
    return { title: r.name, sub: runs.length ? `Задач здесь: ${runs.length}` : "Сейчас здесь нет задач", lines: runs.map((x) => `${x.title} · ${dur(now - x.stageAt)}`) };
  }
  const r = d.runs.find((x) => x.id === h.id); if (!r) return null;
  return { title: r.title, sub: `${roomName(stageRoom(r.stage))} · ${r.status === "waiting_owner" ? "ждёт вас" : r.status === "done" ? "закрыта" : "в работе"} · ${dur(now - r.stageAt)}`, lines: [r.council?.verdict, r.critic?.note, r.commit?.sha ? `коммит ${r.commit.sha.slice(0, 7)}` : ""].filter((x): x is string => !!x) };
}
