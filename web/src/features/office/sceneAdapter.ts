// «Офис»: данные раздела → состояние сцены (сцена своих типов не знает про хук и базу).
import { DEFAULT_PEOPLE, STAGES as SCENE_STAGES, type ModelId, type SceneHelper, type SceneRun, type ScenePerson, type SceneState, type Stage } from "./scene";
import type { OfficeData, Person } from "./types";

const EXEC = ["zhasur", "kamila"]; // исполнители: помощник kassa-dev садится за свободный стол
const isStage = (s: string): s is Stage => (SCENE_STAGES as string[]).includes(s);

/** вшитый список людей; state/people из базы переопределяет поля (имя, роль, модель, вакансия) по совпадению id */
export function peopleOf(list: Person[] | null): ScenePerson[] {
  if (!list?.length) return DEFAULT_PEOPLE;
  const by = new Map(list.map((p) => [p.id, p]));
  const out = DEFAULT_PEOPLE.map((d) => { const o = by.get(d.id); return o ? { ...d, name: o.name || d.name, role: o.role || d.role, model: (o.model as ModelId | null) || d.model, vacancy: o.vacancy ?? d.vacancy, agent: o.agent || d.agent } : d; });
  return out;
}

export function toSceneState(d: OfficeData, now: number, theme: "light" | "dark", reduced: boolean): SceneState {
  const people = peopleOf(d.state.people);
  const runs: SceneRun[] = d.runs.map((r) => ({
    id: r.id, title: r.title, stage: isStage(r.stage) ? r.stage : "inbox",
    status: r.status === "waiting_owner" || r.status === "done" || r.status === "cancelled" ? r.status : "active",
    stageAt: r.stageAt, verdict: r.council?.verdict,
  }));
  const open = new Set(d.runs.filter((r) => r.status === "active" || r.status === "waiting_owner").map((r) => r.id));
  const taken = new Set<string>();
  const helpers: SceneHelper[] = d.helpers.filter((h) => h.runId).slice().sort((a, b) => a.startedAt - b.startedAt).map((h) => {
    let personId: string | undefined;
    if (h.agent === "kassa-dev" && h.status === "work" && !h.stale) { personId = EXEC.find((e) => !taken.has(e)); if (personId) taken.add(personId); }
    return { id: h.id, runId: h.runId as string, personId, agent: h.agent, model: (h.model || "sonnet") as ModelId, status: (h.status === "ok" || h.status === "fail" ? h.status : "work") as SceneHelper["status"], startedAt: h.startedAt, note: h.note || undefined, stale: h.stale || undefined };
  }).filter((h) => open.has(h.runId) || h.status !== "work");
  const waiting = d.runs.filter((r) => r.status === "waiting_owner").map((r) => ({ runId: r.id, title: r.title, sinceMs: r.stageAt }));
  const last = d.runs.filter((r) => r.build).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const lamp = (v: unknown) => (v === "ok" || v === "fail" ? v : undefined);
  const lastCommit = d.runs.filter((r) => r.commit?.sha).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return {
    people, runs, helpers, waiting, now, theme, reduced,
    board: {
      queue: d.runs.filter((r) => r.status === "active" || r.status === "waiting_owner").length,
      commit: lastCommit?.commit?.sha, pages: lastCommit?.commit?.pages,
      lamps: last?.build ? { tsc: lamp(last.build.tsc), build: lamp(last.build.build), parity: lamp(last.build.parity), checks: lamp(last.build.checks), shots: lamp(last.build.shots) } : undefined,
    },
  };
}
