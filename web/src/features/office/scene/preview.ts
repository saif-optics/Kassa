// Демо-состояние сцены без данных из базы (для снимков и этапа 2б).
import { DEFAULT_PEOPLE, type SceneState } from "./model";

export function demoSceneState(now: number, theme: "light" | "dark" = "light", reduced = false): SceneState {
  return {
    people: DEFAULT_PEOPLE, now, theme, reduced,
    runs: [
      { id: "r1", title: "Лист за день", stage: "dev", status: "active", stageAt: now - 25 * 60000 },
      { id: "r2", title: "Правка отчёта", stage: "owner", status: "waiting_owner", stageAt: now - 2 * 3600000 },
      { id: "r3", title: "Разбор месяца", stage: "council", status: "active", stageAt: now - 5 * 60000, verdict: "делаем" },
    ],
    helpers: [
      { id: "h1", runId: "r1", agent: "kassa-dev", model: "sonnet", status: "work", startedAt: now - 20 * 60000 },
      { id: "h2", runId: "r1", agent: "kassa-dev", model: "opus", status: "work", startedAt: now - 12 * 60000 },
    ],
    waiting: [{ runId: "r2", title: "Правка отчёта", sinceMs: now - 2 * 3600000 }],
    board: { queue: 3, commit: "a1b2c3d", pages: "ok", lamps: { tsc: "ok", build: "ok" } },
  };
}
