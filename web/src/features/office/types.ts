// «Офис» — контракт строк таблицы public.office (миграция supabase/migrations/20261218_02_office.sql).
// Все времена в data — epoch мс; created_at/updated_at — колонки базы (ISO). Пишет Fable (service role), сайт — только свой чат.
// Значения из базы недоверенные: перед показом приводить через norm* ниже (строки обрезаны, числа конечные, время не из будущего).

export const KINDS = ["run", "step", "helper", "event", "chat", "state", "lesson"] as const;
export type Kind = (typeof KINDS)[number];

/** этапы конвейера Fable (13 комнат + owner — «ждёт владельца») */
export const STAGES = ["inbox", "owner", "council", "map", "critic", "scout", "dev", "analyst", "build", "stress", "review", "accept", "release", "archive"] as const;
export type Stage = (typeof STAGES)[number];
export const isStage = (s: unknown): s is Stage => typeof s === "string" && (STAGES as readonly string[]).includes(s);

export const MODELS = ["haiku", "sonnet", "opus", "fable"] as const;
export type Model = (typeof MODELS)[number];
export const isModel = (s: unknown): s is Model => typeof s === "string" && (MODELS as readonly string[]).includes(s);

export type RunKind = "лист" | "код" | "вопрос" | "деньги" | "разбор";
export type RunStatus = "active" | "waiting_owner" | "done" | "cancelled";
export type Check = "ok" | "fail" | "run" | null;

/** строка таблицы как есть */
export interface OfficeRow {
  id: string;
  kind: Kind;
  run_id: string | null;
  from_who: string | null;
  status: string | null;
  data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface Run {
  id: string;
  title: string;
  kind: RunKind | string;
  stage: Stage | string; // неизвестный этап — строка как есть (сцена ставит фишку в коридор)
  status: RunStatus | string;
  createdAt: number;
  updatedAt: number;
  stageAt: number;
  loops?: number;
  files?: string[];
  critic?: { found?: number; note?: string };
  council?: { verdict?: string };
  build?: { tsc?: Check; build?: Check; parity?: Check; checks?: Check; shots?: Check };
  review?: { rounds?: number; remarks?: number; verdict?: string };
  commit?: { sha?: string; branch?: string; main?: boolean; pages?: string };
}

export interface Step { id: string; runId: string | null; n: number; stage: string; at: number; by: string; ok: boolean }

export type HelperStatus = "work" | "ok" | "fail";
export interface Helper {
  id: string;
  runId: string | null;
  agent: string;
  model: Model | null;
  effort: string;
  startedAt: number;
  endedAt: number | null;
  status: HelperStatus | string;
  note: string;
  /** work дольше 2 ч — «завис»: сцена рисует серым и не считает активным */
  stale: boolean;
}

export interface OfficeEvent { id: string; runId: string | null; at: number; stage: string; agent: string; text: string }

export type ChatFrom = "owner" | "fable";
export type ChatStatus = "queued" | "ack" | "answered";
export interface ChatAsset { path: string; name: string }
export interface ChatMsg {
  id: string;
  cid: string;
  from: ChatFrom;
  text: string;
  at: number;
  runId: string | null;
  status: ChatStatus | null;
  assets: ChatAsset[];
  /** своё сообщение ещё не дошло до базы (оптимистичная строка) */
  pending?: boolean;
}

export interface Memo { first3: string[]; questions: string[]; dontForget: string[]; doneToday: string[]; journalDate: string; at: number }
export interface Person { id: string; name: string; role?: string; room?: string; model?: Model | null; agent?: string; vacancy?: boolean }
/** ссылки кнопок «Срочно к Fable» / «Открыть сессию» и минуты часа проверки очереди — только из базы */
export interface Links { bridge?: string; session?: string; schedule?: number[] }

export type LessonKind = "словарь" | "правило" | "ошибка" | "закономерность";
export interface Lesson { id: string; date: string; kind: LessonKind | string; trigger: string; rule: string; example: string; source: string; uses: number }

export interface OfficeState {
  memo: Memo | null;
  people: Person[] | null;
  links: Links | null;
  meta: { schema?: number } | null;
  /** остальные строки state по id — как есть */
  other: Record<string, Record<string, unknown>>;
}

/** ошибка загрузки: нет таблицы (база не обновлена), нет связи, нет доступа, прочее */
export type OfficeError = "no_table" | "offline" | "denied" | "error" | null;
/** как приходят обновления: живые (Realtime), опрос раз в 20 с, демо */
export type OfficeLive = "realtime" | "poll" | "demo" | "connecting";

export interface OfficeData {
  runs: Run[];
  steps: Step[];
  helpers: Helper[];
  events: OfficeEvent[];
  chat: ChatMsg[];
  state: OfficeState;
  lessons: Lesson[];
}
