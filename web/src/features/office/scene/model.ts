// Входные типы сцены «Офис» — свои, без зависимости от хука данных.
export type Stage = "inbox" | "owner" | "council" | "map" | "critic" | "scout" | "dev" | "analyst" | "build" | "stress" | "review" | "accept" | "release" | "archive";
export const STAGES: Stage[] = ["inbox", "owner", "council", "map", "critic", "scout", "dev", "analyst", "build", "stress", "review", "accept", "release", "archive"];

export type RoomId = "director" | "fable" | "council" | "qc" | "reception" | "workshop" | "lab" | "polygon" | "exit" | "archive" | "rest";
export type ModelId = "haiku" | "sonnet" | "opus" | "fable";

// этап конвейера → комната, где стоит фишка задачи
export const STAGE_ROOM: Record<Stage, RoomId> = {
  inbox: "fable", owner: "director", council: "council", map: "fable", critic: "qc", scout: "workshop", dev: "workshop",
  analyst: "workshop", build: "lab", stress: "polygon", review: "qc", accept: "fable", release: "exit", archive: "archive",
};

export interface ScenePerson {
  id: string; name: string; role: string;
  home: string;              // id места (map.ts PLACES)
  model?: ModelId;           // цвет каски в покое
  vacancy?: boolean;         // серый силуэт за пустым столом
  human?: boolean;           // владелец
  council?: boolean;         // советник
  agent?: string;            // имя помощника (kassa-dev…), если не задан personId у helper
  fixed?: boolean;           // не уходит в зону отдыха
  script?: boolean;          // не модель, а скрипт (Страж): без каски, на табличке «скрипт»
}
export interface SceneHelper { id: string; runId: string; personId?: string; agent: string; model: ModelId; status: "work" | "ok" | "fail"; startedAt: number; note?: string; stale?: boolean }
export interface SceneRun { id: string; title: string; stage: Stage; status: "active" | "waiting_owner" | "done" | "cancelled"; stageAt: number; verdict?: string }
export interface SceneBoard { queue?: number; commit?: string; pages?: string; lamps?: Partial<Record<"tsc" | "build" | "parity" | "checks" | "shots", "ok" | "fail">> }
export interface SceneState {
  people: ScenePerson[]; runs: SceneRun[]; helpers: SceneHelper[];
  waiting: { runId: string; title: string; sinceMs: number }[];  // sinceMs — время (epoch мс), с которого ждём; небольшое значение читается как длительность
  now: number; theme: "light" | "dark"; reduced: boolean; board?: SceneBoard;
}
export interface SceneHit { kind: "person" | "room" | "token"; id: string }

export const MODEL_COLOR: Record<ModelId, string> = { haiku: "#34c176", sonnet: "#3b82f6", opus: "#8b5cf6", fable: "#f5b80f" };
export const MODEL_LABEL: Record<ModelId, string> = { haiku: "Haiku 5.5", sonnet: "Sonnet 5.5", opus: "Opus 5.5", fable: "Fable 5.2" };

/** три строки таблички: имя / должность / модель (у вакансий «вакансия» и «—», у Стража «скрипт», у владельца «человек») */
export function plateLines(p: Pick<ScenePerson, "name" | "role" | "vacancy" | "human" | "script" | "council">, model?: ModelId): [string, string, string] {
  if (p.vacancy) return [p.name, "вакансия", "—"];
  const role = (p.council ? p.role.replace(/^совет:/, "советник:") : p.role).replace(/\s*\(вакансия\)/, "").toLowerCase();
  if (p.human) return [p.name, role, "человек"];
  if (p.script) return [p.name, role, "скрипт"];
  return [p.name, role, model ? MODEL_LABEL[model] : "—"];
}
export const HELPER_STALE_MS = 2 * 3600_000; // helper в work старше 2 ч — «завис»

const P = (id: string, name: string, role: string, home: string, o: Partial<ScenePerson> = {}): ScenePerson => ({ id, name, role, home, ...o });
export const DEFAULT_PEOPLE: ScenePerson[] = [
  P("fable", "Фейбл", "управляющая", "fable-desk", { model: "fable", fixed: true }),
  P("aziz", "Азиз", "Диспетчер", "recept-desk", { model: "fable", fixed: true }),
  P("malika", "Малика", "Писарь", "scribe-desk", { model: "fable", fixed: true }),
  P("kira", "Кира", "критик задания", "qc-critic", { model: "sonnet", agent: "kassa-critic" }),
  P("rustam", "Рустам", "ревьюер", "qc-review", { model: "sonnet", agent: "kassa-review" }),
  P("timur", "Тимур", "разведчик кода", "ws-scout", { model: "haiku", agent: "kassa-scout" }),
  P("nigora", "Нигора", "справочник базы", "ws-sql", { model: "haiku", agent: "kassa-sql" }),
  P("zhasur", "Жасур", "исполнитель", "ws-dev1", { model: "sonnet", agent: "kassa-dev" }),
  P("kamila", "Камила", "исполнитель", "ws-dev2", { model: "sonnet", agent: "kassa-dev" }),
  P("bobur", "Бобур", "аналитик", "ws-analyst", { model: "sonnet", agent: "kassa-analyst" }),
  P("sardor", "Сардор", "сборщик", "lab-build", { model: "haiku", agent: "kassa-build" }),
  P("guard", "Страж", "проверка перед выкладкой", "guard-post", { fixed: true, script: true }),
  P("c-dilshod", "Дилшод", "совет: деньги", "council-1", { model: "sonnet", council: true, fixed: true }),
  P("c-lola", "Лола", "совет: доступ", "council-2", { model: "sonnet", council: true, fixed: true }),
  P("c-umid", "Умид", "совет: кассир точки", "council-3", { model: "sonnet", council: true, fixed: true }),
  P("c-zarina", "Зарина", "совет: инженер", "council-4", { model: "sonnet", council: true, fixed: true }),
  P("c-otabek", "Отабек", "совет: выгода", "council-5", { model: "sonnet", council: true, fixed: true }),
  P("nilufar", "Нилуфар", "дизайнер снимков", "ws-vac", { model: "sonnet", agent: "kassa-design" }),
  P("sherzod", "Шерзод", "тестировщик", "poly-vac", { model: "sonnet", agent: "kassa-test" }),
  P("gulnora", "Гульнора", "бухгалтер листов", "arch-vac", { model: "sonnet", agent: "kassa-acct" }),
  P("owner", "Владелец", "хозяин сети", "dir-chair", { human: true, fixed: true }),
];
