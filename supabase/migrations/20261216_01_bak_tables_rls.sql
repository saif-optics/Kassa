-- 16.12.2026. Копии таблиц заданий от 08.12 (tasks_bak_20261208, task_comments_bak_20261208) были созданы через
-- create table as и остались без RLS и с правами anon/authenticated — письмо Supabase «Table publicly accessible» от 12.12.
-- Закрываем: RLS включён без политик (читает только service role), права у anon и authenticated сняты.
-- Сами копии удаляются отдельно по решению владельца.
alter table public.tasks_bak_20261208 enable row level security;
alter table public.task_comments_bak_20261208 enable row level security;
revoke all on table public.tasks_bak_20261208 from anon, authenticated, public;
revoke all on table public.task_comments_bak_20261208 from anon, authenticated, public;
-- is_owner() без входа не нужна
revoke execute on function public.is_owner() from anon, public;
