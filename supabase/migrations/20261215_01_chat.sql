-- Чат в кассе (15.12.2026, решение владельца): общая беседа сети, беседы точек, личные беседы владельца/админа
-- с сотрудником. Ответ с цитатой, одно фото на сообщение, закрепы, непрочитанные. Без Realtime (опрос с сайта).
-- НЕ ПРИМЕНЯТЬ без проверки: применяет главная сессия. Откат — закомментирован в конце файла.
-- Порядок выкладки: 1) эта миграция; 2) выкладка users-admin (ключ chat в PERM_KEYS/ROLE_ON); 3) сайт.
--
-- Что внутри:
--  1. Право chat: role_perms (версия 20261207_01 + chat; по умолчанию у всех статусов).
--  2. Таблицы chat_threads (all / point / dm), chat_messages, chat_reads, chat_files_trash; индексы; RLS.
--     Сотрудники напрямую таблицы не читают и не пишут; owner/admin — только select видимых им бесед
--     (без deleted_body); запись — только через RPC.
--  3. Видимость (решения Д1–Д3, Д6): all — все с правом chat; point — owner/admin и сотрудники точки
--     (основная + точки просмотра), писать — только основная точка; dm — владелец (все), админ (только свои),
--     сотрудник (свои). Закрытая точка, выключенный или повышенный сотрудник — беседа «в архиве»:
--     сотруднику не видна, владельцу/админу видна только для чтения. Точки сравниваются после btrim с обеих сторон.
--     Удаление (Д4): своё — каждый; владелец — любое в видимой беседе; админ — любое, кроме сообщений владельца
--     и других админов (правило проекта «admin — всё, кроме владельца и других админов»).
--  4. Хранилище: bucket chat-files (private, 1,5 МБ, jpeg/png/webp), путь chat/<uuid беседы>/<имя>.
--  5. RPC: chat_threads, chat_poll, chat_messages, chat_send, chat_open_dm, chat_edit, chat_delete, chat_pin,
--     chat_read, chat_unread, chat_people (owner/admin), chat_trash_list, chat_trash_done, chat_orphans (owner).
--  6. Чистка фото старше 90 дней: chat_prune() по pg_cron в 23:00 UTC (04:00 Ташкент) переносит пути в
--     chat_files_trash; файлы из хранилища удаляет владелец кнопкой на сайте (SQL объекты хранилища не удаляет).
--
-- «Сегодня» (лимиты в сутки) — по Ташкенту; подсчёт лимитов под pg_advisory_xact_lock на почту (без гонки).
-- Почты сотрудникам не отдаются нигде.

-- ===== 1. Право chat по умолчанию =====
-- Версия 20261207_01_view_points.sql + "chat":true у всех статусов (у owner/admin право всегда есть).
create or replace function public.role_perms(p_role text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":true,"export":true,"tasks":true,"plan_view":true,"chat":true}'::jsonb
    when 'admin' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":true,"export":true,"tasks":true,"plan_view":true,"chat":true}'::jsonb
    when 'cashier' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":false,"export":false,"tasks":true,"plan_view":true,"chat":true}'::jsonb
    when 'seller' then '{"sales_view":true,"sales_write":false,"sales_edit":false,"exp_view":true,"exp_add":true,"exp_edit":false,"cash_view":false,"debts_view":false,"att_view":true,"analytics":false,"export":false,"tasks":true,"plan_view":true,"chat":true}'::jsonb
    when 'marketer' then '{"sales_view":true,"sales_write":false,"sales_edit":false,"exp_view":false,"exp_add":false,"exp_edit":false,"cash_view":false,"debts_view":false,"att_view":false,"analytics":true,"export":false,"tasks":true,"plan_view":true,"chat":true}'::jsonb
    else '{}'::jsonb end
$$;

-- ===== 2. Таблицы =====
create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('all', 'point', 'dm')),
  point text,
  owner_email text,               -- dm: кто из owner/admin ведёт беседу (lower)
  peer_email text,                -- dm: сотрудник (lower)
  title text check (title is null or length(title) <= 200),
  archived boolean not null default false,   -- ручной архив; закрытая точка и выключенный сотрудник — считаются на лету
  rev bigint not null default 0,  -- растёт при правке, удалении, закрепе и чистке фото (для опроса changed)
  created_at timestamptz not null default now(),
  constraint chat_threads_shape_chk check (
    (kind = 'all' and point is null and owner_email is null and peer_email is null)
    or (kind = 'point' and point is not null and point = btrim(point) and length(point) between 1 and 100
        and owner_email is null and peer_email is null)
    or (kind = 'dm' and point is null and owner_email is not null and peer_email is not null
        and owner_email = lower(owner_email) and peer_email = lower(peer_email) and owner_email <> peer_email
        and length(owner_email) between 3 and 200 and length(peer_email) between 3 and 200))
);
create unique index if not exists chat_threads_all_uniq on public.chat_threads ((kind)) where kind = 'all';
create unique index if not exists chat_threads_point_uniq on public.chat_threads (point) where kind = 'point';
create unique index if not exists chat_threads_dm_uniq on public.chat_threads (owner_email, peer_email) where kind = 'dm';
create index if not exists chat_threads_peer_idx on public.chat_threads (peer_email) where kind = 'dm';

create table if not exists public.chat_messages (
  id bigserial primary key,
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  author_email text not null check (author_email = lower(author_email) and length(author_email) between 3 and 200),
  author_label text not null default '' check (length(author_label) <= 200),  -- снимок подписи на момент отправки
  client_id uuid not null,        -- от клиента: повтор отправки не создаёт второе сообщение
  body text not null default '' check (length(body) <= 4000),
  photo_path text check (photo_path is null or length(photo_path) <= 200),
  had_photo boolean not null default false,  -- для лимита 30 фото в сутки (photo_path обнуляется при удалении и чистке)
  reply_to bigint references public.chat_messages(id) on delete set null,
  pinned boolean not null default false,
  touched_rev bigint not null default 0,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by text check (deleted_by is null or length(deleted_by) <= 200),
  deleted_body text check (deleted_body is null or length(deleted_body) <= 4000),  -- видит только владелец
  created_at timestamptz not null default now(),
  constraint chat_messages_pin_chk check (not (pinned and deleted_at is not null)),
  constraint chat_messages_deleted_chk check (deleted_at is null or (body = '' and photo_path is null))
);
create index if not exists chat_messages_thread_idx on public.chat_messages (thread_id, id);
create index if not exists chat_messages_photo_age_idx on public.chat_messages (created_at) where photo_path is not null;
create index if not exists chat_messages_author_idx on public.chat_messages (author_email, created_at);
create index if not exists chat_messages_touched_idx on public.chat_messages (thread_id, touched_rev) where touched_rev > 0;
create index if not exists chat_messages_pinned_idx on public.chat_messages (thread_id) where pinned;
create unique index if not exists chat_messages_client_uniq on public.chat_messages (thread_id, author_email, client_id);
create unique index if not exists chat_messages_photo_uniq on public.chat_messages (photo_path) where photo_path is not null;
create index if not exists chat_messages_reply_idx on public.chat_messages (reply_to) where reply_to is not null;  -- on delete set null

create table if not exists public.chat_reads (
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 200),
  last_id bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (thread_id, email)
);

-- пути фото удалённых и очищенных (90 дней) сообщений: объекты в хранилище остаются, их удаляет владелец с сайта
create table if not exists public.chat_files_trash (
  path text primary key check (length(path) <= 200),
  created_at timestamptz not null default now()
);

-- общая беседа — одна
insert into public.chat_threads (kind) values ('all') on conflict do nothing;

-- Realtime не нужен: таблицы чата не должны быть в публикации supabase_realtime
do $$
declare t text;
begin
  foreach t in array array['chat_threads', 'chat_messages', 'chat_reads', 'chat_files_trash'] loop
    if exists (select 1 from pg_publication_tables p where p.pubname = 'supabase_realtime' and p.schemaname = 'public' and p.tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;

-- ===== 3. Контекст и видимость =====
-- Вошедший: активный член с правом chat (owner/admin — всегда). Иначе 42501 «Нет доступа к чату».
create or replace function public.chat_ctx(out o_email text, out o_role text, out o_admin boolean, out o_owner boolean,
                                           out o_point text, out o_pts text[])
language plpgsql stable security definer set search_path = '' as $$
declare pr jsonb;
begin
  o_email := lower(coalesce(auth.jwt()->>'email', ''));
  if o_email = '' then raise exception 'Нет доступа к чату' using errcode = '42501'; end if;
  select m.role, nullif(btrim(m.point), ''), public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb))
    into o_role, o_point, pr from public.members m where lower(m.email) = o_email and m.active limit 1;
  if o_role is null then raise exception 'Нет доступа к чату' using errcode = '42501'; end if;
  o_admin := o_role in ('owner', 'admin');
  o_owner := o_role = 'owner';
  if not o_admin and not public.perm_on(pr, 'chat') then raise exception 'Нет доступа к чату' using errcode = '42501'; end if;
  if o_admin then
    o_point := null; o_pts := '{}'::text[];
  else
    o_pts := coalesce(array(select distinct btrim(v) from unnest(public.limited_points()) v
                            where v is not null and btrim(v) <> ''), '{}'::text[]);
  end if;
end $$;

create or replace function public.chat_is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
    where lower(m.email) = lower(coalesce(auth.jwt()->>'email', '')) and m.role = 'owner' and m.active)
$$;

-- Точка закрыта (settings/sales.closed: точка → последняя рабочая дата; закрыта, если сегодня по Ташкенту позже)
create or replace function public.chat_point_closed(p_point text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (d.data->'closed'->>p_point) ~ '^\d{4}-\d\d-\d\d$'
       and to_char((now() at time zone 'Asia/Tashkent')::date, 'YYYY-MM-DD') > (d.data->'closed'->>p_point)
    from public.docs d
    where d.col = 'settings' and d.id = 'sales' and jsonb_typeof(d.data->'closed') = 'object'), false)
$$;

-- Беседа в архиве: ручная пометка; точка закрыта; dm — сотрудник выключен или стал owner/admin,
-- либо ведущий беседу больше не активный owner/admin.
create or replace function public.chat_arch(p_kind text, p_point text, p_owner text, p_peer text, p_archived boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_archived, false)
      or (p_kind = 'point' and public.chat_point_closed(p_point))
      or (p_kind = 'dm' and (
            not exists (select 1 from public.members m where lower(m.email) = p_peer and m.active and m.role not in ('owner', 'admin'))
         or not exists (select 1 from public.members m where lower(m.email) = p_owner and m.active and m.role in ('owner', 'admin'))))
$$;

-- Видна ли беседа (p_arch — уже посчитанный архив). Право chat проверяет вызывающая функция (chat_ctx).
create or replace function public.chat_vis(p_kind text, p_point text, p_owner text, p_peer text, p_arch boolean,
                                           p_email text, p_pts text[], p_admin boolean, p_is_owner boolean)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(case p_kind
    when 'all' then true
    when 'point' then p_admin or (not p_arch and exists (select 1 from unnest(coalesce(p_pts, '{}'::text[])) v
                                                          where btrim(v) = btrim(p_point)))
    when 'dm' then p_is_owner or (p_admin and p_owner = p_email) or (not p_admin and not p_arch and p_peer = p_email)
    else false end, false)
$$;

-- Можно ли писать (вместе с chat_vis): не архив; точка — только основная (точки просмотра — чтение);
-- dm — ведущий owner/admin или сам сотрудник (владелец читает dm админа, но не пишет в него).
create or replace function public.chat_wr(p_kind text, p_point text, p_owner text, p_peer text, p_arch boolean,
                                          p_email text, p_main text, p_admin boolean)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(not p_arch and case p_kind
    when 'all' then true
    when 'point' then p_admin or (p_main is not null and btrim(p_point) = btrim(p_main))
    when 'dm' then (p_admin and p_owner = p_email) or (not p_admin and p_peer = p_email)
    else false end, false)
$$;

-- Беседа для RPC: видна (и доступна для записи при p_write) или 42501.
create or replace function public.chat_thread_check(p_thread uuid, p_write boolean, p_email text, p_admin boolean,
                                                    p_owner boolean, p_point text, p_pts text[])
returns public.chat_threads language plpgsql stable security definer set search_path = '' as $$
declare t public.chat_threads; a boolean;
begin
  select x.* into t from public.chat_threads x where x.id = p_thread;
  if not found then raise exception 'Нет доступа к этой беседе' using errcode = '42501'; end if;
  a := public.chat_arch(t.kind, t.point, t.owner_email, t.peer_email, t.archived);
  if not public.chat_vis(t.kind, t.point, t.owner_email, t.peer_email, a, p_email, p_pts, p_admin, p_owner) then
    raise exception 'Нет доступа к этой беседе' using errcode = '42501';
  end if;
  if p_write and not public.chat_wr(t.kind, t.point, t.owner_email, t.peer_email, a, p_email, p_point, p_admin) then
    raise exception 'В эту беседу писать нельзя' using errcode = '42501';
  end if;
  return t;
end $$;

-- Для политик хранилища и RLS (без исключений): видна / доступна для записи вошедшему
create or replace function public.chat_thread_visible(p_thread uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  if p_thread is null then return false; end if;
  begin c := public.chat_ctx(); exception when insufficient_privilege then return false; end;
  perform public.chat_thread_check(p_thread, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  return true;
exception when insufficient_privilege then return false;
end $$;

create or replace function public.chat_thread_writable(p_thread uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  if p_thread is null then return false; end if;
  begin c := public.chat_ctx(); exception when insufficient_privilege then return false; end;
  perform public.chat_thread_check(p_thread, true, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  return true;
exception when insufficient_privilege then return false;
end $$;

-- RLS прямого чтения: только owner/admin и только видимые им беседы
create or replace function public.chat_rls_thread(p_thread uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() and public.chat_thread_visible(p_thread)
$$;

-- ===== 4. Подписи и выдача сообщений =====
-- Подпись автора для читателя: «Вы»; «Владелец»/«Админ» (по текущей роли); имя из members.label (без «@»);
-- иначе роль по-русски + точка («Продавец Премиум»); удалённый из members — снимок, иначе «Сотрудник».
create or replace function public.chat_label(p_author text, p_snap text, p_viewer text)
returns text language sql stable security definer set search_path = '' as $$
  select case when coalesce(p_viewer, '') <> '' and p_author = p_viewer then 'Вы'
    else coalesce((
      select case m.role when 'owner' then 'Владелец' when 'admin' then 'Админ'
        else coalesce(
          nullif(case when position('@' in coalesce(m.label, '')) = 0 then left(btrim(coalesce(m.label, '')), 100) end, ''),
          case m.role when 'cashier' then 'Кассир' when 'seller' then 'Продавец' when 'marketer' then 'Маркетолог' else 'Сотрудник' end
            || coalesce(' ' || nullif(btrim(m.point), ''), '')) end
      from public.members m where lower(m.email) = p_author limit 1),
      nullif(case when position('@' in coalesce(p_snap, '')) = 0 then p_snap end, ''), 'Сотрудник') end
$$;

-- Сообщение для читателя. Удалённое — body '' и без фото; deleted_body — только владельцу.
create or replace function public.chat_msg_json(m public.chat_messages, p_viewer text, p_owner boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id,
    'thread_id', m.thread_id,
    'author_label', public.chat_label(m.author_email, m.author_label, p_viewer),
    'mine', m.author_email = p_viewer,
    'body', case when m.deleted_at is null then m.body else '' end,
    'photo_path', case when m.deleted_at is null then m.photo_path end,
    'reply', (select jsonb_build_object(
                'id', r.id,
                'author_label', public.chat_label(r.author_email, r.author_label, p_viewer),
                'body', case when r.deleted_at is null then left(r.body, 120) else '' end,
                'has_photo', r.deleted_at is null and r.photo_path is not null,
                'deleted', r.deleted_at is not null)
              from public.chat_messages r where r.id = m.reply_to and r.thread_id = m.thread_id),
    'pinned', m.pinned,
    'edited_at', m.edited_at,
    'deleted_at', m.deleted_at,
    'created_at', m.created_at)
  || case when p_owner and m.deleted_at is not null then jsonb_build_object('deleted_body', m.deleted_body) else '{}'::jsonb end
$$;

-- Текст сообщения: \r\n → \n, таб → пробел, без управляющих символов (кроме \n) и знаков смены направления, обрезка краёв.
create or replace function public.chat_clean_body(p text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(replace(replace(coalesce(p, ''), E'\r\n', E'\n'), E'\t', ' '),
                 E'[\\x01-\\x09\\x0b-\\x1f\\x7f]', '', 'g'),
               E'[\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069]', '', 'g'), E' \n')
$$;

-- Непрочитанное «с нуля»: всё до последних 3 дней считается прочитанным (новый сотрудник не получит «500+»)
create or replace function public.chat_baseline(p_thread uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(max(m.id), 0) from public.chat_messages m
  where m.thread_id = p_thread and m.created_at < now() - interval '3 days'
$$;

create or replace function public.chat_bump(p_thread uuid)
returns bigint language sql security definer set search_path = '' as $$
  update public.chat_threads set rev = rev + 1 where id = p_thread returning rev
$$;

-- Путь объекта строго chat/<uuid беседы>/<имя [A-Za-z0-9._-], до 120 знаков, без «..»>
create or replace function public.chat_path_thread(p_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when p_name ~ '^chat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{1,120}$'
               and position('..' in p_name) = 0
    then substr(p_name, 6, 36)::uuid end
$$;

-- ===== 5. Список бесед =====
-- Создаёт недостающие беседы (общая; точки сотрудника из limited_points(); у owner/admin — точки активных
-- сотрудников, основные и просмотра; закрытые точки — нет) и записи chat_reads; отдаёт видимые беседы.
-- У owner/admin беседа точки показывается, если у точки есть активные сотрудники или в ней есть сообщения.
create or replace function public.chat_list(p_email text, p_admin boolean, p_owner boolean, p_point text, p_pts text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ids uuid[]; res jsonb; host text;
begin
  insert into public.chat_threads (kind)
    select 'all' where not exists (select 1 from public.chat_threads t where t.kind = 'all')
    on conflict do nothing;
  insert into public.chat_threads (kind, point)
    select 'point', s.p from (
      select distinct btrim(x) p
      from unnest(case when p_admin then array(
               select m.point from public.members m
               where m.active and m.role not in ('owner', 'admin') and m.point is not null
               union all
               select v from public.members m, unnest(coalesce(m.view_points, '{}'::text[])) v
               where m.active and m.role not in ('owner', 'admin'))
             else coalesce(p_pts, '{}'::text[]) end) x
      where x is not null and btrim(x) <> '' and length(btrim(x)) <= 100) s
    where not exists (select 1 from public.chat_threads t where t.kind = 'point' and btrim(t.point) = s.p)
      and not public.chat_point_closed(s.p)
    on conflict do nothing;

  select coalesce(array_agg(t.id), '{}'::uuid[]) into ids
  from public.chat_threads t
  where public.chat_vis(t.kind, t.point, t.owner_email, t.peer_email,
                        public.chat_arch(t.kind, t.point, t.owner_email, t.peer_email, t.archived),
                        p_email, p_pts, p_admin, p_owner)
    and (t.kind <> 'point' or not p_admin
         or exists (select 1 from public.members m where m.active and m.role not in ('owner', 'admin')
                    and (btrim(m.point) = btrim(t.point)
                         or exists (select 1 from unnest(coalesce(m.view_points, '{}'::text[])) v where btrim(v) = btrim(t.point))))
         or exists (select 1 from public.chat_messages x where x.thread_id = t.id));

  insert into public.chat_reads (thread_id, email, last_id)
    select i, p_email, public.chat_baseline(i) from unnest(ids) i
    where not exists (select 1 from public.chat_reads r where r.thread_id = i and r.email = p_email)
    on conflict do nothing;

  select coalesce(jsonb_agg(o.j order by o.arch, o.lt desc nulls last, o.ko, o.ttl), '[]'::jsonb) into res
  from (
    select q.arch, l.created_at lt, case q.kind when 'all' then 0 when 'point' then 1 else 2 end ko, q.ttl,
      jsonb_build_object(
        'id', q.id, 'kind', q.kind, 'point', q.point,
        'peer_email', case when p_admin then q.peer_email end,
        'title', q.ttl, 'archived', q.arch,
        'can_write', public.chat_wr(q.kind, q.point, q.owner_email, q.peer_email, q.arch, p_email, p_point, p_admin),
        'virtual', false, 'rev', q.rev,
        'last', case when l.id is null then null else jsonb_build_object(
                  'id', l.id, 'body', left(l.body, 200),
                  'author_label', public.chat_label(l.author_email, l.author_label, p_email),
                  'created_at', l.created_at, 'has_photo', l.photo_path is not null) end,
        'unread', (select count(*) from public.chat_messages m
                   where m.thread_id = q.id and m.deleted_at is null and m.author_email <> p_email
                     and m.id > coalesce(r.last_id, public.chat_baseline(q.id)))) j
    from (
      select t.*, public.chat_arch(t.kind, t.point, t.owner_email, t.peer_email, t.archived) arch,
        case t.kind when 'all' then 'Общая' when 'point' then t.point
          else case when p_admin
                 then public.chat_label(t.peer_email, null, '')
                      || case when t.owner_email <> p_email then ' · ' || public.chat_label(t.owner_email, null, '') else '' end
                 else public.chat_label(t.owner_email, null, '')
                      || coalesce((select ' · ' || nullif(left(btrim(m.label), 100), '') from public.members m
                                   where lower(m.email) = t.owner_email and m.role = 'admin'
                                     and position('@' in coalesce(m.label, '')) = 0 limit 1), '') end end ttl
      from public.chat_threads t where t.id = any(ids)) q
    left join lateral (select m.id, m.body, m.author_email, m.author_label, m.created_at, m.photo_path
                       from public.chat_messages m where m.thread_id = q.id and m.deleted_at is null
                       order by m.id desc limit 1) l on true
    left join public.chat_reads r on r.thread_id = q.id and r.email = p_email
  ) o;

  -- сотруднику: «Владелец», пока личная беседа с владельцем не создана (создаёт chat_open_dm или первое сообщение)
  if not p_admin then
    select lower(m.email) into host from public.members m where m.role = 'owner' and m.active limit 1;
    if host is not null and not exists (select 1 from public.chat_threads t
                                        where t.kind = 'dm' and t.owner_email = host and t.peer_email = p_email) then
      res := res || jsonb_build_array(jsonb_build_object(
        'id', null::uuid, 'kind', 'dm', 'point', null::text, 'peer_email', null::text, 'title', 'Владелец',
        'archived', false, 'can_write', true, 'virtual', true, 'rev', 0, 'last', null::jsonb, 'unread', 0));
    end if;
  end if;
  return res;
end $$;

-- Сумма непрочитанного по видимым беседам (без своих и удалённых); ничего не создаёт.
create or replace function public.chat_unread_total(p_email text, p_admin boolean, p_owner boolean, p_pts text[])
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum((
      select count(*) from public.chat_messages m
      where m.thread_id = t.id and m.deleted_at is null and m.author_email <> p_email
        and m.id > coalesce((select r.last_id from public.chat_reads r where r.thread_id = t.id and r.email = p_email),
                            public.chat_baseline(t.id)))), 0)::int
  from public.chat_threads t
  where public.chat_vis(t.kind, t.point, t.owner_email, t.peer_email,
                        public.chat_arch(t.kind, t.point, t.owner_email, t.peer_email, t.archived),
                        p_email, p_pts, p_admin, p_owner)
$$;

-- Личная беседа: сотрудник — с владельцем (p_peer нельзя); owner/admin — с сотрудником p_peer (не owner/admin,
-- активным, с правом chat). Находит или создаёт, возвращает id.
create or replace function public.chat_dm_ensure(p_email text, p_admin boolean, p_peer text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare host text; peer text; pr record; tid uuid;
begin
  if not p_admin then
    if nullif(btrim(coalesce(p_peer, '')), '') is not null and lower(btrim(p_peer)) <> p_email then
      raise exception 'Личные беседы — только с владельцем или админом' using errcode = '42501';
    end if;
    select lower(m.email) into host from public.members m where m.role = 'owner' and m.active limit 1;
    if host is null then raise exception 'Владелец не найден'; end if;
    peer := p_email;
  else
    peer := lower(btrim(coalesce(p_peer, '')));
    if peer = '' then raise exception 'Укажите сотрудника'; end if;
    if peer = p_email then raise exception 'Личные беседы — только с сотрудником' using errcode = '42501'; end if;
    select m.role, m.active, public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)) perms
      into pr from public.members m where lower(m.email) = peer limit 1;
    if not found or not pr.active then raise exception 'Сотрудник не найден или выключен'; end if;
    if pr.role in ('owner', 'admin') then raise exception 'Личные беседы — только с сотрудником' using errcode = '42501'; end if;
    if not public.perm_on(pr.perms, 'chat') then raise exception 'У сотрудника нет доступа к чату'; end if;
    host := p_email;
  end if;
  insert into public.chat_threads (kind, owner_email, peer_email) values ('dm', host, peer) on conflict do nothing;
  select t.id into tid from public.chat_threads t where t.kind = 'dm' and t.owner_email = host and t.peer_email = peer;
  return tid;
end $$;

-- ===== 6. RPC =====
create or replace function public.chat_threads()
returns json language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  c := public.chat_ctx();
  return public.chat_list(c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts)::json;
end $$;

-- Один вызов опроса: список бесед, бейдж, новые сообщения открытой беседы, изменённые (правки, удаления, закрепы),
-- закрепы. Беседа стала недоступна — gone: true (без исключения; 42501 только если отключён весь чат).
create or replace function public.chat_poll(p_thread uuid default null, p_after bigint default null, p_rev bigint default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; th jsonb; t public.chat_threads; msgs jsonb := '[]'; chg jsonb := '[]'; pins jsonb := '[]'; tot int;
        rv bigint; cut bigint;
begin
  c := public.chat_ctx();
  th := public.chat_list(c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  tot := public.chat_unread_total(c.o_email, c.o_admin, c.o_owner, c.o_pts);
  if p_thread is null then
    return json_build_object('threads', th, 'unread', tot, 'messages', '[]'::json, 'changed', '[]'::json,
                             'rev', null, 'pins', '[]'::json, 'gone', false);
  end if;
  begin
    t := public.chat_thread_check(p_thread, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  exception when insufficient_privilege then
    return json_build_object('threads', th, 'unread', tot, 'messages', '[]'::json, 'changed', '[]'::json,
                             'rev', null, 'pins', '[]'::json, 'gone', true);
  end;
  if p_after is null then
    select coalesce(jsonb_agg(public.chat_msg_json(m, c.o_email, c.o_owner) order by m.id), '[]') into msgs
    from public.chat_messages m
    where m.id in (select x.id from public.chat_messages x where x.thread_id = t.id order by x.id desc limit 50);
  else
    select coalesce(jsonb_agg(public.chat_msg_json(m, c.o_email, c.o_owner) order by m.id), '[]') into msgs
    from public.chat_messages m
    where m.id in (select x.id from public.chat_messages x where x.thread_id = t.id and x.id > p_after order by x.id limit 100);
  end if;
  rv := t.rev;
  if p_rev is not null and p_rev < t.rev then
    -- до 200 по возрастанию touched_rev; набралось 200 — rev = ревизия 200-го (берутся и остальные сообщения этой же
    -- ревизии, чтобы чистка фото одной ревизией не резалась пополам), остальное клиент дочитает следующим опросом
    select x.touched_rev into cut from public.chat_messages x
      where x.thread_id = t.id and x.touched_rev > p_rev order by x.touched_rev offset 199 limit 1;
    select coalesce(jsonb_agg(public.chat_msg_json(m, c.o_email, c.o_owner) order by m.id), '[]') into chg
    from public.chat_messages m
    where m.thread_id = t.id and m.touched_rev > p_rev and (cut is null or m.touched_rev <= cut);
    if cut is not null then rv := cut; end if;
  end if;
  select coalesce(jsonb_agg(public.chat_msg_json(m, c.o_email, c.o_owner) order by m.id), '[]') into pins
  from public.chat_messages m where m.thread_id = t.id and m.pinned and m.deleted_at is null;
  return json_build_object('threads', th, 'unread', tot, 'messages', msgs, 'changed', chg,
                           'rev', rv, 'pins', pins, 'gone', false);
end $$;

-- Страница сообщений по возрастанию id: последние; до p_before; или вокруг p_around (для перехода к цитате).
create or replace function public.chat_messages(p_thread uuid, p_before bigint default null, p_limit int default 50,
                                                p_around bigint default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; t public.chat_threads; lim int := coalesce(p_limit, 50); half int; res jsonb;
begin
  c := public.chat_ctx();
  t := public.chat_thread_check(p_thread, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  if lim < 1 or lim > 100 then raise exception 'Размер страницы: от 1 до 100'; end if;
  if p_around is not null then
    if not exists (select 1 from public.chat_messages x where x.id = p_around and x.thread_id = t.id) then
      raise exception 'Сообщение не найдено';
    end if;
    half := greatest(lim / 2, 1);
    select coalesce(jsonb_agg(public.chat_msg_json(m, c.o_email, c.o_owner) order by m.id), '[]') into res
    from public.chat_messages m
    where m.id in (select x.id from public.chat_messages x where x.thread_id = t.id and x.id <= p_around order by x.id desc limit half)
       or m.id in (select x.id from public.chat_messages x where x.thread_id = t.id and x.id > p_around order by x.id limit lim - half);
  else
    select coalesce(jsonb_agg(public.chat_msg_json(m, c.o_email, c.o_owner) order by m.id), '[]') into res
    from public.chat_messages m
    where m.id in (select x.id from public.chat_messages x
                   where x.thread_id = t.id and (p_before is null or x.id < p_before) order by x.id desc limit lim);
  end if;
  return res::json;
end $$;

-- Личная беседа: сотрудник — с владельцем; owner/admin — с сотрудником p_peer.
create or replace function public.chat_open_dm(p_peer text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; tid uuid;
begin
  c := public.chat_ctx();
  tid := public.chat_dm_ensure(c.o_email, c.o_admin, p_peer);
  perform public.chat_thread_check(tid, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  return json_build_object('id', tid);
end $$;

-- Отправка. p_thread null: сотрудник → dm с владельцем; owner/admin + p_peer → dm с сотрудником.
-- p_client_id обязателен: повтор с тем же client_id возвращает уже созданное сообщение (dup: true).
-- Лимиты для сотрудников: 300 сообщений и 30 фото в сутки (по Ташкенту); owner/admin — без лимита.
create or replace function public.chat_send(p_thread uuid, p_body text, p_client_id uuid, p_photo text default null,
                                            p_reply bigint default null, p_peer text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; t public.chat_threads; tid uuid; b text; mid bigint; md jsonb; rp record; day0 timestamptz;
        uid text := auth.uid()::text; lbl text;
begin
  c := public.chat_ctx();
  if p_client_id is null then raise exception 'Нужен client_id'; end if;
  if nullif(btrim(coalesce(p_peer, '')), '') is not null and not c.o_admin then
    raise exception 'Личные беседы — только с владельцем или админом' using errcode = '42501';
  end if;
  if p_thread is null then
    if p_photo is not null then raise exception 'Сначала откройте беседу'; end if;
    tid := public.chat_dm_ensure(c.o_email, c.o_admin, p_peer);
  else
    tid := p_thread;
  end if;
  t := public.chat_thread_check(tid, true, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);

  -- повтор отправки
  select m.id into mid from public.chat_messages m
    where m.thread_id = t.id and m.author_email = c.o_email and m.client_id = p_client_id;
  if found then return json_build_object('id', mid, 'thread_id', t.id, 'dup', true); end if;

  if length(p_body) > 16000 then raise exception 'Сообщение длиннее 4000 знаков'; end if;  -- до очистки: огромный ввод
  b := public.chat_clean_body(p_body);
  if length(b) > 4000 then raise exception 'Сообщение длиннее 4000 знаков'; end if;
  if b = '' and p_photo is null then raise exception 'Пустое сообщение'; end if;

  day0 := date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent';
  -- лимиты без гонки: параллельные отправки одного сотрудника считаются по очереди (замок до конца транзакции)
  if not c.o_admin then perform pg_advisory_xact_lock(hashtext('chat:' || c.o_email)); end if;
  if not c.o_admin and (select count(*) from public.chat_messages m
                        where m.author_email = c.o_email and m.created_at >= day0) >= 300 then
    raise exception 'Лимит: 300 сообщений в сутки';
  end if;

  if p_photo is not null then
    if public.chat_path_thread(p_photo) is distinct from t.id then raise exception 'Фото не от этой беседы'; end if;
    if exists (select 1 from public.chat_messages m where m.photo_path = p_photo)
       or exists (select 1 from public.chat_files_trash x where x.path = p_photo) then
      raise exception 'Фото уже использовано';
    end if;
    if uid is null then raise exception 'Фото не найдено — загрузите ещё раз'; end if;
    select o.metadata into md from storage.objects o
      where o.bucket_id = 'chat-files' and o.name = p_photo and o.owner_id = uid;
    if not found then raise exception 'Фото не найдено — загрузите ещё раз'; end if;
    if coalesce(md->>'mimetype', '') not in ('image/jpeg', 'image/png', 'image/webp') then
      raise exception 'Фото: только JPEG, PNG или WebP';
    end if;
    if not c.o_admin and (select count(*) from public.chat_messages m
                          where m.author_email = c.o_email and m.had_photo and m.created_at >= day0) >= 30 then
      raise exception 'Лимит: 30 фото в сутки';
    end if;
  end if;

  if p_reply is not null then
    select m.id, m.deleted_at into rp from public.chat_messages m where m.id = p_reply and m.thread_id = t.id;
    if not found then raise exception 'Сообщение не найдено'; end if;
    if rp.deleted_at is not null then raise exception 'Нельзя ответить на удалённое сообщение'; end if;
  end if;

  lbl := public.chat_label(c.o_email, null, '');
  insert into public.chat_messages (thread_id, author_email, author_label, client_id, body, photo_path, had_photo, reply_to)
    values (t.id, c.o_email, lbl, p_client_id, b, p_photo, p_photo is not null, p_reply)
    on conflict (thread_id, author_email, client_id) do nothing
    returning id into mid;
  if mid is null then
    select m.id into mid from public.chat_messages m
      where m.thread_id = t.id and m.author_email = c.o_email and m.client_id = p_client_id;
    return json_build_object('id', mid, 'thread_id', t.id, 'dup', true);
  end if;
  return json_build_object('id', mid, 'thread_id', t.id, 'dup', false);
end $$;

-- Правка: только своё, не позже 15 минут, не удалённое, в беседе, куда можно писать. Чужое не правит никто.
create or replace function public.chat_edit(p_id bigint, p_body text)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; m public.chat_messages; b text; rv bigint; ts timestamptz;
begin
  c := public.chat_ctx();
  select x.* into m from public.chat_messages x where x.id = p_id for update;
  if not found then raise exception 'Сообщение не найдено'; end if;
  begin
    perform public.chat_thread_check(m.thread_id, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  exception when insufficient_privilege then raise exception 'Сообщение не найдено'; end;
  if m.author_email <> c.o_email then raise exception 'Можно править только своё сообщение' using errcode = '42501'; end if;
  perform public.chat_thread_check(m.thread_id, true, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  if m.deleted_at is not null then raise exception 'Сообщение удалено'; end if;
  if now() > m.created_at + interval '15 minutes' then raise exception 'Можно править только 15 минут'; end if;
  if length(p_body) > 16000 then raise exception 'Сообщение длиннее 4000 знаков'; end if;  -- до очистки: огромный ввод
  b := public.chat_clean_body(p_body);
  if length(b) > 4000 then raise exception 'Сообщение длиннее 4000 знаков'; end if;
  if b = '' and m.photo_path is null then raise exception 'Пустое сообщение'; end if;
  if b = m.body then return json_build_object('id', m.id, 'edited_at', m.edited_at); end if;
  rv := public.chat_bump(m.thread_id);
  update public.chat_messages set body = b, edited_at = now(), touched_rev = rv where id = m.id returning edited_at into ts;
  return json_build_object('id', m.id, 'edited_at', ts);
end $$;

-- Удаление: своё (без срока); владелец — любое в видимой беседе; админ — любое в видимой беседе, кроме сообщений
-- владельца и других админов (по текущей роли автора в members). Текст — в deleted_body (видит владелец),
-- фото — в корзину chat_files_trash; закреп снимается. Возвращает путь фото, чтобы клиент удалил файл.
create or replace function public.chat_delete(p_id bigint)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; m public.chat_messages; rv bigint;
begin
  c := public.chat_ctx();
  select x.* into m from public.chat_messages x where x.id = p_id for update;
  if not found then raise exception 'Сообщение не найдено'; end if;
  begin
    perform public.chat_thread_check(m.thread_id, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  exception when insufficient_privilege then raise exception 'Сообщение не найдено'; end;
  if m.author_email <> c.o_email and not c.o_admin then
    raise exception 'Можно удалить только своё сообщение' using errcode = '42501';
  end if;
  if m.author_email <> c.o_email and not c.o_owner
     and exists (select 1 from public.members x where lower(x.email) = m.author_email and x.role in ('owner', 'admin')) then
    raise exception 'Сообщения владельца и админов удаляет только автор или владелец' using errcode = '42501';
  end if;
  if m.deleted_at is not null then return json_build_object('id', m.id, 'deleted', true, 'photo_path', null); end if;
  if m.photo_path is not null then
    insert into public.chat_files_trash (path) values (m.photo_path) on conflict do nothing;
  end if;
  rv := public.chat_bump(m.thread_id);
  update public.chat_messages
    set deleted_at = now(), deleted_by = c.o_email, deleted_body = m.body, body = '', photo_path = null,
        pinned = false, touched_rev = rv
    where id = m.id;
  return json_build_object('id', m.id, 'deleted', true, 'photo_path', m.photo_path);
end $$;

-- Закреп: только owner/admin, не больше 10 на беседу, удалённое не закрепить.
create or replace function public.chat_pin(p_id bigint, p_on boolean)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; m public.chat_messages; rv bigint; onv boolean := coalesce(p_on, false);
begin
  c := public.chat_ctx();
  if not c.o_admin then raise exception 'Только владелец или админ' using errcode = '42501'; end if;
  select x.* into m from public.chat_messages x where x.id = p_id for update;
  if not found then raise exception 'Сообщение не найдено'; end if;
  begin
    perform public.chat_thread_check(m.thread_id, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  exception when insufficient_privilege then raise exception 'Сообщение не найдено'; end;
  if m.pinned = onv then return json_build_object('id', m.id, 'pinned', onv); end if;
  if onv then
    if m.deleted_at is not null then raise exception 'Удалённое не закрепить'; end if;
    perform 1 from public.chat_threads t where t.id = m.thread_id for update;  -- лимит без гонки
    if (select count(*) from public.chat_messages x where x.thread_id = m.thread_id and x.pinned) >= 10 then
      raise exception 'Не больше 10 закреплённых';
    end if;
  end if;
  rv := public.chat_bump(m.thread_id);
  update public.chat_messages set pinned = onv, touched_rev = rv where id = m.id;
  return json_build_object('id', m.id, 'pinned', onv);
end $$;

-- Прочитано до p_last (не дальше последнего сообщения беседы, назад не двигается).
create or replace function public.chat_read(p_thread uuid, p_last bigint)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; t public.chat_threads; mx bigint; v bigint; res bigint;
begin
  c := public.chat_ctx();
  t := public.chat_thread_check(p_thread, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  select coalesce(max(m.id), 0) into mx from public.chat_messages m where m.thread_id = t.id;
  v := least(greatest(coalesce(p_last, 0), 0), mx);
  insert into public.chat_reads (thread_id, email, last_id, updated_at)
    values (t.id, c.o_email, greatest(v, public.chat_baseline(t.id)), now())
    on conflict (thread_id, email) do update
      set last_id = greatest(public.chat_reads.last_id, excluded.last_id), updated_at = now()
    returning last_id into res;
  return json_build_object('last_id', res);
end $$;

create or replace function public.chat_unread()
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  c := public.chat_ctx();
  return json_build_object('total', public.chat_unread_total(c.o_email, c.o_admin, c.o_owner, c.o_pts));
end $$;

-- Сотрудники для личных бесед (owner/admin): без owner/admin, без секретов; dm_id — своя беседа с ним, если есть.
create or replace function public.chat_people()
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; res json;
begin
  c := public.chat_ctx();
  if not c.o_admin then raise exception 'Только владелец или админ' using errcode = '42501'; end if;
  select coalesce(json_agg(json_build_object(
      'email', lower(m.email), 'label', public.chat_label(lower(m.email), null, ''), 'point', m.point, 'role', m.role,
      'active', m.active,
      'chat', public.perm_on(public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)), 'chat'),
      'dm_id', (select t.id from public.chat_threads t
                where t.kind = 'dm' and t.owner_email = c.o_email and t.peer_email = lower(m.email)))
    order by m.active desc, m.point nulls last, lower(m.email)), '[]'::json) into res
  from public.members m where m.role not in ('owner', 'admin');
  return res;
end $$;

-- ===== 7. Чистка фото =====
-- Фото сообщений старше 90 дней: путь → chat_files_trash, photo_path = null (беседе rev +1, чтобы сайт обновил ленту).
-- Вызывает pg_cron и chat_trash_list (запасной путь, если pg_cron нет). Объекты хранилища SQL не удаляет.
create or replace function public.chat_prune()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; rv bigint; n int := 0; k int;
begin
  for r in select distinct m.thread_id from public.chat_messages m
           where m.photo_path is not null and m.created_at < now() - interval '90 days' loop
    -- порядок замков как в chat_delete/chat_edit/chat_pin: сначала строки сообщений, потом беседа (chat_bump)
    perform 1 from public.chat_messages m
      where m.thread_id = r.thread_id and m.photo_path is not null and m.created_at < now() - interval '90 days'
      order by m.id for update;
    if not found then continue; end if;
    rv := public.chat_bump(r.thread_id);
    insert into public.chat_files_trash (path)
      select m.photo_path from public.chat_messages m
      where m.thread_id = r.thread_id and m.photo_path is not null and m.created_at < now() - interval '90 days'
      on conflict do nothing;
    update public.chat_messages m set photo_path = null, touched_rev = rv
      where m.thread_id = r.thread_id and m.photo_path is not null and m.created_at < now() - interval '90 days';
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end $$;

-- Владелец: пути к удалению из хранилища (сначала чистка 90 дней; записи без объекта в хранилище убираются).
create or replace function public.chat_trash_list()
returns json language plpgsql security definer set search_path = '' as $$
declare c record; res json;
begin
  c := public.chat_ctx();
  if not c.o_owner then raise exception 'Только владелец' using errcode = '42501'; end if;
  perform public.chat_prune();
  delete from public.chat_files_trash x
    where not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = x.path);
  select coalesce(json_agg(s.path order by s.created_at), '[]'::json) into res
  from (select x.path, x.created_at from public.chat_files_trash x order by x.created_at limit 1000) s;
  return json_build_object('paths', res);
end $$;

-- Владелец: после storage.remove — убрать из корзины пути, объектов которых в хранилище уже нет.
create or replace function public.chat_trash_done(p_paths text[])
returns json language plpgsql security definer set search_path = '' as $$
declare c record; n int;
begin
  c := public.chat_ctx();
  if not c.o_owner then raise exception 'Только владелец' using errcode = '42501'; end if;
  if p_paths is null or cardinality(p_paths) = 0 then return json_build_object('removed', 0); end if;
  if cardinality(p_paths) > 1000 then raise exception 'Не больше 1000 путей за раз'; end if;
  delete from public.chat_files_trash x
    where x.path = any(p_paths)
      and not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = x.path);
  get diagnostics n = row_count;
  return json_build_object('removed', n);
end $$;

-- Владелец: «сироты» — объекты bucket старше суток, не привязанные к сообщению и не в корзине
-- (загрузили, но chat_send не прошёл).
create or replace function public.chat_orphans()
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; res json;
begin
  c := public.chat_ctx();
  if not c.o_owner then raise exception 'Только владелец' using errcode = '42501'; end if;
  select coalesce(json_agg(s.name order by s.created_at), '[]'::json) into res from (
    select o.name, o.created_at from storage.objects o
    where o.bucket_id = 'chat-files' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from public.chat_messages m where m.photo_path = o.name)
      and not exists (select 1 from public.chat_files_trash x where x.path = o.name)
    order by o.created_at limit 1000) s;
  return json_build_object('paths', res);
end $$;

-- ===== 8. Хранилище: bucket и политики =====
-- Загрузка: путь верный, беседа доступна для записи, у сотрудника не больше 30 загрузок за 24 часа.
create or replace function public.chat_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare tid uuid := public.chat_path_thread(p_name); uid text := auth.uid()::text;
begin
  if tid is null or uid is null then return false; end if;
  if not public.chat_thread_writable(tid) then return false; end if;
  if not public.is_admin() and (select count(*) from storage.objects o
      where o.bucket_id = 'chat-files' and o.owner_id = uid and o.created_at > now() - interval '1 day') >= 30 then
    return false;
  end if;
  return true;
end $$;

-- Чтение: владелец — всё; фото неудалённого сообщения видимой беседы; свой ещё не привязанный объект;
-- owner/admin — непривязанный объект видимой беседы (фото удалённого сообщения — чтобы удалить файл).
create or replace function public.chat_obj_readable(p_name text, p_owner text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare uid text := auth.uid()::text; bound boolean;
begin
  if uid is null or p_name is null then return false; end if;
  if public.chat_is_owner() then return true; end if;
  if exists (select 1 from public.chat_messages m
             where m.photo_path = p_name and m.deleted_at is null and public.chat_thread_visible(m.thread_id)) then
    return true;
  end if;
  bound := exists (select 1 from public.chat_messages m where m.photo_path = p_name);
  if bound then return false; end if;
  if p_owner is not null and p_owner = uid and public.chat_path_thread(p_name) is not null then return true; end if;
  return public.is_admin() and public.chat_thread_visible(public.chat_path_thread(p_name));
end $$;

-- Удаление: фото живого сообщения — никому; иначе свой объект, владелец, admin — в видимой беседе.
create or replace function public.chat_obj_deletable(p_name text, p_owner text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare uid text := auth.uid()::text;
begin
  if uid is null or p_name is null then return false; end if;
  if exists (select 1 from public.chat_messages m where m.photo_path = p_name) then return false; end if;
  return (p_owner is not null and p_owner = uid)
      or public.chat_is_owner()
      or (public.is_admin() and public.chat_thread_visible(public.chat_path_thread(p_name)));
end $$;

-- bucket: если вставка в storage.buckets из миграции запрещена — создать вручную (private, 1,5 МБ, jpeg/png/webp)
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('chat-files', 'chat-files', false, 1572864, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                                   allowed_mime_types = excluded.allowed_mime_types;
exception when insufficient_privilege then
  raise notice 'Нет прав на storage.buckets: создайте bucket chat-files вручную (private, 1572864 байт, image/jpeg, image/png, image/webp)';
end $$;

drop policy if exists chat_files_obj_insert on storage.objects;
drop policy if exists chat_files_obj_select on storage.objects;
drop policy if exists chat_files_obj_delete on storage.objects;
create policy chat_files_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.chat_upload_allowed(name));
create policy chat_files_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.chat_obj_readable(name, owner_id));
create policy chat_files_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and public.chat_obj_deletable(name, owner_id));
-- update-политики нет: загрузка только upsert:false

-- ===== 9. RLS и права на таблицы =====
alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reads enable row level security;
alter table public.chat_files_trash enable row level security;
drop policy if exists chat_threads_select_admin on public.chat_threads;
drop policy if exists chat_messages_select_admin on public.chat_messages;
drop policy if exists chat_reads_select_admin on public.chat_reads;
create policy chat_threads_select_admin on public.chat_threads for select to authenticated
  using (public.chat_rls_thread(id));
create policy chat_messages_select_admin on public.chat_messages for select to authenticated
  using (public.chat_rls_thread(thread_id));
create policy chat_reads_select_admin on public.chat_reads for select to authenticated
  using (public.is_admin() and email = lower(coalesce(auth.jwt()->>'email', '')));
-- запись в таблицы — только через RPC; deleted_body напрямую не читается никем (владельцу — через chat_messages/chat_poll)
revoke all on public.chat_threads, public.chat_messages, public.chat_reads, public.chat_files_trash from public, anon, authenticated;
grant select on public.chat_threads, public.chat_reads to authenticated;
grant select (id, thread_id, author_email, author_label, client_id, body, photo_path, had_photo, reply_to, pinned,
              touched_rev, edited_at, deleted_at, deleted_by, created_at) on public.chat_messages to authenticated;
revoke all on sequence public.chat_messages_id_seq from public, anon, authenticated;

-- ===== 10. Права на функции =====
-- внутренние: никому снаружи
revoke all on function public.chat_ctx() from public, anon, authenticated;
revoke all on function public.chat_is_owner() from public, anon, authenticated;
revoke all on function public.chat_point_closed(text) from public, anon, authenticated;
revoke all on function public.chat_arch(text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.chat_vis(text, text, text, text, boolean, text, text[], boolean, boolean) from public, anon, authenticated;
revoke all on function public.chat_wr(text, text, text, text, boolean, text, text, boolean) from public, anon, authenticated;
revoke all on function public.chat_thread_check(uuid, boolean, text, boolean, boolean, text, text[]) from public, anon, authenticated;
revoke all on function public.chat_thread_visible(uuid) from public, anon, authenticated;
revoke all on function public.chat_thread_writable(uuid) from public, anon, authenticated;
revoke all on function public.chat_label(text, text, text) from public, anon, authenticated;
revoke all on function public.chat_msg_json(public.chat_messages, text, boolean) from public, anon, authenticated;
revoke all on function public.chat_clean_body(text) from public, anon, authenticated;
revoke all on function public.chat_baseline(uuid) from public, anon, authenticated;
revoke all on function public.chat_bump(uuid) from public, anon, authenticated;
revoke all on function public.chat_path_thread(text) from public, anon, authenticated;
revoke all on function public.chat_list(text, boolean, boolean, text, text[]) from public, anon, authenticated;
revoke all on function public.chat_unread_total(text, boolean, boolean, text[]) from public, anon, authenticated;
revoke all on function public.chat_dm_ensure(text, boolean, text) from public, anon, authenticated;
revoke all on function public.chat_prune() from public, anon, authenticated;
-- функции политик (вызываются от имени authenticated)
revoke all on function public.chat_rls_thread(uuid) from public, anon;
revoke all on function public.chat_upload_allowed(text) from public, anon;
revoke all on function public.chat_obj_readable(text, text) from public, anon;
revoke all on function public.chat_obj_deletable(text, text) from public, anon;
grant execute on function public.chat_rls_thread(uuid), public.chat_upload_allowed(text),
  public.chat_obj_readable(text, text), public.chat_obj_deletable(text, text) to authenticated;
-- RPC сайта
revoke all on function public.chat_threads() from public, anon;
revoke all on function public.chat_poll(uuid, bigint, bigint) from public, anon;
revoke all on function public.chat_messages(uuid, bigint, int, bigint) from public, anon;
revoke all on function public.chat_open_dm(text) from public, anon;
revoke all on function public.chat_send(uuid, text, uuid, text, bigint, text) from public, anon;
revoke all on function public.chat_edit(bigint, text) from public, anon;
revoke all on function public.chat_delete(bigint) from public, anon;
revoke all on function public.chat_pin(bigint, boolean) from public, anon;
revoke all on function public.chat_read(uuid, bigint) from public, anon;
revoke all on function public.chat_unread() from public, anon;
revoke all on function public.chat_people() from public, anon;
revoke all on function public.chat_trash_list() from public, anon;
revoke all on function public.chat_trash_done(text[]) from public, anon;
revoke all on function public.chat_orphans() from public, anon;
grant execute on function public.chat_threads(), public.chat_poll(uuid, bigint, bigint),
  public.chat_messages(uuid, bigint, int, bigint), public.chat_open_dm(text),
  public.chat_send(uuid, text, uuid, text, bigint, text), public.chat_edit(bigint, text), public.chat_delete(bigint),
  public.chat_pin(bigint, boolean), public.chat_read(uuid, bigint), public.chat_unread(), public.chat_people(),
  public.chat_trash_list(), public.chat_trash_done(text[]), public.chat_orphans() to authenticated;
-- role_perms: как в 20261207_01
revoke all on function public.role_perms(text) from public, anon;
grant execute on function public.role_perms(text) to authenticated;

-- ===== 11. pg_cron: чистка фото в 04:00 Ташкента (23:00 UTC); повтор миграции не дублирует =====
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'chat_prune') then
      perform cron.unschedule('chat_prune');
    end if;
    perform cron.schedule('chat_prune', '0 23 * * *', $c$select public.chat_prune()$c$);
  else
    raise notice 'pg_cron не включён: расписание chat_prune не поставлено (чистку сделает chat_trash_list у владельца)';
  end if;
end $$;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 0) select cron.unschedule('chat_prune');   -- если стоит
-- 1) role_perms — вернуть версию из 20261207_01_view_points.sql (без chat).
-- 2) хранилище: drop policy if exists chat_files_obj_insert on storage.objects;
--    drop policy if exists chat_files_obj_select on storage.objects; drop policy if exists chat_files_obj_delete on storage.objects;
--    объекты bucket chat-files удалить через Storage (Dashboard или API), затем delete from storage.buckets where id = 'chat-files';
-- 2а) политики таблиц (ссылаются на chat_rls_thread — без этого шаг 3 упадёт):
--    drop policy if exists chat_threads_select_admin on public.chat_threads;
--    drop policy if exists chat_messages_select_admin on public.chat_messages;
--    drop policy if exists chat_reads_select_admin on public.chat_reads;
-- 3) drop function if exists public.chat_threads(), public.chat_poll(uuid, bigint, bigint),
--      public.chat_messages(uuid, bigint, int, bigint), public.chat_open_dm(text),
--      public.chat_send(uuid, text, uuid, text, bigint, text), public.chat_edit(bigint, text), public.chat_delete(bigint),
--      public.chat_pin(bigint, boolean), public.chat_read(uuid, bigint), public.chat_unread(), public.chat_people(),
--      public.chat_trash_list(), public.chat_trash_done(text[]), public.chat_orphans(), public.chat_prune(),
--      public.chat_upload_allowed(text), public.chat_obj_readable(text, text), public.chat_obj_deletable(text, text),
--      public.chat_dm_ensure(text, boolean, text), public.chat_unread_total(text, boolean, boolean, text[]),
--      public.chat_list(text, boolean, boolean, text, text[]), public.chat_path_thread(text), public.chat_bump(uuid),
--      public.chat_baseline(uuid), public.chat_clean_body(text), public.chat_msg_json(public.chat_messages, text, boolean),
--      public.chat_label(text, text, text), public.chat_rls_thread(uuid), public.chat_thread_writable(uuid),
--      public.chat_thread_visible(uuid), public.chat_thread_check(uuid, boolean, text, boolean, boolean, text, text[]),
--      public.chat_wr(text, text, text, text, boolean, text, text, boolean),
--      public.chat_vis(text, text, text, text, boolean, text, text[], boolean, boolean),
--      public.chat_arch(text, text, text, text, boolean), public.chat_point_closed(text), public.chat_is_owner(), public.chat_ctx();
-- 4) drop table if exists public.chat_reads, public.chat_files_trash, public.chat_messages, public.chat_threads;
-- 5) members.perms: ключ chat убрать не обязательно (неизвестный ключ ни на что не влияет).
