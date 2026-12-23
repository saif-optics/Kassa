---
paths:
  - "web/src/features/tasks/**"
---

## Задания и проблемы по точкам — вкладка «Задания», с 23.11.2026
- База: `public.tasks` (point, title, body, priority low/normal/high, due, assignee, status new/work/done, source owner/seller,
  created_by, done_at по триггеру) и `public.task_comments` (task_id, author_email, author_label, kind, body). RLS — прямой
  доступ только `is_admin()`; anon и public отрезаны. Ограниченные роли с правом `tasks` — только через RPC (security definer):
  `tasks_my_list()` (задания своей точки, сделанные старше 14 дней скрыты; email не отдаётся — метки «Владелец»/«Вы»,
  автор комментария «Сотрудник точки»), `tasks_comment(p_task, p_body)` (только своей точки), `tasks_problem(p_title, p_body)`
  (задание своей точки с source=seller). Общий лимит 20 записей в сутки на email, длины: заголовок 200, текст 4000, комментарий 2000.
- Создаёт, меняет статус и удаляет задания только owner/admin (пишет в таблицы напрямую). Продавец и кассир своей точки видят
  задания, комментируют и присылают «проблему/предложение». Гость не видит вкладку.
- С 28.11.2026 (миграция `20261128_15_tasks_scope_events.sql`): видимость задания — `scope` all / point / person («на всех», «на точку»,
  «на человека» — `assignee_email`), время `due_time`; события календаря — таблица `cal_events` (те же три вида видимости).
  Ограниченные роли читают только видимое им: RPC `tasks_visible(p_from, p_to)` и `cal_events_visible(p_from, p_to)`
  (`tasks_my_list` и `tasks_comment` — по той же видимости); задание точки видят только те, у кого доступ к этой точке.
- Код: `web/src/features/tasks/` (календарь, список, формы); SQL — `supabase/migrations/20261123_13_tasks.sql` и `20261128_15_…`;
  стресс-тест базы — `supabase/tests/stress_tasks.sql` (транзакция с rollback). Уведомления (Telegram) — отдельный шаг, по решению владельца.
