// Тестовые задания, события, комментарии, файлы и уведомления для ?demo (выдуманные). Хранятся в памяти: правки в демо видны до перезагрузки.
// Даты — от сегодняшнего дня (+N вперёд, −N назад), чтобы календарь всегда был «живой».
// Ответственный за задания C1 — «Продавец C1» (DEMO_SELLER): в ?demo&role=seller&point=C1 это вошедший (mine) — видны «Взял в работу» и «Сделано»;
// у владельца в демо он показан по имени.
// Файлы в демо — без хранилища: в карточке значок без ссылки.
// Проблемы с точки (source seller): новые без срока (t3 срочная, t9), в работе со сроком и ответственным (t4, t24 — у Продавца C1),
// ждёт проверки (t25), решённая (t26). Автор проблемы — created_by (в выдаче не-админу превращается в «Вы» / «Сотрудник точки»).
import type { Row } from "@/lib/source";
import type { CalEvent, Task, TaskComment, TaskFile } from "./logic";

const dd = (n: number) => new Date(Date.now() + 5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const ts = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600e3).toISOString();
export const DEMO_SELLER = "seller-c1@example.invalid";
const ME = DEMO_SELLER;

/** уведомление колокольчика (как строка my_notifications) */
export interface Note { id: string; kind: string; task_id: string | null; title: string; body: string; due_at: string; created_at: string; read_at: string | null }

let store: { tasks: Task[]; events: CalEvent[]; comments: TaskComment[]; files: TaskFile[]; notes: { admin: Note[]; staff: Note[] } } | null = null;
export function demoStore() {
  if (store) return store;
  const T = (id: string, p: Partial<Task> & Pick<Task, "title">, hours: number): Task => ({
    id, scope: "point", point: null, body: "", priority: "normal", due: null, due_time: null, assignee: null, assignee_email: null, status: "new", source: "owner", created_by: null, created_label: "Владелец",
    created_at: ts(hours), updated_at: ts(hours), done_at: null, urgent: false, ptype: null, verified_at: null, ...p,
    ...(p.source === "seller" ? { created_label: "Сотрудник точки" } : {}),
  });
  const ALL = { scope: "all" as const, point: null };
  const P = (point: string, email?: string, name?: string) => ({ scope: "point" as const, point, ...(email ? { assignee_email: email, assignee: name || null } : {}) });
  const U = (email: string, name: string) => ({ scope: "person" as const, point: null, assignee_email: email, assignee: name });
  const closed = (h: number) => ({ status: "closed" as const, done_at: ts(h + 3), verified_at: ts(h), updated_at: ts(h) });
  const sent = (h: number) => ({ status: "done" as const, done_at: ts(h), updated_at: ts(h) });
  const FAR = ["farrukh@example.invalid", "Фаррух Тошев"] as const, MAD = ["madina@example.invalid", "Мадина Саидова"] as const;
  const LOLA = ["lola@example.invalid", "Лола Алиева"] as const, BEH = ["behzod@example.invalid", "Бехзод Мирзаев"] as const, C1 = [ME, "Продавец C1"] as const;
  const tasks: Task[] = [
    T("t1", { ...P("Премиум", ...FAR), title: "Протереть витрины перед открытием", body: "Каждое утро: витрины с оправами и стекло у входа.", priority: "high", due: dd(-2), status: "work" }, 90),
    T("t2", { ...P("Премиум", ...MAD), title: "Пересчитать оправы на стенде у окна", body: "Сверить с остатком в Billz и написать расхождения в комментарии.", due: dd(3), due_time: "12:00" }, 30),
    T("t3", { ...P("Яшнабад"), title: "Не печатается чек на терминале", body: "С утра терминал просит бумагу, хотя рулон новый.", priority: "high", source: "seller", status: "new", ptype: "terminal", urgent: true, created_by: "kamila@example.invalid" }, 5),
    T("t4", { ...P("Яшнабад", ...LOLA), title: "Предложение: повесить ценники на солнцезащитные", body: "Клиенты часто спрашивают цену, а ценников нет.", priority: "low", source: "seller", status: "work", ptype: "goods", due: dd(2), created_by: "kamila@example.invalid" }, 50),
    T("t5", { ...P("Яшнабад", ...LOLA), title: "Заказать салфетки и растворы", due: dd(1) }, 20),
    T("t6", { ...P("Сергели", ...BEH), title: "Выкладка солнцезащитных", due: dd(0), due_time: "18:00", status: "new" }, 70),
    T("t7", { ...P("Сергели", ...BEH), title: "Заменить лампу над примерочной", due: dd(-4), ...closed(48) }, 120),
    T("t8", { ...P("C1", ...C1), title: "Отчёт по C1", body: "Остатки витрины и что закончилось.", due: dd(-2), status: "work" }, 40),
    T("t9", { ...P("C1"), title: "Нет ключа от шкафа с линзами", body: "Ключ остался у предыдущей смены.", source: "seller", status: "new", ptype: "place", created_by: ME }, 3),
    T("t10", { ...P("Премиум", ...MAD), title: "Обновить афишу акции", due: dd(-3), ...closed(24 * 3) }, 24 * 6),
    T("t11", { ...ALL, title: "Пересчёт кассы", body: "Пересчитать наличные и записать итог в «Кассу».", priority: "high", due: dd(0), due_time: "20:00", status: "new" }, 26),
    T("t12", { ...ALL, title: "Закрыть месяц", body: "Проверить расходы дня и отметить платежи.", due: dd(2), status: "new" }, 60),
    T("t13", { ...U(ME, "Продавец C1"), title: "Позвонить клиентам по заказам", body: "Сообщить, что заказы линз пришли.", due: dd(0), due_time: "19:00", status: "new" }, 8),
    T("t14", { ...U(...MAD), title: "Позвонить поставщику линз", due: dd(0), due_time: "15:00", status: "new" }, 8),
    T("t15", { ...U("kamila@example.invalid", "Камила Назарова"), title: "Фото новинок для Instagram", priority: "low", due: dd(-6), ...closed(24 * 5) }, 24 * 8),
    T("t16", { ...ALL, title: "Налог с оборота", priority: "high", due: dd(-12), ...closed(24 * 11) }, 24 * 15),
    T("t17", { ...ALL, title: "Сверка Billz", due: dd(-3), ...closed(24 * 2) }, 24 * 6),
    T("t18", { ...P("Яшнабад", ...LOLA), title: "Чистка витрин", due: dd(-5), ...closed(24 * 4) }, 24 * 8),
    T("t19", { ...P("Премиум", ...FAR), title: "Инвентаризация оправ", due: dd(5), status: "new" }, 24),
    T("t20", { ...U(...FAR), title: "Починить оправу клиента", priority: "high", due: dd(1), due_time: "11:00", status: "work" }, 12),
    T("t21", { ...P("C1", ...C1), title: "Выкладка новой коллекции на витрину", body: "Оправы новой коллекции — на центральную витрину, ценники снизу.", due: dd(0), due_time: "13:00", ...sent(2) }, 28),
    T("t22", { ...P("Премиум", ...MAD), title: "Фото витрины после уборки", due: dd(-1), ...sent(20) }, 50),
    T("t23", { ...P("C1", ...C1), title: "Проверить остатки линз", body: "Пересчитать линзы по видам, недостающие — в комментарий.", due: dd(1), due_time: "17:00", status: "new" }, 6),
    T("t24", { ...P("C1", ...C1), title: "Заедает дверь примерочной", body: "Дверь не закрывается до конца, клиенты жалуются.", source: "seller", status: "work", ptype: "place", due: dd(-1), created_by: ME }, 30),
    T("t25", { ...P("Премиум", ...FAR), title: "Касса: не сходится сдача за вчера", body: "Разница небольшая, пересчитали два раза.", source: "seller", ptype: "cash", due: dd(0), created_by: "madina@example.invalid", ...sent(3) }, 26),
    T("t26", { ...P("Сергели", ...BEH), title: "Не работает кондиционер", source: "seller", ptype: "place", urgent: true, priority: "high", due: dd(-3), created_by: "behzod@example.invalid", ...closed(24 * 2) }, 24 * 5),
  ];
  const E = (id: string, p: Partial<CalEvent> & Pick<CalEvent, "title" | "starts_on">): CalEvent => ({
    id, body: "", start_time: null, ends_on: null, end_time: null, all_day: false, scope: "all", point: null, assignee_email: null, kind: "other", ...p,
  });
  const events: CalEvent[] = [
    E("e1", { title: "Собрание", starts_on: dd(0), start_time: "18:00", kind: "meeting", body: "Итоги недели и планы." }),
    E("e2", { title: "Зарплата", starts_on: dd(2), all_day: true, kind: "salary" }),
    E("e3", { title: "Поставка Essilor", starts_on: dd(6), start_time: "11:00", kind: "delivery", scope: "point", point: "Премиум" }),
    E("e4", { title: "Обучение: линзы MiyoSmart", starts_on: dd(10), ends_on: dd(11), start_time: "10:00", end_time: "13:00", kind: "meeting" }),
    E("e5", { title: "Инвентаризация склада", starts_on: dd(-6), all_day: true, scope: "point", point: "Яшнабад" }),
    E("e6", { title: "День рождения Мадины", starts_on: dd(4), all_day: true, scope: "person", assignee_email: "madina@example.invalid" }),
  ];
  const C = (id: string, task_id: string, author_label: string, body: string, hours: number, kind: TaskComment["kind"] = "comment"): TaskComment =>
    ({ id, task_id, author_email: null, author_label, kind, body, created_at: ts(hours) });
  const comments: TaskComment[] = [
    C("c1", "t1", "Владелец", "Проверьте, пожалуйста, и отпишитесь, когда сделаете.", 80),
    C("c2", "t1", "Сотрудник точки", "Сделали сегодня утром, осталось стекло у входа.", 20),
    C("c3", "t3", "Сотрудник точки", "Терминал просит бумагу уже второй раз за неделю.", 4, "problem"),
    C("c4", "t4", "Владелец", "Хорошая идея, подготовим ценники на этой неделе.", 30),
    C("c5", "t8", "Сотрудник точки", "Отчёт отправил, фото витрины приложил.", 30, "done"),
    C("c6", "t8", "Владелец", "Нет остатков по солнцезащитным — добавьте и сдайте ещё раз.", 26, "return"),
    C("c7", "t21", "Сотрудник точки", "Выложили, ценники повесили. Фото витрины приложил.", 2, "done"),
    C("c8", "t22", "Сотрудник точки", "Убрали, фото до и после.", 20, "done"),
    C("c9", "t24", "Владелец", "Вызовите мастера, срок — до завтра.", 28),
    C("c10", "t25", "Сотрудник точки", "Нашли ошибку в записи, исправили. Фото листа приложил.", 3, "done"),
    C("c11", "t26", "Сотрудник точки", "Мастер почистил фильтры, работает.", 24 * 3, "done"),
  ];
  const F = (id: string, task_id: string, comment_id: string | null, name: string, size: number, hours: number, mime = "image/jpeg"): TaskFile =>
    ({ id, task_id, comment_id, path: "", name, size, mime, created_at: ts(hours) });
  const files: TaskFile[] = [
    F("f1", "t21", "c7", "витрина.jpg", 412_000, 2),
    F("f2", "t22", "c8", "до.jpg", 388_000, 20), F("f3", "t22", "c8", "после.jpg", 402_000, 20),
    F("f4", "t8", "c5", "витрина C1.jpg", 356_000, 30),
    F("f5", "t3", null, "терминал.jpg", 290_000, 5),
    F("f6", "t24", null, "дверь.jpg", 310_000, 30), F("f7", "t25", "c10", "лист.jpg", 280_000, 3), F("f8", "t26", "c11", "кондиционер.jpg", 330_000, 24 * 3),
  ];
  const N = (id: string, kind: string, task_id: string | null, title: string, body: string, hours: number, read = false): Note =>
    ({ id, kind, task_id, title, body, due_at: ts(hours), created_at: ts(hours), read_at: read ? ts(hours / 2) : null });
  const notes = {
    admin: [
      N("n1", "problem_urgent", "t3", "Не печатается чек на терминале", "Яшнабад · С утра терминал просит бумагу", 5),
      N("n2", "awaiting_check", "t21", "Выкладка новой коллекции на витрину", "C1 · Продавец C1", 2),
      N("n3", "awaiting_check", null, "Ждут проверки: 2", "Фото витрины после уборки · Премиум\nВыкладка новой коллекции на витрину · C1", 1),
      N("n4", "overdue", null, "Просрочено заданий: 2", "Протереть витрины перед открытием · Премиум\nОтчёт по C1 · C1", 1),
      N("n5", "problem_new", "t9", "Нет ключа от шкафа с линзами", "C1", 3, true),
    ],
    staff: [
      N("s1", "assigned", "t23", "Проверить остатки линз", "срок " + dd(1).slice(8, 10) + "." + dd(1).slice(5, 7) + " 17:00 · C1", 6),
      N("s2", "due_today", "t13", "Позвонить клиентам по заказам", "срок сегодня 19:00", 1),
      N("s3", "returned", "t8", "Отчёт по C1", "Нет остатков по солнцезащитным — добавьте и сдайте ещё раз.", 26),
      N("s4", "verified", "t7", "Заменить лампу над примерочной", "Принято", 48, true),
    ],
  };
  return (store = { tasks, events, comments, files, notes });
}

/** памятка «Что делать» по типам проблем (в базе — settings/problem_types; по умолчанию пустая, здесь пример) */
export function demoExtra(): Row[] {
  return [{ col: "settings", id: "problem_types", data: { types: [
    { key: "cash", name: "Касса", hint: "Пересчитайте наличные, запишите сумму в «Кассу» и сфотографируйте лист." },
    { key: "terminal", name: "Терминал", hint: "Перезагрузите терминал. Не помогло — примите оплату по QR и позвоните в банк по номеру на наклейке." },
    { key: "goods", name: "Товар", hint: "Сфотографируйте товар и ценник, отложите его с витрины." },
    { key: "client", name: "Клиент", hint: "" }, { key: "place", name: "Помещение", hint: "" }, { key: "other", name: "Другое", hint: "" },
  ] } }];
}
