-- Задания v2 (решения владельца 07.12.2026): срок и ответственный обязательны, сдача с доказательством (фото/скриншот),
-- приёмка владельцем/админом (статус closed), очередь напоминаний, проблемы с точки — тип, срочность, фото, памятка.
-- НЕ ПРИМЕНЯТЬ без проверки: применяет главная сессия. Откат — закомментирован в конце файла.
--
-- Что внутри:
--  1. tasks: статус closed, ptype/urgent/verified_by/verified_at; обязательные срок, ответственный и вид «точка/человек»
--     для новых заданий владельца (created_at >= 2026-12-08 00:00 Ташкент; старые строки не трогаются);
--     старые «Сделано» переводятся в «Принято» (verified_at = done_at) — по старым правилам они уже были закрыты владельцем.
--  2. task_comments.kind: + done (сдача), return (возврат в работу).
--  3. task_files (файлы-доказательства), task_files_trash (пути файлов удалённых заданий — к ручной очистке),
--     notify_queue (очередь напоминаний), notify_runs (отметка «сводка за день собрана»).
--  4. Хранилище: bucket task-files (private, 5 МБ, png/jpeg/webp/pdf) и политики storage.objects.
--  5. RPC: tasks_take, tasks_finish, tasks_verify, tasks_attach, tasks_problem2 (+ старая tasks_problem — обёртка),
--     tasks_create_batch, my_notifications, notify_read, notify_build (cron); tasks_visible/tasks_comment — новые версии.
--  6. Памятка по типам проблем: docs settings/problem_types {types:[{key,name,hint}]}, ограниченной роли — через role_docs.
--  7. pg_cron: tasks_notify ежедневно в 04:00 UTC (09:00 Ташкент).
--
-- «Сегодня» везде — по Ташкенту. Почты в выдаче не-админу не отдаются (как раньше).

-- ===== 1. tasks =====
alter table public.tasks add column if not exists ptype text;
alter table public.tasks add column if not exists urgent boolean not null default false;
alter table public.tasks add column if not exists verified_by text;
alter table public.tasks add column if not exists verified_at timestamptz;

alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check check (status in ('new', 'work', 'done', 'closed'));
alter table public.tasks drop constraint if exists tasks_ptype_chk;
alter table public.tasks add constraint tasks_ptype_chk check (ptype is null or ptype in ('cash', 'terminal', 'goods', 'client', 'place', 'other'));
alter table public.tasks drop constraint if exists tasks_verified_by_chk;
alter table public.tasks add constraint tasks_verified_by_chk check (verified_by is null or length(verified_by) <= 200);

-- created_at: пустых быть не должно; если есть — ставим время до границы (это старые строки), потом not null
update public.tasks set created_at = least(coalesce(updated_at, done_at, now()), timestamptz '2026-12-08 00:00+05' - interval '1 second')
  where created_at is null;
alter table public.tasks alter column created_at set not null;

-- Метки времени: updated_at всегда; created_at не меняется после вставки; done_at — при переходе в «Сделано»,
-- сохраняется при done → closed, обнуляется при возврате в new/work; verified_at/by — при переходе в closed,
-- не меняются, пока задание принято, обнуляются при выходе из closed.
-- Запрос с сайта (есть вход: auth.uid() или роль authenticated/anon в jwt): created_at и verified_at/by ставит только база —
-- прошлой датой не обойти обязательные поля, чужое имя в «кем принято» не вписать. Без входа (миграция, SQL Editor,
-- стресс-тест до входа) — значения из запроса сохраняются: так переводятся старые строки.
create or replace function public.tasks_touch()
returns trigger language plpgsql set search_path = '' as $$
declare cli boolean := auth.uid() is not null or coalesce(auth.jwt()->>'role', '') in ('authenticated', 'anon');
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := case when cli then now() else coalesce(new.created_at, now()) end;
  else
    new.created_at := old.created_at;
  end if;
  if new.status = 'done' then
    if tg_op = 'INSERT' or old.status is distinct from 'done' then new.done_at := now(); end if;
  elsif new.status = 'closed' then
    new.done_at := coalesce(new.done_at, now());
  else
    new.done_at := null;
  end if;
  if new.status = 'closed' then
    if tg_op = 'INSERT' or old.status is distinct from 'closed' then
      if cli then
        new.verified_at := now();
        new.verified_by := nullif(lower(coalesce(auth.jwt()->>'email', '')), '');
      else
        new.verified_at := coalesce(new.verified_at, now());
        new.verified_by := coalesce(new.verified_by, nullif(lower(coalesce(auth.jwt()->>'email', '')), ''));
      end if;
    elsif cli then
      new.verified_at := old.verified_at;
      new.verified_by := old.verified_by;
    end if;
  else
    new.verified_at := null;
    new.verified_by := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_touch_trg on public.tasks;
create trigger tasks_touch_trg before insert or update on public.tasks
  for each row execute function public.tasks_touch();

-- (новая версия триггера уже стоит: done_at сохраняется, verified_at ставится)
-- старые «Сделано» = закрыто владельцем по прежним правилам → «Принято» (до создания триггера уведомлений: без строк очереди).
-- verified_at = done_at, поэтому скрываются через те же 14 дней, что и раньше.
update public.tasks set status = 'closed', verified_at = coalesce(done_at, updated_at, now()) where status = 'done';

-- обязательные поля новых заданий (имена ограничений сайт переводит в «Укажите срок» / «Укажите ответственного»).
-- not valid: строки, созданные 08.12 до применения миграции старым сайтом, не мешают применению; новые вставки и правки проверяются.
alter table public.tasks drop constraint if exists tasks_due_required_chk;
alter table public.tasks add constraint tasks_due_required_chk check (
  created_at < timestamptz '2026-12-08 00:00+05' or source <> 'owner' or due is not null) not valid;
alter table public.tasks drop constraint if exists tasks_assignee_required_chk;
alter table public.tasks add constraint tasks_assignee_required_chk check (
  created_at < timestamptz '2026-12-08 00:00+05' or source <> 'owner' or assignee_email is not null) not valid;
alter table public.tasks drop constraint if exists tasks_scope_new_chk;
alter table public.tasks add constraint tasks_scope_new_chk check (
  created_at < timestamptz '2026-12-08 00:00+05'
  or (source = 'owner' and scope in ('point', 'person'))
  or (source = 'seller' and scope = 'point')) not valid;
alter table public.tasks drop constraint if exists tasks_closed_verified_chk;
alter table public.tasks add constraint tasks_closed_verified_chk check (status <> 'closed' or verified_at is not null);

create index if not exists tasks_status_due_idx on public.tasks (status, due);

-- ===== 2. task_comments.kind =====
alter table public.task_comments drop constraint if exists task_comments_kind_check;
alter table public.task_comments add constraint task_comments_kind_check check (kind in ('comment', 'problem', 'done', 'return'));

-- ===== 3. Таблицы: файлы, корзина файлов, очередь, отметка сводки =====
create table if not exists public.task_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  comment_id uuid references public.task_comments(id) on delete set null,
  path text not null unique check (length(path) <= 200),
  name text not null check (length(name) between 1 and 200),
  size bigint not null check (size between 0 and 5242880),
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  author_email text check (author_email is null or length(author_email) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists task_files_task_idx on public.task_files (task_id);

-- пути файлов удалённых заданий: объекты в хранилище остаются (SQL их не удаляет), чистить вручную по этому списку
create table if not exists public.task_files_trash (
  path text primary key,
  created_at timestamptz not null default now()
);

create table if not exists public.notify_queue (
  id uuid primary key default gen_random_uuid(),
  to_email text not null check (to_email = lower(to_email) and length(to_email) between 3 and 200),
  kind text not null check (kind in ('assigned', 'due_tomorrow', 'due_today', 'overdue', 'awaiting_check', 'verified', 'returned', 'problem_urgent', 'problem_new')),
  task_id uuid references public.tasks(id) on delete cascade,
  title text not null default '' check (length(title) <= 300),
  body text not null default '' check (length(body) <= 4000),
  due_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  sent_at timestamptz
);
-- напоминания по расписанию (notify_build: срок завтра/сегодня/просрочено и сводки без задания) — одна строка
-- на человека, вид, задание (или сводку) и день по Ташкенту; события (назначено, сдано, возвращено, принято, проблема)
-- индекс не ограничивает: повторная сдача или возврат в тот же день — новая строка.
-- Предикат индекса повторён дословно в on conflict (…) where … у notify_build — иначе Postgres не найдёт индекс.
drop index if exists public.notify_queue_uniq;
create unique index notify_queue_uniq on public.notify_queue
  (to_email, kind, coalesce(task_id, '00000000-0000-0000-0000-000000000000'::uuid), ((due_at at time zone 'Asia/Tashkent')::date))
  where task_id is null or kind in ('due_tomorrow', 'due_today', 'overdue');
create index if not exists notify_queue_to_idx on public.notify_queue (to_email, due_at desc);

create table if not exists public.notify_runs (
  day date primary key,
  at timestamptz not null default now()
);

-- RLS: прямой доступ только админу (как tasks); корзина и отметки — только через функции
alter table public.task_files enable row level security;
alter table public.notify_queue enable row level security;
alter table public.task_files_trash enable row level security;
alter table public.notify_runs enable row level security;
do $$
declare t text; c text;
begin
  foreach t in array array['task_files', 'notify_queue'] loop
    foreach c in array array['select', 'insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_' || c || '_admin', t);
    end loop;
    execute format('create policy %I on public.%I for select to authenticated using (public.is_admin())', t || '_select_admin', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_admin())', t || '_insert_admin', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_update_admin', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_admin())', t || '_delete_admin', t);
  end loop;
end $$;
revoke all on public.task_files from anon, public;
revoke all on public.notify_queue from anon, public;
revoke all on public.task_files_trash from anon, public, authenticated;
revoke all on public.notify_runs from anon, public, authenticated;

-- удалён файл (в том числе каскадом вместе с заданием) — путь в корзину
create or replace function public.task_files_trash_add()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.task_files_trash (path) values (old.path) on conflict do nothing;
  return old;
end $$;
drop trigger if exists task_files_trash_trg on public.task_files;
create trigger task_files_trash_trg after delete on public.task_files
  for each row execute function public.task_files_trash_add();

-- ===== 4. Видимость задания =====
-- Видно: админу — всё; остальным — «на всех», «на точку» своих точек (основная + просмотр), «на человека» — ему,
-- и всегда — ответственному (assignee_email). Право tasks проверяет вызывающая функция.
create or replace function public.task_vis(p_scope text, p_point text, p_assignee text, p_email text, p_pts text[], p_admin boolean)
returns boolean language sql immutable set search_path = '' as $$
  select p_admin
      or p_scope = 'all'
      or (p_scope = 'point' and p_point is not null and p_point = any(coalesce(p_pts, '{}'::text[])))
      or (p_assignee is not null and p_email <> '' and p_assignee = p_email)
$$;

-- Видно ли задание вошедшему (активный, админ или с правом tasks). Для политик хранилища и RPC.
create or replace function public.task_visible_to_me(p_task uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare em text := lower(coalesce(auth.jwt()->>'email', '')); r text; pr jsonb; pts text[];
begin
  if p_task is null or em = '' then return false; end if;
  select m.role, public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)) into r, pr
    from public.members m where lower(m.email) = em and m.active;
  if r is null then return false; end if;
  if r in ('owner', 'admin') then return exists (select 1 from public.tasks t where t.id = p_task); end if;
  if not public.perm_on(pr, 'tasks') then return false; end if;
  pts := coalesce(public.limited_points(), '{}'::text[]);
  return exists (select 1 from public.tasks t where t.id = p_task and public.task_vis(t.scope, t.point, t.assignee_email, em, pts, false));
end $$;

-- ===== 5. Хранилище: bucket и политики =====
-- Путь объекта строго task/<uuid задания>/<имя без слэшей, до 120 знаков>; uuid берём только после проверки регуляркой.
create or replace function public.task_path_id(p_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when p_name ~ '^task/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]{1,120}$'
    then substr(p_name, 6, 36)::uuid end
$$;

-- Можно ли загрузить файл: путь верный, задание видно, и загружает ответственный (new/work), автор проблемы
-- (первые 30 минут) или админ; не больше 10 файлов на задание и 30 в сутки на пользователя.
create or replace function public.task_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare tid uuid := public.task_path_id(p_name); em text := lower(coalesce(auth.jwt()->>'email', '')); uid text := auth.uid()::text;
        adm boolean; t record;
begin
  if tid is null or uid is null or em = '' then return false; end if;
  if not public.task_visible_to_me(tid) then return false; end if;
  adm := public.is_admin();
  select x.status, x.source, x.created_by, x.created_at, x.assignee_email into t from public.tasks x where x.id = tid;
  if not found then return false; end if;
  if not (adm
      or (t.assignee_email = em and t.status in ('new', 'work'))
      or (t.source = 'seller' and lower(coalesce(t.created_by, '')) = em and t.created_at > now() - interval '30 minutes')) then
    return false;
  end if;
  if (select count(*) from storage.objects o where o.bucket_id = 'task-files' and o.name like 'task/' || tid::text || '/%') >= 10 then return false; end if;
  if (select count(*) from storage.objects o where o.bucket_id = 'task-files' and o.owner_id = uid and o.created_at > now() - interval '1 day') >= 30 then return false; end if;
  return true;
end $$;

-- Можно ли удалить объект: доказательство (путь в task_files) — никому; иначе автору в течение часа или админу.
create or replace function public.task_file_deletable(p_name text, p_owner text, p_created timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.task_files f where f.path = p_name)
     and (public.is_admin() or (p_owner is not null and p_owner = auth.uid()::text and p_created > now() - interval '1 hour'))
$$;

-- bucket: если вставка в storage.buckets из миграции запрещена — выполнить эту строку отдельно (SQL Editor)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('task-files', 'task-files', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
  on conflict (id) do nothing;

drop policy if exists task_files_obj_insert on storage.objects;
drop policy if exists task_files_obj_select on storage.objects;
drop policy if exists task_files_obj_delete on storage.objects;
drop policy if exists task_files_obj_select_admin on storage.objects;
drop policy if exists task_files_obj_delete_admin on storage.objects;
create policy task_files_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and public.task_upload_allowed(name));
create policy task_files_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and public.task_visible_to_me(public.task_path_id(name)));
create policy task_files_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and public.task_file_deletable(name, owner_id, created_at));
-- владелец/админ: файлы удалённых заданий (задания уже нет — task_visible_to_me даёт false) видит и удаляет —
-- так сайт чистит хранилище после удаления задания; доказательства живых заданий по-прежнему не удалить
-- (путь есть в task_files). task_files_trash — запасной след, если чистка с сайта не прошла.
create policy task_files_obj_select_admin on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and public.is_admin());
create policy task_files_obj_delete_admin on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and public.is_admin()
         and not exists (select 1 from public.task_files f where f.path = objects.name));
-- update-политики нет: загрузка только upsert:false

-- ===== 6. Уведомления по событиям задания (security definer: очередь закрыта RLS) =====
create or replace function public.tasks_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor text := lower(coalesce(auth.jwt()->>'email', '')); b text; due_txt text;
begin
  due_txt := case when new.due is null then '' else 'срок ' || to_char(new.due, 'DD.MM') || coalesce(' ' || to_char(new.due_time, 'HH24:MI'), '') end;
  -- назначение ответственного (новое задание или смена ответственного), себе не пишем
  -- события не ограничены уникальным индексом очереди (он только для напоминаний по расписанию): вставляются всегда
  if new.assignee_email is not null and new.status in ('new', 'work') and new.assignee_email <> actor
     and (tg_op = 'INSERT' or new.assignee_email is distinct from old.assignee_email) then
    insert into public.notify_queue (to_email, kind, task_id, title, body)
      select new.assignee_email, 'assigned', new.id, left(new.title, 300), concat_ws(' · ', nullif(due_txt, ''), new.point)
      from public.members m where lower(m.email) = new.assignee_email and m.active;
  end if;
  -- проблема с точки — владельцу и админам сразу
  if tg_op = 'INSERT' and new.source = 'seller' then
    insert into public.notify_queue (to_email, kind, task_id, title, body)
      select lower(m.email), case when new.urgent then 'problem_urgent' else 'problem_new' end, new.id, left(new.title, 300),
             left(concat_ws(' · ', new.point, nullif(new.body, '')), 4000)
      from public.members m where m.role in ('owner', 'admin') and m.active and lower(m.email) <> actor;
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'done' then
      -- сдано — владельцу и админам «ждёт проверки»
      insert into public.notify_queue (to_email, kind, task_id, title, body)
        select lower(m.email), 'awaiting_check', new.id, left(new.title, 300), concat_ws(' · ', new.point, new.assignee)
        from public.members m where m.role in ('owner', 'admin') and m.active and lower(m.email) <> actor;
    elsif new.status = 'closed' then
      -- принято — ответственному; у проблемы с точки ответственного нет — её автору (если это не тот же человек)
      if new.assignee_email is not null and new.assignee_email <> actor then
        insert into public.notify_queue (to_email, kind, task_id, title, body)
          select new.assignee_email, 'verified', new.id, left(new.title, 300), 'Принято'
          from public.members m where lower(m.email) = new.assignee_email and m.active;
      end if;
      if new.source = 'seller' and nullif(lower(coalesce(new.created_by, '')), '') is not null
         and lower(new.created_by) <> actor and lower(new.created_by) is distinct from new.assignee_email then
        insert into public.notify_queue (to_email, kind, task_id, title, body)
          select lower(new.created_by), 'verified', new.id, left(new.title, 300), 'Принято'
          from public.members m where lower(m.email) = lower(new.created_by) and m.active;
      end if;
    elsif new.status = 'work' and old.status in ('done', 'closed') and new.assignee_email is not null and new.assignee_email <> actor then
      select k.body into b from public.task_comments k where k.task_id = new.id and k.kind = 'return' order by k.created_at desc limit 1;
      insert into public.notify_queue (to_email, kind, task_id, title, body)
        select new.assignee_email, 'returned', new.id, left(new.title, 300), left(coalesce(b, 'Возвращено в работу'), 4000)
        from public.members m where lower(m.email) = new.assignee_email and m.active;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists tasks_notify_trg on public.tasks;
create trigger tasks_notify_trg after insert or update on public.tasks
  for each row execute function public.tasks_notify();

-- ===== 7. Внутреннее: прикрепить загруженные файлы к заданию =====
-- p_files: jsonb-массив путей (строки) или объектов {path, name}. Файл должен лежать в task-files, быть загружен
-- этим же пользователем (owner_id = auth.uid()) и по пути task/<p_task>/…; размер и тип — из metadata хранилища.
create or replace function public.task_files_add(p_task uuid, p_files jsonb, p_email text, p_comment uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare e jsonb; pth text; nm text; md jsonb; n int := 0; uid text := auth.uid()::text;
begin
  if p_files is null or jsonb_typeof(p_files) = 'null' then return 0; end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'Файлы: нужен список'; end if;
  if jsonb_array_length(p_files) > 10 then raise exception 'Не больше 10 файлов за раз'; end if;
  if jsonb_array_length(p_files) > 0 and uid is null then raise exception 'Нет входа — файлы не прикрепить' using errcode = '42501'; end if;
  for e in select x from jsonb_array_elements(p_files) x loop
    pth := case when jsonb_typeof(e) = 'string' then e #>> '{}' when jsonb_typeof(e) = 'object' then e->>'path' end;
    if pth is null or public.task_path_id(pth) is distinct from p_task then raise exception 'Файл не от этого задания'; end if;
    if exists (select 1 from public.task_files f where f.path = pth) then raise exception 'Файл уже прикреплён'; end if;
    select o.metadata into md from storage.objects o
      where o.bucket_id = 'task-files' and o.name = pth and o.owner_id = uid;
    if not found then raise exception 'Файл не найден в хранилище — загрузите ещё раз'; end if;
    if nullif(btrim(coalesce(md->>'mimetype', '')), '') is null then raise exception 'Файл без типа, загрузите фото снова'; end if;
    nm := left(coalesce(nullif(btrim(case when jsonb_typeof(e) = 'object' then e->>'name' end), ''), split_part(pth, '/', 3)), 200);
    insert into public.task_files (task_id, comment_id, path, name, size, mime, author_email)
      values (p_task, p_comment, pth, nm, coalesce((md->>'size')::bigint, 0), md->>'mimetype', p_email);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ===== 8. RPC сотрудников и приёмка =====
-- Взял в работу: только ответственный, new → work (work — без изменений)
create or replace function public.tasks_take(p_task uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; t record;
begin
  c := public.tasks_ctx();
  select x.id, x.status, x.assignee_email into t from public.tasks x where x.id = p_task for update;
  if not found or not public.task_visible_to_me(p_task) then raise exception 'Задание не найдено' using errcode = '42501'; end if;
  if t.assignee_email is distinct from c.o_email then raise exception 'Взять в работу может только ответственный' using errcode = '42501'; end if;
  if t.status = 'work' then return 'work'; end if;
  if t.status <> 'new' then raise exception 'Задание уже сдано или закрыто'; end if;
  update public.tasks set status = 'work' where id = p_task;
  return 'work';
end $$;

-- Сделано: только ответственный, new|work → done; комментарий и хотя бы один файл обязательны
create or replace function public.tasks_finish(p_task uuid, p_body text, p_files jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare c record; t record; b text; cid uuid; n int;
begin
  c := public.tasks_ctx();
  select x.id, x.status, x.assignee_email into t from public.tasks x where x.id = p_task for update;
  if not found or not public.task_visible_to_me(p_task) then raise exception 'Задание не найдено' using errcode = '42501'; end if;
  if t.assignee_email is distinct from c.o_email then raise exception 'Сдать задание может только ответственный' using errcode = '42501'; end if;
  if t.status not in ('new', 'work') then raise exception 'Задание уже сдано или закрыто'; end if;
  b := btrim(coalesce(p_body, ''));
  if length(b) < 1 or length(b) > 2000 then raise exception 'Напишите, что сделано (до 2000 знаков)'; end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) < 1 then
    raise exception 'Приложите хотя бы одно фото или скриншот';
  end if;
  insert into public.task_comments (task_id, author_email, author_label, kind, body)
    values (p_task, c.o_email, case when c.o_admin then 'Владелец' else 'Сотрудник точки' end, 'done', b) returning id into cid;
  n := public.task_files_add(p_task, p_files, c.o_email, cid);
  if n < 1 then raise exception 'Приложите хотя бы одно фото или скриншот'; end if;
  update public.tasks set status = 'done' where id = p_task;
  return n;
end $$;

-- Принять (closed) или вернуть в работу (work, с комментарием): только владелец/админ.
-- Задание владельца — только из «Сделано» (вернуть — ещё из «Принято»); проблема с точки — из любого статуса, без файлов.
create or replace function public.tasks_verify(p_task uuid, p_ok boolean, p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; t record; b text := btrim(coalesce(p_body, ''));
begin
  c := public.tasks_ctx();
  if not c.o_admin then raise exception 'Принять или вернуть может только владелец или админ' using errcode = '42501'; end if;
  select x.id, x.status, x.source into t from public.tasks x where x.id = p_task for update;
  if not found then raise exception 'Задание не найдено' using errcode = '42501'; end if;
  if length(b) > 2000 then raise exception 'Комментарий: не больше 2000 знаков'; end if;
  if coalesce(p_ok, false) then
    if t.status = 'closed' then return 'closed'; end if;
    if t.source = 'owner' and t.status <> 'done' then raise exception 'Принять можно только сданное задание'; end if;
    if length(b) > 0 then
      insert into public.task_comments (task_id, author_email, author_label, kind, body) values (p_task, c.o_email, 'Владелец', 'comment', b);
    end if;
    update public.tasks set status = 'closed', verified_by = c.o_email, verified_at = now() where id = p_task;
    return 'closed';
  end if;
  if length(b) < 1 then raise exception 'Напишите, что доделать'; end if;
  if t.status not in ('done', 'closed') then raise exception 'Вернуть можно только сданное или принятое задание'; end if;
  insert into public.task_comments (task_id, author_email, author_label, kind, body) values (p_task, c.o_email, 'Владелец', 'return', b);
  update public.tasks set status = 'work' where id = p_task;
  return 'work';
end $$;

-- Прикрепить файлы: автор проблемы — 30 минут после создания, ответственный — при new/work, админ — всегда
create or replace function public.tasks_attach(p_task uuid, p_files jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare c record; t record;
begin
  c := public.tasks_ctx();
  select x.id, x.status, x.source, x.created_by, x.created_at, x.assignee_email into t from public.tasks x where x.id = p_task for update;
  if not found or not public.task_visible_to_me(p_task) then raise exception 'Задание не найдено' using errcode = '42501'; end if;
  if not (c.o_admin
      or (t.assignee_email = c.o_email and t.status in ('new', 'work'))
      or (t.source = 'seller' and lower(coalesce(t.created_by, '')) = c.o_email and t.created_at > now() - interval '30 minutes')) then
    raise exception 'Прикрепить файлы к этому заданию нельзя' using errcode = '42501';
  end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) < 1 then raise exception 'Выберите файл'; end if;
  return public.task_files_add(p_task, p_files, c.o_email, null);
end $$;

-- Проблема с точки: тип, срочность; задание своей (основной) точки, source=seller; лимит 20 записей в сутки
-- (считаются проблемы и обычные комментарии; сдача, возврат и файлы — нет). Срочная — строка очереди владельцу (триггер).
create or replace function public.tasks_problem2(p_title text, p_body text, p_type text, p_urgent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c record; ti text; b text; ty text; n int; nid uuid;
begin
  c := public.limited_ctx();
  if not public.perm_on(c.o_perms, 'tasks') then
    raise exception 'Нет доступа к заданиям' using errcode = '42501';
  end if;
  if c.o_point is null then raise exception 'У пользователя не задана точка' using errcode = '42501'; end if;
  ti := btrim(coalesce(p_title, ''));
  b := btrim(coalesce(p_body, ''));
  ty := coalesce(nullif(btrim(coalesce(p_type, '')), ''), 'other');
  if length(ti) < 1 or length(ti) > 200 then raise exception 'Заголовок: от 1 до 200 знаков'; end if;
  if length(b) > 4000 then raise exception 'Текст: не больше 4000 знаков'; end if;
  if ty not in ('cash', 'terminal', 'goods', 'client', 'place', 'other') then raise exception 'Неверный тип проблемы'; end if;
  perform pg_advisory_xact_lock(hashtext(c.o_email));
  select (select count(*) from public.tasks t where t.created_by = c.o_email and t.source = 'seller' and t.created_at > now() - interval '1 day')
       + (select count(*) from public.task_comments k where k.author_email = c.o_email and k.kind in ('comment', 'problem') and k.created_at > now() - interval '1 day')
    into n;
  if n >= 20 then raise exception 'Сегодня уже 20 записей, остальное напишите владельцу'; end if;
  insert into public.tasks (scope, point, title, body, priority, source, created_by, ptype, urgent)
    values ('point', c.o_point, ti, b, case when coalesce(p_urgent, false) then 'high' else 'normal' end, 'seller', c.o_email, ty, coalesce(p_urgent, false))
    returning id into nid;
  return nid;
end $$;

-- старая подпись (рабочий сайт до обновления): тип «другое», не срочно
create or replace function public.tasks_problem(p_title text, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  return public.tasks_problem2(p_title, p_body, 'other', false);
end $$;

-- Комментарий к видимому заданию; лимит 20 записей в сутки (без сдачи/возврата)
create or replace function public.tasks_comment(p_task uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare c record; b text; n int;
begin
  c := public.limited_ctx();
  if not public.perm_on(c.o_perms, 'tasks') then
    raise exception 'Нет доступа к заданиям' using errcode = '42501';
  end if;
  b := btrim(coalesce(p_body, ''));
  if length(b) < 1 or length(b) > 2000 then raise exception 'Комментарий: от 1 до 2000 знаков'; end if;
  if not public.task_visible_to_me(p_task) then
    raise exception 'Задание не найдено' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(c.o_email));
  select (select count(*) from public.tasks t where t.created_by = c.o_email and t.source = 'seller' and t.created_at > now() - interval '1 day')
       + (select count(*) from public.task_comments k where k.author_email = c.o_email and k.kind in ('comment', 'problem') and k.created_at > now() - interval '1 day')
    into n;
  if n >= 20 then raise exception 'Сегодня уже 20 записей, остальное напишите владельцу'; end if;
  insert into public.task_comments (task_id, author_email, author_label, kind, body)
    values (p_task, c.o_email, 'Сотрудник точки', 'comment', b);
end $$;

-- «Каждой точке»: несколько заданий одной транзакцией (только админ). Элемент: {point, title, body, priority, due, due_time,
-- assignee_email, assignee}; ответственный — активный, с правом tasks, основная точка = точка задания.
create or replace function public.tasks_create_batch(p_items jsonb)
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare c record; e jsonb; ids uuid[] := '{}'; nid uuid; pt text; em text; ok boolean;
begin
  c := public.tasks_ctx();
  if not c.o_admin then raise exception 'Только владелец или админ' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Список заданий: от 1 до 20';
  end if;
  for e in select x from jsonb_array_elements(p_items) x loop
    if jsonb_typeof(e) <> 'object' then raise exception 'Неверное задание в списке'; end if;
    pt := e->>'point';
    em := lower(nullif(btrim(coalesce(e->>'assignee_email', '')), ''));
    if em is null then raise exception 'Укажите ответственного (%)', coalesce(pt, 'точка'); end if;
    select (m.role in ('owner', 'admin') or public.perm_on(public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)), 'tasks'))
           and m.point is not distinct from pt
      into ok from public.members m where lower(m.email) = em and m.active;
    if ok is not true then raise exception 'Ответственный не из точки % или без доступа к заданиям', coalesce(pt, '—'); end if;
    insert into public.tasks (scope, point, title, body, priority, due, due_time, assignee, assignee_email, source, created_by)
      values ('point', pt, btrim(coalesce(e->>'title', '')), coalesce(e->>'body', ''), coalesce(nullif(e->>'priority', ''), 'normal'),
              nullif(e->>'due', '')::date, nullif(e->>'due_time', '')::time, left(nullif(btrim(coalesce(e->>'assignee', '')), ''), 80), em, 'owner', c.o_email)
      returning id into nid;
    ids := ids || nid;
  end loop;
  return ids;
end $$;

-- ===== 9. Выдача заданий читателю =====
-- Открытые и «ждут проверки» — все видимые; принятые — 14 дней после приёмки или со сроком в окне [p_from, p_to].
-- Не-админу почты не отдаются: mine — он ли ответственный, assignee — имя ответственного (подпись).
create or replace function public.tasks_visible(p_from date default null, p_to date default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; res json; pts text[];
begin
  c := public.tasks_ctx();
  pts := coalesce(public.limited_points(), '{}'::text[]);
  if p_from is not null and p_to is not null and p_to > p_from + 400 then raise exception 'Окно не больше 400 дней'; end if;
  with v as (
    select t.* from public.tasks t
    where public.task_vis(t.scope, t.point, t.assignee_email, c.o_email, pts, c.o_admin)
      and (t.status <> 'closed'
        or t.verified_at > now() - interval '14 days'
        or (p_from is not null and p_to is not null and t.due between p_from and p_to))
  ), tk as (
    select coalesce(json_agg(json_build_object(
      'id', t.id, 'scope', t.scope, 'point', t.point, 'title', t.title, 'body', t.body, 'priority', t.priority,
      'due', t.due, 'due_time', to_char(t.due_time, 'HH24:MI'), 'assignee', t.assignee,
      'assignee_email', case when c.o_admin then t.assignee_email else null end,
      'mine', t.assignee_email is not null and t.assignee_email = c.o_email,
      'status', t.status, 'source', t.source, 'ptype', t.ptype, 'urgent', t.urgent,
      'verified_at', t.verified_at, 'verified_by', case when c.o_admin then t.verified_by else null end,
      'created_label', case when lower(coalesce(t.created_by, '')) = c.o_email then 'Вы' else 'Владелец' end,
      'created_at', t.created_at, 'updated_at', t.updated_at, 'done_at', t.done_at
    ) order by t.created_at desc), '[]'::json) as j from v t
  ), cm as (
    select coalesce(json_agg(json_build_object(
      'id', k.id, 'task_id', k.task_id, 'author_label', k.author_label, 'kind', k.kind,
      'body', k.body, 'created_at', k.created_at
    ) order by k.created_at), '[]'::json) as j from public.task_comments k where k.task_id in (select id from v)
  ), fl as (
    select coalesce(json_agg(json_build_object(
      'id', f.id, 'task_id', f.task_id, 'comment_id', f.comment_id, 'path', f.path, 'name', f.name,
      'size', f.size, 'mime', f.mime, 'created_at', f.created_at
    ) order by f.created_at), '[]'::json) as j from public.task_files f where f.task_id in (select id from v)
  )
  select json_build_object('tasks', tk.j, 'comments', cm.j, 'files', fl.j) into res from tk, cm, fl;
  return res;
end $$;

-- ===== 10. Очередь: сборка по утрам, чтение, «прочитано» =====
-- Ответственным (активным) — due_tomorrow / due_today / overdue по каждому открытому заданию;
-- владельцу и админам — сводкой (строка без task_id): просроченные и ждущие проверки (в том числе старые без ответственного).
-- Идемпотентна: частичный уникальный индекс notify_queue_uniq + on conflict (…) where … do nothing. Вызывает pg_cron (и запасной путь в my_notifications).
create or replace function public.notify_build()
returns int language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Tashkent')::date; at9 timestamptz; n int := 0; k int;
        n_over int; b_over text; n_chk int; b_chk text;
begin
  at9 := (today + time '09:00') at time zone 'Asia/Tashkent';
  insert into public.notify_runs (day) values (today) on conflict do nothing;

  insert into public.notify_queue (to_email, kind, task_id, title, body, due_at)
    select t.assignee_email,
           case when t.due = today + 1 then 'due_tomorrow' when t.due = today then 'due_today' else 'overdue' end,
           t.id, left(t.title, 300),
           concat_ws(' · ', 'срок ' || to_char(t.due, 'DD.MM') || coalesce(' ' || to_char(t.due_time, 'HH24:MI'), ''), t.point), at9
    from public.tasks t join public.members m on lower(m.email) = t.assignee_email and m.active
    where t.status not in ('done', 'closed') and t.due is not null and t.due <= today + 1 and t.assignee_email is not null
    on conflict (to_email, kind, coalesce(task_id, '00000000-0000-0000-0000-000000000000'::uuid), ((due_at at time zone 'Asia/Tashkent')::date))
      where task_id is null or kind in ('due_tomorrow', 'due_today', 'overdue') do nothing;
  get diagnostics k = row_count; n := n + k;

  select count(*) into n_over from public.tasks t where t.status not in ('done', 'closed') and t.due is not null and t.due < today;
  select string_agg(x.s, E'\n') into b_over from (
    select concat_ws(' · ', t.title, t.point, t.assignee, 'срок ' || to_char(t.due, 'DD.MM')) s
    from public.tasks t where t.status not in ('done', 'closed') and t.due is not null and t.due < today
    order by t.due, t.title limit 20) x;
  select count(*) into n_chk from public.tasks t where t.status = 'done';
  select string_agg(x.s, E'\n') into b_chk from (
    select concat_ws(' · ', t.title, t.point, t.assignee) s from public.tasks t where t.status = 'done'
    order by t.done_at nulls last, t.title limit 20) x;

  if n_over > 0 then
    insert into public.notify_queue (to_email, kind, task_id, title, body, due_at)
      select lower(m.email), 'overdue', null, 'Просрочено заданий: ' || n_over, left(coalesce(b_over, ''), 4000), at9
      from public.members m where m.role in ('owner', 'admin') and m.active
      on conflict (to_email, kind, coalesce(task_id, '00000000-0000-0000-0000-000000000000'::uuid), ((due_at at time zone 'Asia/Tashkent')::date))
      where task_id is null or kind in ('due_tomorrow', 'due_today', 'overdue') do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  if n_chk > 0 then
    insert into public.notify_queue (to_email, kind, task_id, title, body, due_at)
      select lower(m.email), 'awaiting_check', null, 'Ждут проверки: ' || n_chk, left(coalesce(b_chk, ''), 4000), at9
      from public.members m where m.role in ('owner', 'admin') and m.active
      on conflict (to_email, kind, coalesce(task_id, '00000000-0000-0000-0000-000000000000'::uuid), ((due_at at time zone 'Asia/Tashkent')::date))
      where task_id is null or kind in ('due_tomorrow', 'due_today', 'overdue') do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end $$;

-- Мои уведомления: непрочитанные и за 7 дней, только по заданиям, которые мне всё ещё видны (+ сводки без задания).
-- Запасной путь: у владельца/админа собирает утреннюю сводку, если сегодня (Ташкент) она ещё не собиралась.
create or replace function public.my_notifications()
returns json language plpgsql security definer set search_path = '' as $$
declare c record; pts text[]; r json;
begin
  c := public.tasks_ctx();
  pts := coalesce(public.limited_points(), '{}'::text[]);
  if c.o_admin and now() >= ((now() at time zone 'Asia/Tashkent')::date + time '09:00') at time zone 'Asia/Tashkent'
     and not exists (select 1 from public.notify_runs x where x.day = (now() at time zone 'Asia/Tashkent')::date) then
    perform public.notify_build();
  end if;
  select coalesce(json_agg(json_build_object(
      'id', q.id, 'kind', q.kind, 'task_id', q.task_id, 'title', q.title, 'body', q.body,
      'due_at', q.due_at, 'created_at', q.created_at, 'read_at', q.read_at
    ) order by q.due_at desc, q.created_at desc), '[]'::json) into r
  from (
    select q.* from public.notify_queue q
    where q.to_email = c.o_email and q.due_at <= now()
      and (q.read_at is null or q.due_at > now() - interval '7 days')
      and ((q.task_id is null and c.o_admin) or exists (
        select 1 from public.tasks t where t.id = q.task_id
          and public.task_vis(t.scope, t.point, t.assignee_email, c.o_email, pts, c.o_admin)
          and (t.status <> 'closed' or t.verified_at > now() - interval '14 days')))
    order by q.due_at desc, q.created_at desc
    limit 100
  ) q;
  return r;
end $$;

-- Отметить прочитанными свои строки (p_ids = null — все свои непрочитанные)
create or replace function public.notify_read(p_ids uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare c record; n int;
begin
  c := public.tasks_ctx();
  if p_ids is not null and cardinality(p_ids) > 500 then raise exception 'Не больше 500 за раз'; end if;
  update public.notify_queue q set read_at = now()
    where q.to_email = c.o_email and q.read_at is null and (p_ids is null or q.id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- ===== 11. Памятка «Что делать» по типам проблем =====
insert into public.docs (col, id, data) values ('settings', 'problem_types', jsonb_build_object('types', jsonb_build_array(
  jsonb_build_object('key', 'cash', 'name', 'Касса', 'hint', ''),
  jsonb_build_object('key', 'terminal', 'name', 'Терминал', 'hint', ''),
  jsonb_build_object('key', 'goods', 'name', 'Товар', 'hint', ''),
  jsonb_build_object('key', 'client', 'name', 'Клиент', 'hint', ''),
  jsonb_build_object('key', 'place', 'name', 'Помещение', 'hint', ''),
  jsonb_build_object('key', 'other', 'name', 'Другое', 'hint', ''))))
  on conflict do nothing;

-- role_docs: версия 20261207_01 + settings/problem_types для роли с правом tasks
create or replace function public.role_docs()
returns table(col text, id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare c record; pts text[];
begin
  begin c := public.limited_ctx(); exception when insufficient_privilege then return; end;
  pts := coalesce(public.limited_points(), '{}'::text[]);
  return query select d.col, d.id, d.data - 'plan' from public.docs d where d.col = 'settings' and d.id = 'sales';
  -- продажи всех точек роли без себестоимости и фото; у точек просмотра ещё без автора (by — почта)
  if public.perm_on(c.o_perms, 'sales_view') then
    return query select d.col, d.id,
        case when d.data->>'point' = c.o_point then d.data - 'cost' - 'costEst' - 'costSrc' - 'photo'
             else d.data - 'cost' - 'costEst' - 'costSrc' - 'photo' - 'by' end
      from public.docs d where d.col = 'sales' and d.data->>'point' = any(pts);
  end if;
  -- расходы дня точек роли; записи Billz (bzx_*) — только основной точки (касса её учитывает), по точкам просмотра — нет
  if public.perm_on(c.o_perms, 'exp_view') then
    return query select d.col, d.id, case when d.data->>'branch' = c.o_point then d.data else d.data - 'by' end
      from public.docs d
      where d.col = 'entries' and d.data->>'branch' = any(pts)
        and d.data->>'type' = 'exp' and d.data->>'source' = 'day'
        and not (d.id like 'bzx%' and d.data->>'branch' is distinct from c.o_point);
  end if;
  -- шаблоны расхода — только основная точка (вносить можно только туда)
  if public.perm_on(c.o_perms, 'exp_add') and c.o_point is not null then
    return query select d.col, d.id, jsonb_build_object(c.o_point, coalesce(d.data->c.o_point, '[]'::jsonb))
      from public.docs d where d.col = 'settings' and d.id = 'sellerTpl';
  end if;
  -- план: по точкам роли; план точки = total × доля / 100, округлён до сума (как в lib/source.ts planForPoints);
  -- total = сумма планов точек, доли = план точки / сумма × 100 (numeric, без округления),
  -- каждая точка роли в shares (и с нулём); сумма 0 — все доли 0. Безубыточность, продавцы и бонусы не отдаются.
  if public.perm_on(c.o_perms, 'plan_view') and cardinality(pts) > 0 then
    return query
      -- выходные дни недели (off) — как в документе; нет поля — не отдаём, сайт берёт своё «по умолчанию», как у владельца
      select d.col, d.id, case when d.data ? 'off' then jsonb_build_object('off', d.data->'off') else '{}'::jsonb end || jsonb_build_object(
        'months', coalesce((
          select jsonb_object_agg(m.key, (
            select jsonb_build_object(
              'total', s.t,
              'shares', (select jsonb_object_agg(q.p, case when s.t = 0 then 0 else q.v / s.t * 100 end) from (
                  select p, round(coalesce((m.value->>'total')::numeric, 0) * coalesce((m.value->'shares'->>p)::numeric, 0) / 100) v
                  from unnest(pts) p) q))
            from (select coalesce(sum(round(coalesce((m.value->>'total')::numeric, 0) * coalesce((m.value->'shares'->>p)::numeric, 0) / 100)), 0) t
                  from unnest(pts) p) s))
          from jsonb_each(coalesce(d.data->'months', '{}'::jsonb)) m
          where jsonb_typeof(m.value) = 'object'), '{}'::jsonb))
      from public.docs d where d.col = 'settings' and d.id = 'plan';
  end if;
  -- памятка «Что делать» по типам проблем (читают все с правом «Задания»; правит только админ — RLS docs)
  if public.perm_on(c.o_perms, 'tasks') then
    return query select d.col, d.id, d.data from public.docs d where d.col = 'settings' and d.id = 'problem_types';
  end if;
end $$;

-- ===== 12. Права на функции =====
revoke all on function public.tasks_touch() from public, anon, authenticated;
revoke all on function public.tasks_notify() from public, anon, authenticated;
revoke all on function public.task_files_trash_add() from public, anon, authenticated;
revoke all on function public.task_files_add(uuid, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_build() from public, anon, authenticated;
revoke all on function public.task_vis(text, text, text, text, text[], boolean) from public, anon, authenticated;
revoke all on function public.task_visible_to_me(uuid) from public, anon;
revoke all on function public.task_path_id(text) from public, anon;
revoke all on function public.task_upload_allowed(text) from public, anon;
revoke all on function public.task_file_deletable(text, text, timestamptz) from public, anon;
revoke all on function public.tasks_take(uuid) from public, anon;
revoke all on function public.tasks_finish(uuid, text, jsonb) from public, anon;
revoke all on function public.tasks_verify(uuid, boolean, text) from public, anon;
revoke all on function public.tasks_attach(uuid, jsonb) from public, anon;
revoke all on function public.tasks_problem2(text, text, text, boolean) from public, anon;
revoke all on function public.tasks_problem(text, text) from public, anon;
revoke all on function public.tasks_comment(uuid, text) from public, anon;
revoke all on function public.tasks_create_batch(jsonb) from public, anon;
revoke all on function public.tasks_visible(date, date) from public, anon;
revoke all on function public.my_notifications() from public, anon;
revoke all on function public.notify_read(uuid[]) from public, anon;
revoke all on function public.role_docs() from public, anon;
-- функции политик хранилища вызываются от имени authenticated — им нужен execute
grant execute on function public.task_visible_to_me(uuid), public.task_path_id(text), public.task_upload_allowed(text),
  public.task_file_deletable(text, text, timestamptz) to authenticated;
grant execute on function public.tasks_take(uuid), public.tasks_finish(uuid, text, jsonb), public.tasks_verify(uuid, boolean, text),
  public.tasks_attach(uuid, jsonb), public.tasks_problem2(text, text, text, boolean), public.tasks_problem(text, text),
  public.tasks_comment(uuid, text), public.tasks_create_batch(jsonb), public.tasks_visible(date, date),
  public.my_notifications(), public.notify_read(uuid[]), public.role_docs() to authenticated;

-- ===== 13. pg_cron: утренняя сводка в 09:00 Ташкента (04:00 UTC); повтор миграции не дублирует =====
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'tasks_notify') then
      perform cron.unschedule('tasks_notify');
    end if;
    perform cron.schedule('tasks_notify', '0 4 * * *', $c$select public.notify_build()$c$);
  else
    raise notice 'pg_cron не включён: расписание tasks_notify не поставлено (сводку соберёт my_notifications у владельца)';
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 0) select cron.unschedule('tasks_notify');   -- если стоит
-- 1) вернуть функции прежних версий (create or replace из файлов):
--    tasks_visible, tasks_comment, role_docs — 20261207_01_view_points.sql;
--    tasks_problem(text, text), tasks_touch — 20261123_13_tasks.sql (tasks_touch — с тем же триггером tasks_touch_trg).
-- 2) drop trigger if exists tasks_notify_trg on public.tasks; drop trigger if exists task_files_trash_trg on public.task_files;
--    drop function if exists public.tasks_notify(), public.task_files_trash_add(), public.task_files_add(uuid, jsonb, text, uuid),
--      public.tasks_take(uuid), public.tasks_finish(uuid, text, jsonb), public.tasks_verify(uuid, boolean, text),
--      public.tasks_attach(uuid, jsonb), public.tasks_problem2(text, text, text, boolean), public.tasks_create_batch(jsonb),
--      public.my_notifications(), public.notify_read(uuid[]), public.notify_build();
-- 3) хранилище: drop policy if exists task_files_obj_insert on storage.objects; drop policy if exists task_files_obj_select on storage.objects;
--    drop policy if exists task_files_obj_delete on storage.objects; drop policy if exists task_files_obj_select_admin on storage.objects;
--    drop policy if exists task_files_obj_delete_admin on storage.objects;
--    объекты bucket task-files удалить через Storage (Dashboard или API), затем delete from storage.buckets where id = 'task-files';
--    drop function if exists public.task_upload_allowed(text), public.task_file_deletable(text, text, timestamptz),
--      public.task_visible_to_me(uuid), public.task_path_id(text), public.task_vis(text, text, text, text, text[], boolean);
-- 4) drop table if exists public.notify_queue, public.notify_runs, public.task_files, public.task_files_trash;
-- 5) задания: «Принято» → «Сделано», потом ограничения и столбцы:
--    update public.tasks set status = 'done' where status = 'closed';
--    delete from public.task_comments where kind in ('done', 'return');   -- или перевести в 'comment': update … set kind = 'comment'
--    alter table public.task_comments drop constraint if exists task_comments_kind_check;
--    alter table public.task_comments add constraint task_comments_kind_check check (kind in ('comment', 'problem'));
--    alter table public.tasks drop constraint if exists tasks_due_required_chk, drop constraint if exists tasks_assignee_required_chk,
--      drop constraint if exists tasks_scope_new_chk, drop constraint if exists tasks_closed_verified_chk,
--      drop constraint if exists tasks_ptype_chk, drop constraint if exists tasks_verified_by_chk, drop constraint if exists tasks_status_check;
--    alter table public.tasks add constraint tasks_status_check check (status in ('new', 'work', 'done'));
--    alter table public.tasks alter column created_at drop not null;
--    alter table public.tasks drop column if exists ptype, drop column if exists urgent, drop column if exists verified_by, drop column if exists verified_at;
--    drop index if exists public.tasks_status_due_idx;
-- 6) delete from public.docs where col = 'settings' and id = 'problem_types';   -- только если памятку не заполняли
-- 7) notify pgrst, 'reload schema';
