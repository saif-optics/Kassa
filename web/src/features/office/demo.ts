// Демо «Офиса» (?demo): синтетические строки таблицы office в памяти, без базы и сети.
// Три задачи: в Мастерской с двумя исполнителями, ждёт владельца 2 ч, закрыта с коммитом; 30 событий (одно — без задачи,
// одно — с разметкой в тексте, она должна показаться текстом); памятка; 5 уроков. Строки people нет; links — условные ссылки на claude.ai.
// Отправленное сообщение через 4 с «читает» демо-Fable (status ack). ?demo&officeEmpty — пустой офис.
import type { OfficeRow } from "./types";

const MIN = 60_000;
let rows: Map<string, OfficeRow> | null = null;
const subs = new Set<(r: OfficeRow) => void>();

const iso = (ms: number) => new Date(ms).toISOString();
function row(id: string, kind: OfficeRow["kind"], data: Record<string, unknown>, at: number): OfficeRow {
  const st = typeof data.status === "string" ? data.status : null;
  return { id, kind, run_id: kind === "run" ? id : typeof data.runId === "string" ? data.runId : null, from_who: typeof data.from === "string" ? data.from : null, status: st, data, created_at: iso(at), updated_at: iso(at) };
}

function seed(now: number): Map<string, OfficeRow> {
  const m = new Map<string, OfficeRow>(), put = (r: OfficeRow) => m.set(r.id, r);
  if (typeof location !== "undefined" && new URLSearchParams(location.search).has("officeEmpty")) return m;
  const R1 = "o_run_demo_1", R2 = "o_run_demo_2", R3 = "o_run_demo_3";
  put(row(R1, "run", { id: R1, title: "Подписи к плиткам раздела (демо)", kind: "код", stage: "dev", status: "active", createdAt: now - 95 * MIN, updatedAt: now - 3 * MIN, stageAt: now - 25 * MIN, loops: 1, files: ["web/src/a.ts", "web/src/b.tsx", "web/src/c.ts"], critic: { found: 4, note: "дыры в вводе" } }, now - 3 * MIN));
  put(row(R2, "run", { id: R2, title: "Как делить общую скидку по чеку (демо)", kind: "деньги", stage: "owner", status: "waiting_owner", createdAt: now - 3 * 60 * MIN, updatedAt: now - 120 * MIN, stageAt: now - 120 * MIN, council: { verdict: "нужен ваш выбор" } }, now - 120 * MIN));
  put(row(R3, "run", { id: R3, title: "Новая подпись раздела (демо)", kind: "код", stage: "archive", status: "done", createdAt: now - 6 * 60 * MIN, updatedAt: now - 70 * MIN, stageAt: now - 70 * MIN, loops: 2, critic: { found: 3 }, build: { tsc: "ok", build: "ok", parity: "ok", checks: "ok", shots: "ok" }, review: { rounds: 2, remarks: 3, verdict: "ok" }, commit: { sha: "a1b2c3d", branch: "main", main: true, pages: "ok" } }, now - 70 * MIN));
  // помощники: два исполнителя в Мастерской; закрытые — у R3
  put(row("o_helper_demo_1", "helper", { runId: R1, agent: "kassa-dev", model: "sonnet", effort: "medium", startedAt: now - 22 * MIN, status: "work", note: "правит подписи" }, now - 22 * MIN));
  put(row("o_helper_demo_2", "helper", { runId: R1, agent: "kassa-dev", model: "opus", effort: "high", startedAt: now - 11 * MIN, status: "work", note: "правит расчёт подписи" }, now - 11 * MIN));
  put(row("o_helper_demo_3", "helper", { runId: R3, agent: "kassa-dev", model: "sonnet", effort: "medium", startedAt: now - 5 * 60 * MIN, endedAt: now - 4 * 60 * MIN, status: "ok", note: "правка готова" }, now - 5 * 60 * MIN));
  put(row("o_helper_demo_4", "helper", { runId: R3, agent: "kassa-review", model: "opus", effort: "high", startedAt: now - 3 * 60 * MIN, endedAt: now - 2.5 * 60 * MIN, status: "ok", note: "замечаний нет" }, now - 3 * 60 * MIN));
  put(row("o_helper_demo_5", "helper", { runId: R1, agent: "kassa-critic", model: "sonnet", effort: "high", startedAt: now - 80 * MIN, endedAt: now - 70 * MIN, status: "ok", note: "4 дыры" }, now - 80 * MIN));
  // путь задач по этапам
  const path: [string, string[]][] = [[R1, ["inbox", "map", "critic", "scout", "dev"]], [R2, ["inbox", "council", "owner"]], [R3, ["inbox", "map", "dev", "build", "review", "dev", "review", "accept", "release", "archive"]]];
  for (const [rid, st] of path) st.forEach((s, i) => { const at = now - (st.length - i) * 9 * MIN; put(row(`o_step_demo_${rid.slice(-1)}_${i}`, "step", { runId: rid, n: i, stage: s, at, by: "fable", ok: true }, at)); });
  // 30 событий
  const T = ["Задача принята", "Совет собран", "Карта работ готова", "Критик нашёл дыры: 4", "Разведка: найден файл", "Исполнитель начал правку", "Сборка: типы ок", "Сверка не сошлась", "Ревью: 2 замечания", "Возврат в Мастерскую", "Приёмка пройдена", "Коммит в main"];
  const S = ["inbox", "council", "map", "critic", "scout", "dev", "build", "build", "review", "dev", "accept", "release"];
  const A = ["fable", "kassa-dev", "kassa-build", "kassa-review"];
  for (let i = 0; i < 28; i++) { const k = i % T.length, at = now - (30 - i) * 4 * MIN; put(row(`o_event_demo_${i}`, "event", { runId: [R1, R2, R3][i % 3], at, stage: S[k], agent: A[i % 4], text: T[k] }, at)); }
  put(row("o_event_demo_evil", "event", { runId: R1, at: now - 2 * MIN, stage: "dev", agent: "kassa-dev", text: "Правка <img src=x onerror=alert(1)> завершена" }, now - 2 * MIN));
  put(row("o_event_demo_orphan", "event", { runId: "o_run_gone", at: now + 3 * 60 * MIN, stage: "weirdstage", agent: "new-agent", text: "Событие без задачи, с неизвестной комнатой и временем из будущего" }, now - MIN));
  // памятка и уроки
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(now);
  put(row("memo", "state", { first3: ["Дописать подписи раздела", "Прогнать сверки", "Ответить по скидке"], questions: ["Как делить общую скидку?"], dontForget: ["Не выкладывать без команды"], doneToday: ["Новая подпись раздела"], journalDate: day, at: now - 20 * MIN }, now - 20 * MIN));
  put(row("links", "state", { bridge: "https://claude.ai/", session: "https://claude.ai/code" }, now - 600 * MIN)); // демонстрационные ссылки, не настоящие
  put(row("meta", "state", { schema: 1 }, now - 600 * MIN));
  const L: [string, string, string, string][] = [
    ["словарь", "«блю блок»", "Это Линзы Блок — одно название", "блю блок 2 шт → Линзы Блок"],
    ["правило", "дата расхода раньше 03.11", "Расход раньше 03.11 не из резерва", "резерв появился 03.11"],
    ["ошибка", "createdAt в будущем", "createdAt — реальное время, не в будущем", "ломалась «наличка на руках»"],
    ["закономерность", "лист без итога", "Сначала пересчитать строки, потом сверять итог", "итог листа = сумма строк"],
    ["правило", "фото листов", "Порядок фото: 1 — Премиум, 2 — Яшнабад", "если не сказано иначе"],
  ];
  L.forEach(([kind, trigger, rule, example], i) => put(row(`o_lesson_demo_${i}`, "lesson", { date: day, kind, trigger, rule, example, source: "дневник", uses: 5 - i }, now - (i + 1) * 60 * MIN)));
  // чат
  put(row("o_chat_demo_0", "chat", { cid: "o_chat_demo_0", from: "owner", text: "Подготовь правку подписей", at: now - 100 * MIN, status: "answered" }, now - 100 * MIN));
  put(row("o_chat_demo_1", "chat", { cid: "o_chat_demo_1", from: "fable", text: "Принято. Беру в работу, карту работ пришлю.", at: now - 98 * MIN, runId: R1 }, now - 98 * MIN));
  return m;
}

/** все демо-строки (создаются при первом обращении) */
export function demoRows(): OfficeRow[] { rows ??= seed(Date.now()); return [...rows.values()]; }
/** подписка на изменения демо-строк (как Realtime) */
export function demoSubscribe(cb: (r: OfficeRow) => void): () => void { subs.add(cb); return () => { subs.delete(cb); }; }
function emit(r: OfficeRow) { rows ??= seed(Date.now()); rows.set(r.id, r); subs.forEach((f) => f(r)); }
/** демо-отправка сообщения: строка queued, через 4 с демо-Fable ставит ack */
export function demoSend(id: string, data: Record<string, unknown>): OfficeRow {
  const now = Date.now(), r = row(id, "chat", data, now);
  emit(r);
  setTimeout(() => { const cur = rows?.get(id); if (cur && cur.status === "queued") emit({ ...cur, status: "ack", data: { ...cur.data, status: "ack" }, updated_at: iso(Date.now()) }); }, 4000);
  return r;
}
/** демо-фото: цветная заливка вместо signed URL */
export const demoPhoto = (path: string) => {
  let h = 0; for (const c of path) h = (h * 31 + c.charCodeAt(0)) | 0;
  const col = `hsl(${Math.abs(h) % 360} 55% 60%)`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="100%" height="100%" fill="${col}"/></svg>`)}`;
};
