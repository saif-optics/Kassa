// Проверка фильтров «Заданий» (точка, исполнитель) и порядка «свои первыми» на выдуманных данных.
// Запуск: npm run tasks-filter-check (в выкладку не входит).
import { dayList, passFilter, type Filt, type Scoped } from "../src/features/tasks/calendar";
import type { CalEvent, Task } from "../src/features/tasks/logic";

let fail = 0, total = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  total++;
  if (JSON.stringify(got) !== JSON.stringify(want)) { fail++; console.log("ОШИБКА", name, "получено", JSON.stringify(got), "ждали", JSON.stringify(want)); }
};

const users = [
  { email: "admin@example.invalid", point: null },
  { email: "seller@example.invalid", point: "Премиум" },
  { email: "other@example.invalid", point: "Яшнабад" },
];
const person = (email: string): Scoped => ({ scope: "person", point: null, assignee_email: email });
const atPoint = (point: string, email?: string): Scoped => ({ scope: "point", point, assignee_email: email || null });
const all: Scoped = { scope: "all", point: null };
const run = (s: Scoped, point = "all", user = "all") => passFilter(s, { point, user } as Filt, users);

eq("личное без точки: все точки", run(person("admin@example.invalid")), true);
eq("личное без точки: Премиум", run(person("admin@example.invalid"), "Премиум"), true);
eq("личное без точки: Яшнабад", run(person("ADMIN@example.invalid"), "Яшнабад"), true);
eq("личное продавца: своя точка", run(person("seller@example.invalid"), "Премиум"), true);
eq("личное продавца: чужая точка", run(person("seller@example.invalid"), "Яшнабад"), false);
eq("задание точки: своя", run(atPoint("Премиум"), "Премиум"), true);
eq("задание точки: чужая", run(atPoint("Премиум"), "Яшнабад"), false);
eq("на всех при точке", run(all, "Яшнабад"), true);
eq("исполнитель: ответственный по заданию точки", run(atPoint("Премиум", "admin@example.invalid"), "all", "admin@example.invalid"), true);
eq("исполнитель и точка задания", run(atPoint("Премиум", "admin@example.invalid"), "Премиум", "admin@example.invalid"), true);
eq("исполнитель и чужая точка", run(atPoint("Премиум", "admin@example.invalid"), "Яшнабад", "admin@example.invalid"), false);
eq("исполнитель: чужое задание точки без него", run(atPoint("Яшнабад"), "all", "seller@example.invalid"), false);
eq("исполнитель: задание своей точки", run(atPoint("Премиум"), "all", "seller@example.invalid"), true);
eq("исполнитель: на всех", run(all, "all", "admin@example.invalid"), true);
eq("исполнитель: чужое личное", run(person("seller@example.invalid"), "all", "admin@example.invalid"), false);
eq("исполнитель не в списке", run(person("gone@example.invalid"), "all", "gone@example.invalid"), false);
eq("ответственный не в списке: все точки", run(person("gone@example.invalid")), true);
eq("ответственный не в списке: личное при точке", run(person("gone@example.invalid"), "Премиум"), false);
eq("ответственный не в списке: задание точки, своя", run(atPoint("Премиум", "gone@example.invalid"), "Премиум"), true);
eq("ответственный не в списке: задание точки, чужая", run(atPoint("Премиум", "gone@example.invalid"), "Яшнабад"), false);
// события календаря идут через тот же фильтр
eq("событие на всех", run(all, "Премиум"), true);
eq("событие точки: чужая", run(atPoint("Яшнабад"), "Премиум"), false);
eq("событие владельца без точки", run(person("admin@example.invalid"), "Премиум"), true);
eq("событие человека: чужая точка", run(person("other@example.invalid"), "Премиум"), false);

const today = "2030-01-10";
const T = (id: string, due: string, p: Partial<Task> = {}): Task => ({ id, scope: "point", point: "Премиум", title: id, body: "", priority: "normal", due, assignee: null, status: "new", source: "owner", created_at: "", updated_at: "", done_at: null, ...p });
const tasks = [T("а-чужое-просрочено", "2030-01-08"), T("б-чужое-сегодня", today), T("в-моё-сегодня", today, { mine: true }), T("г-моё-просрочено", "2030-01-07", { mine: true }), T("д-моё-принято", today, { mine: true, status: "closed" }), T("е-чужое-сегодня", today)];
const ev: CalEvent = { id: "e", title: "событие", body: "", starts_on: today, start_time: null, ends_on: null, end_time: null, all_day: true, scope: "all", point: null, kind: null };
eq("панель дня: свои первыми, принятое своё не поднимается, события в конце", dayList(tasks, [ev], today, today).map((x) => x.title),
  ["г-моё-просрочено", "в-моё-сегодня", "а-чужое-просрочено", "б-чужое-сегодня", "е-чужое-сегодня", "д-моё-принято", "событие"]);

console.log(fail ? `tasks-filter-check: ошибок ${fail} из ${total}` : `tasks-filter-check: всё сходится (${total})`);
process.exit(fail ? 1 : 0);
