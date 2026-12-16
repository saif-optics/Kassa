-- Упоминания в чате («@Имя», как в Telegram) — 16.12.2026, решение владельца. Поверх 20261215_01_chat.sql.
-- НЕ ПРИМЕНЯТЬ без проверки: применяет главная сессия. Откат — закомментирован в конце файла.
-- Порядок выкладки: 1) эта миграция; 2) сайт. users-admin не меняется. Сайт раньше базы: chat_members нет —
-- кнопка «@» и список скрыты, p_mentions не передаётся (старый chat_send работает как раньше).
--
-- Что внутри:
--  1. chat_messages: mentions jsonb [{key,label}] — снимок подписей на момент отправки (для подсветки, при чтении не
--     пересчитывается); mention_emails text[] (lower, для счётчика; наружу не отдаётся); mention_all (@Все).
--  2. Ключ упоминания — непрочитанный снаружи md5(соль || почта || беседа): соль app_config.chat_mention_salt
--     (ставится случайной этой миграцией), если таблицы нет — постоянная строка. Почты не отдаются никому.
--  3. chat_members(p_thread) → [{key,label}]: участники беседы, кроме себя. Только тем, кто может писать в беседу.
--     all — активные с правом chat (owner/admin всегда); point — точка основная или просмотра + owner/admin;
--     dm — собеседник. Подпись — chat_label(почта, null, ''); одинаковые подписи — « 2», « 3» по порядку почты
--     (нумерация до исключения себя — у всех читателей одинаковая). owner/admin, затем по подписи; до 200.
--     {key:'all', label:'Все'} — первой строкой, только owner/admin и не в dm.
--  4. chat_send(..., p_mentions text[] default null): ключи из chat_members или 'all'. Сервер: потолок 100 элементов,
--     формат ключа (32 hex или 'all'), дедупликация, больше 20 уникальных — ошибка; 'all' не от owner/admin — 42501,
--     'all' в dm — ошибка. Ключ записывается, только если он участник беседы и «@Подпись» есть в тексте
--     (от начала строки или после пробела, до конца или не-буквы; длинные подписи первыми). Чужие, неизвестные ключи,
--     автор, выключенные и без права chat — отбрасываются молча. Повтор client_id — dup, упоминания не удваиваются.
--  5. Выдача: у сообщения mentions [{key,label}] и mentions_me (я упомянут или @Все, я не автор, не удалено);
--     у беседы mentions_unread и first_mention_id (непрочитанные упоминания: id > last_read, не свои, не удалённые);
--     chat_poll.mentions и chat_unread().mentions — сумма. chat_unread_total не меняется: рядом chat_mentions_total.
--  6. chat_edit не меняет упоминаний (задаются при отправке); chat_delete — без изменений (удалённое не считается).

-- ===== 1. Поля и индексы =====
alter table public.chat_messages
  add column if not exists mentions jsonb not null default '[]'::jsonb,
  add column if not exists mention_emails text[] not null default '{}'::text[],
  add column if not exists mention_all boolean not null default false;
do $$
begin
  alter table public.chat_messages add constraint chat_messages_mentions_chk check (
    jsonb_typeof(mentions) = 'array' and jsonb_array_length(mentions) <= 21 and cardinality(mention_emails) <= 20);
exception when duplicate_object then null;
end $$;
-- для счётчика по беседе: условие запроса повторяет условие индекса
create index if not exists chat_messages_mention_idx on public.chat_messages (thread_id, id)
  where mention_emails <> '{}'::text[] or mention_all;
-- owner/admin читают таблицу напрямую (RLS chat_rls_thread): mentions и mention_all; mention_emails — только через RPC
grant select (mentions, mention_all) on public.chat_messages to authenticated;

-- соль ключей: случайная, только в базе
do $$
begin
  if to_regclass('public.app_config') is not null then
    execute $q$insert into public.app_config(key, value)
               values ('chat_mention_salt', gen_random_uuid()::text)
               on conflict (key) do nothing$q$;
  end if;
end $$;

-- ===== 2. Помощники (внутренние) =====
create or replace function public.chat_msalt()
returns text language plpgsql stable security definer set search_path = '' as $$
declare s text;
begin
  if to_regclass('public.app_config') is not null then
    execute 'select value from public.app_config where key = $1' into s using 'chat_mention_salt';
  end if;
  return coalesce(nullif(s, ''), 'kassa-chat-mention-v1');
end $$;

-- спецсимволы регулярного выражения в подписи → литералы
create or replace function public.chat_re_esc(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(p, ''), '([.*+?^${}()|\[\]\\-])', '\\\1', 'g')
$$;

-- Участники беседы для упоминаний (без проверки доступа — её делает вызывающая функция).
-- Нумерация одинаковых подписей — до исключения p_self, чтобы подписи совпадали у всех читателей.
create or replace function public.chat_member_rows(p_thread uuid, p_self text)
returns table(email text, label text, mkey text, rk int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare t public.chat_threads; s text;
begin
  select x.* into t from public.chat_threads x where x.id = p_thread;
  if not found then return; end if;
  s := public.chat_msalt();
  return query
  with base as (
    select distinct lower(m.email) em, case m.role when 'owner' then 0 when 'admin' then 1 else 2 end r
    from public.members m
    where m.active
      and (m.role in ('owner', 'admin')
           or public.perm_on(public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)), 'chat'))
      and case t.kind
        when 'all' then true
        when 'point' then m.role in ('owner', 'admin')
          or btrim(coalesce(m.point, '')) = btrim(t.point)
          or exists (select 1 from unnest(coalesce(m.view_points, '{}'::text[])) v where btrim(v) = btrim(t.point))
        when 'dm' then lower(m.email) in (t.owner_email, t.peer_email)
        else false end
  ), lab as (
    select b.em, b.r, public.chat_label(b.em, null, '') l from base b
  ), num as (
    select x.em, x.r, x.l, row_number() over (partition by x.l order by x.em) n from lab x
  )
  select y.em, y.l || case when y.n > 1 then ' ' || y.n::text else '' end, md5(s || ':' || y.em || ':' || t.id::text), y.r
  from num y
  where y.em <> coalesce(p_self, '')
  order by y.r, y.l, y.n
  limit 200;
end $$;

-- Непрочитанные упоминания по видимым беседам (условия — как у chat_unread_total); ничего не создаёт.
create or replace function public.chat_mentions_total(p_email text, p_admin boolean, p_owner boolean, p_pts text[])
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum((
      select count(*) from public.chat_messages m
      where m.thread_id = t.id and m.deleted_at is null and m.author_email <> p_email
        and (m.mention_emails <> '{}'::text[] or m.mention_all)
        and (m.mention_all or m.mention_emails @> array[p_email])
        and m.id > coalesce((select r.last_id from public.chat_reads r where r.thread_id = t.id and r.email = p_email),
                            public.chat_baseline(t.id)))), 0)::int
  from public.chat_threads t
  where public.chat_vis(t.kind, t.point, t.owner_email, t.peer_email,
                        public.chat_arch(t.kind, t.point, t.owner_email, t.peer_email, t.archived),
                        p_email, p_pts, p_admin, p_owner)
$$;

-- ===== 3. Выдача сообщения: + mentions, mentions_me =====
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
    'created_at', m.created_at,
    'mentions', case when m.deleted_at is null then coalesce(m.mentions, '[]'::jsonb) else '[]'::jsonb end,
    'mentions_me', m.deleted_at is null and m.author_email <> p_viewer
                   and (coalesce(m.mention_all, false) or p_viewer = any(coalesce(m.mention_emails, '{}'::text[]))))
  || case when p_owner and m.deleted_at is not null then jsonb_build_object('deleted_body', m.deleted_body) else '{}'::jsonb end
$$;

-- ===== 4. Список бесед: + mentions_unread, first_mention_id (версия 20261215_01 + упоминания) =====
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
                     and m.id > coalesce(r.last_id, public.chat_baseline(q.id))),
        'mentions_unread', coalesce(mn.n, 0),
        'first_mention_id', mn.f) j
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
    left join lateral (select count(*)::int n, min(m.id) f from public.chat_messages m
                       where m.thread_id = q.id and m.deleted_at is null and m.author_email <> p_email
                         and (m.mention_emails <> '{}'::text[] or m.mention_all)
                         and (m.mention_all or m.mention_emails @> array[p_email])
                         and m.id > coalesce(r.last_id, public.chat_baseline(q.id))) mn on true
  ) o;

  -- сотруднику: «Владелец», пока личная беседа с владельцем не создана (создаёт chat_open_dm или первое сообщение)
  if not p_admin then
    select lower(m.email) into host from public.members m where m.role = 'owner' and m.active limit 1;
    if host is not null and not exists (select 1 from public.chat_threads t
                                        where t.kind = 'dm' and t.owner_email = host and t.peer_email = p_email) then
      res := res || jsonb_build_array(jsonb_build_object(
        'id', null::uuid, 'kind', 'dm', 'point', null::text, 'peer_email', null::text, 'title', 'Владелец',
        'archived', false, 'can_write', true, 'virtual', true, 'rev', 0, 'last', null::jsonb, 'unread', 0,
        'mentions_unread', 0, 'first_mention_id', null::bigint));
    end if;
  end if;
  return res;
end $$;

-- ===== 5. Опрос и бейдж: + mentions =====
create or replace function public.chat_poll(p_thread uuid default null, p_after bigint default null, p_rev bigint default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; th jsonb; t public.chat_threads; msgs jsonb := '[]'; chg jsonb := '[]'; pins jsonb := '[]'; tot int; mtot int;
        rv bigint; cut bigint;
begin
  c := public.chat_ctx();
  th := public.chat_list(c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  tot := public.chat_unread_total(c.o_email, c.o_admin, c.o_owner, c.o_pts);
  mtot := public.chat_mentions_total(c.o_email, c.o_admin, c.o_owner, c.o_pts);
  if p_thread is null then
    return json_build_object('threads', th, 'unread', tot, 'mentions', mtot, 'messages', '[]'::json, 'changed', '[]'::json,
                             'rev', null, 'pins', '[]'::json, 'gone', false);
  end if;
  begin
    t := public.chat_thread_check(p_thread, false, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  exception when insufficient_privilege then
    return json_build_object('threads', th, 'unread', tot, 'mentions', mtot, 'messages', '[]'::json, 'changed', '[]'::json,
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
  return json_build_object('threads', th, 'unread', tot, 'mentions', mtot, 'messages', msgs, 'changed', chg,
                           'rev', rv, 'pins', pins, 'gone', false);
end $$;

create or replace function public.chat_unread()
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  c := public.chat_ctx();
  return json_build_object('total', public.chat_unread_total(c.o_email, c.o_admin, c.o_owner, c.o_pts),
                           'mentions', public.chat_mentions_total(c.o_email, c.o_admin, c.o_owner, c.o_pts));
end $$;

-- ===== 6. Участники беседы для «@» =====
create or replace function public.chat_members(p_thread uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; t public.chat_threads; res jsonb;
begin
  c := public.chat_ctx();
  t := public.chat_thread_check(p_thread, true, c.o_email, c.o_admin, c.o_owner, c.o_point, c.o_pts);
  select coalesce(jsonb_agg(jsonb_build_object('key', x.mkey, 'label', x.label) order by x.rk, x.label), '[]'::jsonb) into res
  from public.chat_member_rows(t.id, c.o_email) x;
  if c.o_admin and t.kind <> 'dm' then
    res := jsonb_build_array(jsonb_build_object('key', 'all', 'label', 'Все')) || res;
  end if;
  return res::json;
end $$;

-- ===== 7. Отправка: + p_mentions =====
-- Старая сигнатура удаляется: create or replace с новым параметром дал бы вторую функцию (PGRST203 у всех).
-- Вызов прежними шестью именованными аргументами работает (p_mentions по умолчанию null).
drop function if exists public.chat_send(uuid, text, uuid, text, bigint, text);
create or replace function public.chat_send(p_thread uuid, p_body text, p_client_id uuid, p_photo text default null,
                                            p_reply bigint default null, p_peer text default null,
                                            p_mentions text[] default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; t public.chat_threads; tid uuid; b text; mid bigint; md jsonb; rp record; day0 timestamptz;
        uid text := auth.uid()::text; lbl text;
        ks text[]; w text; pat text; mr record; mj jsonb := '[]'::jsonb; me text[] := '{}'::text[]; mall boolean := false;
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

  -- повтор отправки (упоминания не пересчитываются и не удваиваются)
  select m.id into mid from public.chat_messages m
    where m.thread_id = t.id and m.author_email = c.o_email and m.client_id = p_client_id;
  if found then return json_build_object('id', mid, 'thread_id', t.id, 'dup', true); end if;

  if length(p_body) > 16000 then raise exception 'Сообщение длиннее 4000 знаков'; end if;  -- до очистки: огромный ввод
  b := public.chat_clean_body(p_body);
  if length(b) > 4000 then raise exception 'Сообщение длиннее 4000 знаков'; end if;
  if b = '' and p_photo is null then raise exception 'Пустое сообщение'; end if;

  -- упоминания: потолок и формат → отбор → дедупликация → не больше 20; «@Подпись» должна быть в тексте
  if p_mentions is not null and cardinality(p_mentions) > 0 then
    if cardinality(p_mentions) > 100 then raise exception 'Не больше 20 упоминаний в сообщении'; end if;
    ks := array(select distinct lower(btrim(k)) from unnest(p_mentions) k
                where k is not null and length(k) <= 40 and lower(btrim(k)) ~ '^([0-9a-f]{32}|all)$');
    if 'all' = any(ks) then
      if not c.o_admin then raise exception 'Упомянуть всех может только владелец или админ' using errcode = '42501'; end if;
      if t.kind = 'dm' then raise exception 'В личной беседе нельзя упомянуть всех'; end if;
      ks := array_remove(ks, 'all');
      mall := b ~* ('(^|\s)@' || public.chat_re_esc('Все') || '(?=$|[^[:alnum:]_])');
    end if;
    if cardinality(ks) > 20 then raise exception 'Не больше 20 упоминаний в сообщении'; end if;
    if cardinality(ks) > 0 then
      w := b;
      for mr in select x.email, x.label, x.mkey from public.chat_member_rows(t.id, c.o_email) x
                where x.mkey = any(ks) and x.email <> c.o_email
                order by length(x.label) desc, x.label loop
        pat := '(^|\s)@' || public.chat_re_esc(mr.label) || '(?=$|[^[:alnum:]_])';
        if w ~* pat then
          w := regexp_replace(w, pat, '\1' || chr(1), 'gi');  -- длинная подпись «съедает» текст, короткая там не совпадёт
          mj := mj || jsonb_build_array(jsonb_build_object('key', mr.mkey, 'label', mr.label));
          me := me || mr.email;
        end if;
      end loop;
    end if;
    if mall then mj := jsonb_build_array(jsonb_build_object('key', 'all', 'label', 'Все')) || mj; end if;
  end if;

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
  insert into public.chat_messages (thread_id, author_email, author_label, client_id, body, photo_path, had_photo, reply_to,
                                    mentions, mention_emails, mention_all)
    values (t.id, c.o_email, lbl, p_client_id, b, p_photo, p_photo is not null, p_reply, mj, me, mall)
    on conflict (thread_id, author_email, client_id) do nothing
    returning id into mid;
  if mid is null then
    select m.id into mid from public.chat_messages m
      where m.thread_id = t.id and m.author_email = c.o_email and m.client_id = p_client_id;
    return json_build_object('id', mid, 'thread_id', t.id, 'dup', true);
  end if;
  return json_build_object('id', mid, 'thread_id', t.id, 'dup', false);
end $$;

-- ===== 8. Права на функции =====
revoke all on function public.chat_msalt() from public, anon, authenticated;
revoke all on function public.chat_re_esc(text) from public, anon, authenticated;
revoke all on function public.chat_member_rows(uuid, text) from public, anon, authenticated;
revoke all on function public.chat_mentions_total(text, boolean, boolean, text[]) from public, anon, authenticated;
revoke all on function public.chat_msg_json(public.chat_messages, text, boolean) from public, anon, authenticated;
revoke all on function public.chat_list(text, boolean, boolean, text, text[]) from public, anon, authenticated;
revoke all on function public.chat_members(uuid) from public, anon;
revoke all on function public.chat_send(uuid, text, uuid, text, bigint, text, text[]) from public, anon;
revoke all on function public.chat_poll(uuid, bigint, bigint) from public, anon;
revoke all on function public.chat_unread() from public, anon;
grant execute on function public.chat_members(uuid), public.chat_send(uuid, text, uuid, text, bigint, text, text[]),
  public.chat_poll(uuid, bigint, bigint), public.chat_unread() to authenticated;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 1) drop function if exists public.chat_members(uuid), public.chat_send(uuid, text, uuid, text, bigint, text, text[]),
--      public.chat_mentions_total(text, boolean, boolean, text[]), public.chat_member_rows(uuid, text),
--      public.chat_re_esc(text), public.chat_msalt();
-- 2) из 20261215_01_chat.sql заново выполнить: chat_send (6 параметров) с его revoke/grant, chat_msg_json, chat_list,
--    chat_poll, chat_unread (сайт без упоминаний работает и с новыми полями — откат сайта не обязателен).
-- 3) drop index if exists public.chat_messages_mention_idx;
--    alter table public.chat_messages drop constraint if exists chat_messages_mentions_chk,
--      drop column if exists mentions, drop column if exists mention_emails, drop column if exists mention_all;
-- 4) delete from public.app_config where key = 'chat_mention_salt';  -- по желанию
