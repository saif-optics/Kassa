-- Офис Кассы (18.12.2026): раздел «Офис» на сайте — живой конвейер задач Fable, помощники, очередь, памятка, уроки, чат с Fable.
-- НЕ ПРИМЕНЯТЬ без проверки: применяет главная сессия. Откат — закомментирован в конце файла.
-- Порядок выкладки: 1) эта миграция (таблица, Realtime, bucket); 2) сайт (push в main); 3) расписание проверки очереди чата.
--
-- Что внутри:
--  1. office_is_owner() — активный владелец (role owner). Админ, кассир, продавец, гость, anon — нет (даже admin с perms.fin).
--  2. Таблица public.office (id, kind, run_id, from_who, status, data jsonb, created_at, updated_at).
--     Колонки run_id / from_who / status заполняет триггер из data (runId / from / status; у run — run_id = id).
--     Ограничения: kind из списка; у chat from_who owner|fable, status queued|ack|answered|пусто, текст до 4000, фото до 4;
--     data — объект, не больше 200 000 байт текста JSON.
--  3. RLS: читает только владелец; сайт пишет только свои сообщения чата (insert: kind chat, from owner, status queued,
--     id o_chat_…, пути фото office/<cid>/<n>.jpg). Править (update) сайт не может ничего. Удалять не может никто, кроме
--     office_prune() (вызывает Fable). Остальное (run, step, helper, event, state, lesson, ответы Fable) пишет Fable
--     через MCP — у service role / postgres RLS нет.
--  4. Realtime: таблица в публикации supabase_realtime (повтор миграции не ломается). Подписчику приходят только строки,
--     которые он может прочитать по RLS; событие DELETE несёт только id (id непрозрачные: o_<kind>_<ms>_<rnd>).
--  5. office_prune(30, 90) — чистка: event/step/helper старше 30 дней, chat старше 90; возвращает пути фото удалённых
--     сообщений (файлы из хранилища Fable удаляет сам по этому списку).
--  6. Хранилище: bucket office-files (private, 1,5 МБ, jpeg/png/webp), путь office/<cid>/<n>.jpg; читать и загружать —
--     только владелец; изменять и удалять объекты сайт не может (удаляет Fable через MCP).
--
-- Очередь расписания (Fable раз в час) читает: kind = 'chat' and from_who = 'owner' and status = 'queued'
-- (индекс office_chat_queue_idx). Прочитав — ставит status ack, ответив — answered.
-- Ссылки кнопок «Срочно к Fable» и «Открыть сессию» хранятся только здесь: строка kind state, id links (в репозиторий не писать).

-- ===== 1. Владелец =====
create or replace function public.office_is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
    where lower(m.email) = lower(coalesce(auth.jwt()->>'email', '')) and m.role = 'owner' and m.active)
$$;
comment on function public.office_is_owner() is 'Офис: вошедший — активный владелец (role owner). Админу и остальным — false.';

-- ===== 2. Таблица =====
create table if not exists public.office (
  id         text primary key,
  kind       text not null,
  run_id     text,
  from_who   text,
  status     text,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint office_id_chk check (id ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  constraint office_kind_chk check (kind in ('run', 'step', 'helper', 'event', 'chat', 'state', 'lesson')),
  constraint office_data_obj_chk check (jsonb_typeof(data) = 'object'),
  -- размер считаем по тексту JSON: pg_column_size у сжатого значения при update занижал бы размер
  constraint office_data_size_chk check (octet_length(data::text) < 200000),
  constraint office_chat_from_chk check (kind <> 'chat' or coalesce(from_who, '') in ('owner', 'fable')),
  constraint office_chat_status_chk check (kind <> 'chat' or status is null or status in ('queued', 'ack', 'answered')),
  constraint office_chat_text_chk check (kind <> 'chat' or char_length(coalesce(data->>'text', '')) <= 4000),
  constraint office_chat_assets_chk check (case
    when kind <> 'chat' or data->'assets' is null or data->'assets' = 'null'::jsonb then true
    when jsonb_typeof(data->'assets') = 'array' then jsonb_array_length(data->'assets') <= 4
    else false end),
  -- у каждого фото путь office/<cid>/<n>.jpg (без «..», без чужих папок)
  constraint office_chat_paths_chk check (kind <> 'chat' or not jsonb_path_exists(data,
    '$.assets[*] ? (!exists(@.path) || @.path.type() != "string" || !(@.path like_regex "^office/[A-Za-z0-9_-]+/[0-9]{1,3}\\.(jpg|jpeg|png|webp)$"))'))
);
comment on table public.office is 'Офис Кассы: конвейер задач Fable (run/step/helper/event), чат с Fable (chat), памятка и ссылки (state), уроки (lesson). Только владелец.';
comment on column public.office.run_id is 'Из data.runId (у run — сам id). Заполняет триггер office_fill.';
comment on column public.office.from_who is 'Из data.from (у chat: owner | fable). Заполняет триггер office_fill.';
comment on column public.office.status is 'Из data.status. Очередь чата: kind chat, from_who owner, status queued. Заполняет триггер office_fill.';

create index if not exists office_kind_created_idx on public.office (kind, created_at desc);
create index if not exists office_run_idx on public.office (run_id) where run_id is not null;
create index if not exists office_chat_queue_idx on public.office (kind, status, from_who) where kind = 'chat';
create index if not exists office_updated_idx on public.office (updated_at);

-- Триггер: служебные колонки из data; updated_at — время записи; сайт (роль authenticated) не меняет id/kind/from/created_at.
create or replace function public.office_fill()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and current_user = 'authenticated' then
    if new.id <> old.id or new.kind <> old.kind or new.created_at <> old.created_at
       or (new.data->>'from') is distinct from (old.data->>'from') then
      raise exception 'Офис: у сообщения нельзя менять id, вид, автора и время создания' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'INSERT' and current_user = 'authenticated' then
    new.created_at := now();
  end if;
  new.run_id   := case when new.kind = 'run' then new.id else nullif(btrim(new.data->>'runId'), '') end;
  new.from_who := nullif(btrim(new.data->>'from'), '');
  new.status   := nullif(btrim(new.data->>'status'), '');
  -- clock_timestamp: дельта-опрос сайта идёт по updated_at, время ближе к моменту записи
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists office_fill_tg on public.office;
create trigger office_fill_tg before insert or update on public.office
  for each row execute function public.office_fill();

-- ===== 3. RLS и права =====
alter table public.office enable row level security;
drop policy if exists office_select on public.office;
drop policy if exists office_insert on public.office;
drop policy if exists office_update on public.office;
create policy office_select on public.office for select to authenticated
  using (public.office_is_owner());
-- сайт пишет только своё сообщение в очередь чата
create policy office_insert on public.office for insert to authenticated
  with check (public.office_is_owner() and kind = 'chat' and from_who = 'owner' and status = 'queued' and id like 'o\_chat\_%');
-- update- и delete-политик нет: сайт строки не правит (статусы ставит Fable), удаляет только office_prune()
revoke all on public.office from public, anon, authenticated;
grant select, insert on public.office to authenticated;

-- ===== 4. Realtime (идемпотентно) =====
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.office;
  else
    raise notice 'Публикации supabase_realtime нет: включите Realtime для public.office в Dashboard (Database → Publications)';
  end if;
exception when duplicate_object then null;
end $$;

-- ===== 5. Чистка =====
-- Удаляет event/step/helper старше p_days_events дней и chat старше p_days_chat; возвращает пути фото удалённых сообщений.
create or replace function public.office_prune(p_days_events int default 30, p_days_chat int default 90)
returns table (path text) language plpgsql security definer set search_path = '' as $$
begin
  if p_days_events is null or p_days_events < 1 or p_days_chat is null or p_days_chat < 1 then
    raise exception 'Офис: срок хранения — от 1 дня' using errcode = '22023';
  end if;
  delete from public.office o
   where o.kind in ('event', 'step', 'helper') and o.created_at < now() - make_interval(days => p_days_events);
  return query
    with d as (
      delete from public.office o
       where o.kind = 'chat' and o.created_at < now() - make_interval(days => p_days_chat)
      returning o.data)
    select a->>'path'
      from d, jsonb_array_elements(case when jsonb_typeof(d.data->'assets') = 'array' then d.data->'assets' else '[]'::jsonb end) a
     where coalesce(a->>'path', '') <> '';
end $$;
comment on function public.office_prune(int, int) is 'Офис: чистка старых событий (30 дней) и чата (90 дней). Вызывает Fable; возвращает пути фото для удаления из bucket office-files.';

-- ===== 6. Хранилище =====
-- bucket: если вставка в storage.buckets из миграции запрещена — создать вручную (private, 1,5 МБ, jpeg/png/webp)
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('office-files', 'office-files', false, 1572864, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                                   allowed_mime_types = excluded.allowed_mime_types;
exception when insufficient_privilege then
  raise notice 'Нет прав на storage.buckets: создайте bucket office-files вручную (private, 1572864 байт, image/jpeg, image/png, image/webp)';
end $$;

drop policy if exists office_files_select on storage.objects;
drop policy if exists office_files_insert on storage.objects;
create policy office_files_select on storage.objects for select to authenticated
  using (bucket_id = 'office-files' and name like 'office/%' and public.office_is_owner());
create policy office_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'office-files' and name ~ '^office/[A-Za-z0-9_-]{1,120}/[0-9]{1,3}\.(jpg|jpeg|png|webp)$'
              and public.office_is_owner());
-- update/delete-политик нет: загрузка только upsert:false, удаляет Fable через MCP

-- ===== 7. Права на функции =====
revoke all on function public.office_is_owner() from public, anon;
grant execute on function public.office_is_owner() to authenticated;
revoke all on function public.office_fill() from public, anon, authenticated;
revoke all on function public.office_prune(int, int) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 1) хранилище: drop policy if exists office_files_select on storage.objects;
--    drop policy if exists office_files_insert on storage.objects;
--    объекты bucket office-files удалить через Storage (Dashboard или API), затем delete from storage.buckets where id = 'office-files';
-- 2) do $$ begin if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
--      and tablename = 'office') then alter publication supabase_realtime drop table public.office; end if; end $$;
-- 3) drop table if exists public.office;   -- вместе с политиками office_select/office_insert (и office_update, если
--    стояла от ранней версии), ограничениями (в т. ч. office_chat_paths_chk), индексами и триггером office_fill_tg
-- 4) drop function if exists public.office_prune(int, int), public.office_fill(), public.office_is_owner();
