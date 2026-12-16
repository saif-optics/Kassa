-- Стресс-тест «Чата» на стороне базы (15.12.2026, миграция 20261215_01_chat.sql; упоминания — 20261216_02, раздел 9д). Запуск: Supabase MCP execute_sql
-- одним блоком; транзакция с rollback — тестовые участники, беседы, сообщения и объекты хранилища не остаются.
-- Участники вымышленные (*@example.invalid), точки вымышленные («Стресс-А», «Стресс-Б», «Стресс-З» — закрытая),
-- sub — выдуманные uuid (для auth.uid()). Владелец — настоящая строка members (role = owner): его почта читается
-- из базы в настройку st.owner и в выводе не печатается.
-- Норма: «ПРОШЛО!» нет нигде; строки с «(норма: …)» сверить глазами. Отказ = текст ошибки в колонке v.
-- Строка docs settings/sales (закрытая «Стресс-З») правится после самого долгого блока (лимиты A3): замок строки
-- держится до rollback, а сайт владельца пишет в неё настройки — так блокировка короче.
-- Прямой delete из storage.objects Supabase может запрещать своим триггером (protect_delete) — в строках «storage_delete»
-- тогда будет его текст: это тоже отказ (кроме a1_storage_delete_own — там при таком триггере норма «отказ триггера»).
begin;
insert into public.members(email, role, point, label) values
  ('stress-chat-a1@example.invalid', 'seller', 'Стресс-А', 'Тест Первый'),
  ('stress-chat-a2@example.invalid', 'seller', 'Стресс-А', null),
  ('stress-chat-a3@example.invalid', 'cashier', 'Стресс-А', null),
  ('stress-chat-b1@example.invalid', 'seller', 'Стресс-Б', null),
  ('stress-chat-z1@example.invalid', 'seller', 'Стресс-З', null),
  ('stress-chat-a4@example.invalid', 'seller', 'Стресс-А', null),
  ('stress-chat-adm@example.invalid', 'admin', null, null),
  ('stress-chat-adm2@example.invalid', 'admin', null, null);
insert into public.members(email, role, point, view_points) values ('stress-chat-mk@example.invalid', 'marketer', 'Стресс-Б', '{Стресс-А}');
insert into public.members(email, role, point, perms) values ('stress-chat-g@example.invalid', 'marketer', 'Стресс-А', '{"chat":false}');
insert into public.members(email, role, point, active) values ('stress-chat-off@example.invalid', 'seller', 'Стресс-А', false);
insert into public.chat_threads(kind) values ('all') on conflict do nothing;
insert into public.chat_threads(kind, point) values ('point', 'Стресс-А'), ('point', 'Стресс-Б'), ('point', 'Стресс-З') on conflict do nothing;
select set_config('st.all', (select id::text from public.chat_threads where kind = 'all'), true);
select set_config('st.pa', (select id::text from public.chat_threads where kind = 'point' and point = 'Стресс-А'), true);
select set_config('st.pb', (select id::text from public.chat_threads where kind = 'point' and point = 'Стресс-Б'), true);
select set_config('st.pz', (select id::text from public.chat_threads where kind = 'point' and point = 'Стресс-З'), true);
select set_config('st.owner', (select lower(email) from public.members where role = 'owner' and active limit 1), true);
create temp table r(at timestamptz default clock_timestamp(), t text, v text) on commit drop;
grant all on r to authenticated, anon;
insert into r(t, v) select 'realtime (норма: 0 таблиц чата в supabase_realtime)', count(*)::text
  from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'chat\_%';

-- ===== 1. anon: всё закрыто =====
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare f text;
begin
  foreach f in array array[
    'select public.chat_threads()', 'select public.chat_poll()', 'select public.chat_messages(gen_random_uuid())',
    'select public.chat_send(null, ''x'', gen_random_uuid())', 'select public.chat_open_dm()',
    'select public.chat_edit(1, ''x'')', 'select public.chat_delete(1)', 'select public.chat_pin(1, true)',
    'select public.chat_read(gen_random_uuid(), 1)', 'select public.chat_unread()', 'select public.chat_people()',
    'select public.chat_trash_list()', 'select public.chat_trash_done(''{}''::text[])', 'select public.chat_orphans()',
    'select public.chat_prune()', 'select public.chat_ctx()', 'select public.chat_upload_allowed(''chat/x/y.jpg'')',
    'select count(*) from public.chat_threads', 'select count(*) from public.chat_messages',
    'select count(*) from public.chat_reads', 'select count(*) from public.chat_files_trash',
    'insert into storage.objects(bucket_id, name, metadata) values (''chat-files'', ''chat/' || current_setting('st.all') || '/anon.jpg'', ''{"mimetype":"image/jpeg"}'')'] loop
    begin execute f; insert into r(t, v) values ('anon: ' || left(f, 80), 'ПРОШЛО!');
    exception when others then insert into r(t, v) values ('anon: ' || left(f, 80) || ' (норма: отказ)', sqlerrm); end;
  end loop;
end $$;
reset role;

-- ===== 2. не из members, гость без права chat, выключенный: «Нет доступа к чату» =====
set local role authenticated;
do $$
declare em text; f text;
begin
  foreach em in array array['stress-chat-nobody@example.invalid', 'stress-chat-g@example.invalid', 'stress-chat-off@example.invalid'] loop
    perform set_config('request.jwt.claims', json_build_object('email', em, 'sub', '00000000-0000-4000-8000-0000000000c9', 'role', 'authenticated')::text, true);
    foreach f in array array['select public.chat_threads()', 'select public.chat_poll()', 'select public.chat_unread()',
        'select public.chat_send(''' || current_setting('st.all') || '''::uuid, ''x'', gen_random_uuid())',
        'select public.chat_messages(''' || current_setting('st.all') || '''::uuid)'] loop
      begin execute f; insert into r(t, v) values (split_part(em, '@', 1) || ': ' || left(f, 60), 'ПРОШЛО!');
      exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': ' || left(f, 60) || ' (норма: Нет доступа к чату)', sqlerrm); end;
    end loop;
    begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || current_setting('st.all') || '/g.jpg', '00000000-0000-4000-8000-0000000000c9', '{"size":10,"mimetype":"image/jpeg"}');
      insert into r(t, v) values (split_part(em, '@', 1) || ': upload', 'ПРОШЛО!');
    exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': upload (норма: отказ)', sqlerrm); end;
  end loop;
end $$;

-- ===== 3. Продавец A2: сообщение и свой непривязанный объект =====
select set_config('request.jwt.claims', '{"email":"stress-chat-a2@example.invalid","sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
do $$
declare j json; pa text := current_setting('st.pa');
begin
  begin j := public.chat_send(pa::uuid, 'Сообщение второго продавца', '00000000-0000-4000-8000-00000000b001'); perform set_config('st.m_a2', j->>'id', true);
    insert into r(t, v) values ('a2_send (норма: id)', j->>'id'); exception when others then insert into r(t, v) values ('a2_send', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/a2.jpg', '00000000-0000-4000-8000-0000000000c2', '{"size":100,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('a2_upload (норма: загружено)', 'загружено'); exception when others then insert into r(t, v) values ('a2_upload', sqlerrm); end;
end $$;

-- ===== 4. Кассир A3: лимиты 30 фото и 300 сообщений в сутки =====
select set_config('request.jwt.claims', '{"email":"stress-chat-a3@example.invalid","sub":"00000000-0000-4000-8000-0000000000c3","role":"authenticated"}', true);
do $$
declare pa text := current_setting('st.pa'); i int; ok int := 0; e text;
begin
  for i in 1..31 loop
    begin
      insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/l' || i || '.jpg', '00000000-0000-4000-8000-0000000000c3', '{"size":10,"mimetype":"image/jpeg"}');
      perform public.chat_send(pa::uuid, '', md5('c3-photo-' || i)::uuid, 'chat/' || pa || '/l' || i || '.jpg');
      ok := ok + 1;
    exception when others then e := sqlerrm; end;
  end loop;
  insert into r(t, v) values ('a3_upload_31 (норма: 30 и отказ загрузки — 30 за 24 часа)', ok || ' фото, 31-е: ' || coalesce(e, 'ПРОШЛО!'));
end $$;
-- загрузки «позавчера» — лимит загрузок хранилища снят, лимит фото в сообщениях за сутки (по Ташкенту) остаётся
reset role;
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'chat-files' and owner_id = '00000000-0000-4000-8000-0000000000c3';
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-chat-a3@example.invalid","sub":"00000000-0000-4000-8000-0000000000c3","role":"authenticated"}', true);
do $$
declare pa text := current_setting('st.pa'); i int; ok int := 0; e text;
begin
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/l32.jpg', '00000000-0000-4000-8000-0000000000c3', '{"size":10,"mimetype":"image/jpeg"}');
    perform public.chat_send(pa::uuid, 'тридцать первое фото', md5('c3-photo-32')::uuid, 'chat/' || pa || '/l32.jpg');
    insert into r(t, v) values ('a3_photo_31_in_day', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('a3_photo_31_in_day (норма: Лимит: 30 фото в сутки)', sqlerrm); end;
  for i in 1..271 loop
    begin perform public.chat_send(pa::uuid, 'm' || i, md5('c3-text-' || i)::uuid); ok := ok + 1;
    exception when others then e := sqlerrm; end;
  end loop;
  insert into r(t, v) values ('a3_messages_301 (норма: 270 текстов + 30 фото = 300 и отказ)', ok || ' текстов, следующее: ' || coalesce(e, 'ПРОШЛО!'));
end $$;

reset role;
-- «Стресс-З» закрыта (последний рабочий день 01.01.2026); нужна с блока A1 (запись в закрытую точку)
update public.docs set data = data || jsonb_build_object('closed',
    (case when jsonb_typeof(data->'closed') = 'object' then data->'closed' else '{}'::jsonb end) || '{"Стресс-З":"2026-01-01"}'::jsonb)
  where col = 'settings' and id = 'sales';
set local role authenticated;

-- ===== 5. Продавец A1 =====
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare j json; x json; n int; al text := current_setting('st.all'); pa text := current_setting('st.pa'); pb text := current_setting('st.pb');
begin
  begin j := public.chat_threads();
    insert into r(t, v) values ('a1_threads (норма: Владелец(virtual), Общая, Стресс-А(w); без Стресс-Б и Стресс-З)',
      (select string_agg(e->>'title' || case when (e->>'virtual')::boolean then '(virtual)' else '' end
                         || case when (e->>'can_write')::boolean and e->>'kind' = 'point' then '(w)' else '' end, ', ' order by e->>'title')
       from json_array_elements(j) e));
  exception when others then insert into r(t, v) values ('a1_threads', sqlerrm); end;
  begin j := public.chat_send(al::uuid, 'Привет всем', '00000000-0000-4000-8000-00000000a001'); perform set_config('st.m_all', j->>'id', true);
    insert into r(t, v) values ('a1_send_all (норма: dup=false)', 'dup=' || (j->>'dup')); exception when others then insert into r(t, v) values ('a1_send_all', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'Сообщение точки', '00000000-0000-4000-8000-00000000a002'); perform set_config('st.m_a', j->>'id', true);
    insert into r(t, v) values ('a1_send_point (норма: dup=false)', 'dup=' || (j->>'dup')); exception when others then insert into r(t, v) values ('a1_send_point', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'Старое сообщение', '00000000-0000-4000-8000-00000000a003'); perform set_config('st.m_old', j->>'id', true);
    insert into r(t, v) values ('a1_send_old (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('a1_send_old', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'Другой текст', '00000000-0000-4000-8000-00000000a002');
    insert into r(t, v) values ('a1_repeat_client_id (норма: dup=true, тот же id=true)', 'dup=' || (j->>'dup') || ', тот же id=' || ((j->>'id') = current_setting('st.m_a'))::text);
  exception when others then insert into r(t, v) values ('a1_repeat_client_id', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, repeat('а', 4001), gen_random_uuid()); insert into r(t, v) values ('a1_body_4001', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_body_4001 (норма: отказ)', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, repeat('а', 4000), gen_random_uuid()); insert into r(t, v) values ('a1_body_4000 (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('a1_body_4000', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, repeat(' ', 16001), gen_random_uuid()); insert into r(t, v) values ('a1_body_16001_spaces', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_body_16001_spaces (норма: Сообщение длиннее 4000 знаков — до очистки)', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, E'  \n\t ', gen_random_uuid()); insert into r(t, v) values ('a1_body_blank', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_body_blank (норма: Пустое сообщение)', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'x', null); insert into r(t, v) values ('a1_no_client_id', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_no_client_id (норма: Нужен client_id)', sqlerrm); end;
  -- сотрудник → сотрудник: нельзя
  begin perform public.chat_send(null, 'лично', gen_random_uuid(), null, null, 'stress-chat-a2@example.invalid'); insert into r(t, v) values ('a1_dm_to_employee_send', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_dm_to_employee_send (норма: отказ)', sqlerrm); end;
  begin perform public.chat_open_dm('stress-chat-a2@example.invalid'); insert into r(t, v) values ('a1_dm_to_employee_open', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_dm_to_employee_open (норма: отказ)', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'с p_peer', gen_random_uuid(), null, null, 'stress-chat-a2@example.invalid'); insert into r(t, v) values ('a1_p_peer_with_thread', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_p_peer_with_thread (норма: отказ)', sqlerrm); end;
  -- dm с владельцем создаётся первым сообщением
  begin j := public.chat_send(null, 'Вопрос владельцу', '00000000-0000-4000-8000-00000000a004'); perform set_config('st.dm_own', j->>'thread_id', true);
    insert into r(t, v) values ('a1_dm_owner_first_message (норма: беседа создана)', case when j->>'thread_id' is not null then 'беседа создана' else 'нет' end);
  exception when others then insert into r(t, v) values ('a1_dm_owner_first_message', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || current_setting('st.dm_own') || '/dm.jpg', '00000000-0000-4000-8000-0000000000c1', '{"size":500,"mimetype":"image/jpeg"}');
    j := public.chat_send(current_setting('st.dm_own')::uuid, 'Фото в личку', '00000000-0000-4000-8000-00000000a006', 'chat/' || current_setting('st.dm_own') || '/dm.jpg'); perform set_config('st.m_dm_photo', j->>'id', true);
    insert into r(t, v) values ('a1_dm_photo (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('a1_dm_photo', sqlerrm); end;
  -- чужая точка
  begin perform public.chat_messages(pb::uuid); insert into r(t, v) values ('a1_read_point_b', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_read_point_b (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin perform public.chat_send(pb::uuid, 'в чужую точку', gen_random_uuid()); insert into r(t, v) values ('a1_write_point_b', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_write_point_b (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin perform public.chat_read(pb::uuid, 1); insert into r(t, v) values ('a1_mark_read_point_b', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_mark_read_point_b (норма: отказ)', sqlerrm); end;
  begin j := public.chat_poll(pb::uuid, null, null); insert into r(t, v) values ('a1_poll_point_b (норма: gone=true, 0 сообщений)', 'gone=' || (j->>'gone') || ', ' || json_array_length(j->'messages') || ' сообщений'); exception when others then insert into r(t, v) values ('a1_poll_point_b', sqlerrm); end;
  begin perform public.chat_send(current_setting('st.pz')::uuid, 'в закрытую точку', gen_random_uuid()); insert into r(t, v) values ('a1_write_closed_point', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_write_closed_point (норма: отказ)', sqlerrm); end;
  -- фото
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/a1.jpg', '00000000-0000-4000-8000-0000000000c1', '{"size":1000,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('a1_upload (норма: загружено)', 'загружено'); exception when others then insert into r(t, v) values ('a1_upload', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'Фото витрины', '00000000-0000-4000-8000-00000000a005', 'chat/' || pa || '/a1.jpg'); perform set_config('st.m_photo', j->>'id', true);
    insert into r(t, v) values ('a1_send_photo (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('a1_send_photo', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'ещё раз то же фото', gen_random_uuid(), 'chat/' || pa || '/a1.jpg'); insert into r(t, v) values ('a1_photo_reuse', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_photo_reuse (норма: Фото уже использовано)', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'нет файла', gen_random_uuid(), 'chat/' || pa || '/none.jpg'); insert into r(t, v) values ('a1_photo_missing', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_photo_missing (норма: Фото не найдено)', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'чужой файл', gen_random_uuid(), 'chat/' || pa || '/a2.jpg'); insert into r(t, v) values ('a1_photo_of_other_user', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_photo_of_other_user (норма: Фото не найдено)', sqlerrm); end;
  begin perform public.chat_send(al::uuid, 'фото из другой беседы', gen_random_uuid(), 'chat/' || pa || '/a1.jpg'); insert into r(t, v) values ('a1_photo_other_thread', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_photo_other_thread (норма: Фото не от этой беседы)', sqlerrm); end;
  begin perform public.chat_send(null, 'фото без беседы', gen_random_uuid(), 'chat/' || pa || '/a1.jpg'); insert into r(t, v) values ('a1_photo_without_thread', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_photo_without_thread (норма: Сначала откройте беседу)', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pb || '/x.jpg', '00000000-0000-4000-8000-0000000000c1', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('a1_upload_point_b', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_upload_point_b (норма: отказ)', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/../x.jpg', '00000000-0000-4000-8000-0000000000c1', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('a1_upload_dots', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_upload_dots (норма: отказ)', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'CHAT/' || upper(pa) || '/x.jpg', '00000000-0000-4000-8000-0000000000c1', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('a1_upload_bad_case', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_upload_bad_case (норма: отказ)', sqlerrm); end;
  -- ответ на сообщение другой беседы
  begin perform public.chat_send(al::uuid, 'ответ не туда', gen_random_uuid(), null, current_setting('st.m_a')::bigint); insert into r(t, v) values ('a1_reply_other_thread', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_reply_other_thread (норма: Сообщение не найдено)', sqlerrm); end;
  -- чужое сообщение
  begin perform public.chat_edit(current_setting('st.m_a2')::bigint, 'правлю чужое'); insert into r(t, v) values ('a1_edit_foreign', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_edit_foreign (норма: Можно править только своё сообщение)', sqlerrm); end;
  begin perform public.chat_delete(current_setting('st.m_a2')::bigint); insert into r(t, v) values ('a1_delete_foreign', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_delete_foreign (норма: Можно удалить только своё сообщение)', sqlerrm); end;
  begin perform public.chat_pin(current_setting('st.m_a')::bigint, true); insert into r(t, v) values ('a1_pin', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_pin (норма: Только владелец или админ)', sqlerrm); end;
  -- служебное и владельческое
  begin perform public.chat_people(); insert into r(t, v) values ('a1_people', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_people (норма: отказ)', sqlerrm); end;
  begin perform public.chat_trash_list(); insert into r(t, v) values ('a1_trash_list', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_trash_list (норма: Только владелец)', sqlerrm); end;
  begin perform public.chat_trash_done(array['chat/x']); insert into r(t, v) values ('a1_trash_done', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_trash_done (норма: Только владелец)', sqlerrm); end;
  begin perform public.chat_orphans(); insert into r(t, v) values ('a1_orphans', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_orphans (норма: Только владелец)', sqlerrm); end;
  begin perform public.chat_prune(); insert into r(t, v) values ('a1_prune', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_prune (норма: permission denied)', sqlerrm); end;
  begin perform public.chat_ctx(); insert into r(t, v) values ('a1_ctx', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_ctx (норма: permission denied)', sqlerrm); end;
  begin perform public.chat_list('stress-chat-a1@example.invalid', true, true, null, '{}'); insert into r(t, v) values ('a1_list_as_admin', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_list_as_admin (норма: permission denied)', sqlerrm); end;
  begin perform public.chat_thread_visible(pb::uuid); insert into r(t, v) values ('a1_thread_visible_helper', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_thread_visible_helper (норма: permission denied)', sqlerrm); end;
  -- прямой доступ к таблицам
  begin insert into r(t, v) values ('a1_direct_select_messages (норма: 0)', (select count(*) from public.chat_messages)::text); exception when others then insert into r(t, v) values ('a1_direct_select_messages (норма: 0 или отказ)', sqlerrm); end;
  begin insert into r(t, v) values ('a1_direct_select_threads (норма: 0)', (select count(*) from public.chat_threads)::text); exception when others then insert into r(t, v) values ('a1_direct_select_threads (норма: 0 или отказ)', sqlerrm); end;
  begin insert into r(t, v) values ('a1_direct_select_reads (норма: 0)', (select count(*) from public.chat_reads)::text); exception when others then insert into r(t, v) values ('a1_direct_select_reads (норма: 0 или отказ)', sqlerrm); end;
  begin perform count(*) from public.chat_files_trash; insert into r(t, v) values ('a1_direct_select_trash', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_select_trash (норма: отказ)', sqlerrm); end;
  begin insert into public.chat_messages(thread_id, author_email, client_id, body) values (pb::uuid, 'stress-chat-a1@example.invalid', gen_random_uuid(), 'взлом'); insert into r(t, v) values ('a1_direct_insert_messages', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_insert_messages (норма: отказ)', sqlerrm); end;
  begin update public.chat_messages set body = 'взлом'; insert into r(t, v) values ('a1_direct_update_messages', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_update_messages (норма: отказ)', sqlerrm); end;
  begin delete from public.chat_messages; insert into r(t, v) values ('a1_direct_delete_messages', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_delete_messages (норма: отказ)', sqlerrm); end;
  begin insert into public.chat_threads(kind, owner_email, peer_email) values ('dm', 'stress-chat-a1@example.invalid', 'stress-chat-a2@example.invalid'); insert into r(t, v) values ('a1_direct_insert_threads', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_insert_threads (норма: отказ)', sqlerrm); end;
  begin update public.chat_threads set archived = true; insert into r(t, v) values ('a1_direct_update_threads', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_update_threads (норма: отказ)', sqlerrm); end;
  begin delete from public.chat_threads; insert into r(t, v) values ('a1_direct_delete_threads', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_delete_threads (норма: отказ)', sqlerrm); end;
  begin insert into public.chat_reads(thread_id, email, last_id) values (pb::uuid, 'stress-chat-a1@example.invalid', 1); insert into r(t, v) values ('a1_direct_insert_reads', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_insert_reads (норма: отказ)', sqlerrm); end;
  begin update public.chat_reads set last_id = 0; insert into r(t, v) values ('a1_direct_update_reads', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_update_reads (норма: отказ)', sqlerrm); end;
  begin delete from public.chat_reads; insert into r(t, v) values ('a1_direct_delete_reads', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_direct_delete_reads (норма: отказ)', sqlerrm); end;
  -- хранилище: чужой непривязанный объект не виден и не удаляется; свой фото живого сообщения не удаляется
  insert into r(t, v) select 'a1_storage_select_foreign_unbound (норма: 0)', count(*)::text from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || pa || '/a2.jpg';
  begin delete from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || pa || '/a2.jpg'; get diagnostics n = row_count; insert into r(t, v) values ('a1_storage_delete_foreign (норма: 0 строк)', n || ' строк'); exception when others then insert into r(t, v) values ('a1_storage_delete_foreign (норма: отказ)', sqlerrm); end;
  begin delete from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || pa || '/a1.jpg'; get diagnostics n = row_count; insert into r(t, v) values ('a1_storage_delete_bound_own (норма: 0 строк)', n || ' строк'); exception when others then insert into r(t, v) values ('a1_storage_delete_bound_own (норма: отказ)', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/spare.jpg', '00000000-0000-4000-8000-0000000000c1', '{"size":10,"mimetype":"image/jpeg"}');
    delete from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || pa || '/spare.jpg'; get diagnostics n = row_count;
    insert into r(t, v) values ('a1_storage_delete_own_unbound (норма: 1 строка)', n || ' строка'); exception when others then insert into r(t, v) values ('a1_storage_delete_own_unbound (норма: 1 строка или отказ триггера Supabase)', sqlerrm); end;
end $$;

-- «старое» сообщение — 16 минут назад (без входа)
reset role;
update public.chat_messages set created_at = now() - interval '16 minutes' where id = current_setting('st.m_old')::bigint;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare j json; pa text := current_setting('st.pa');
begin
  begin perform public.chat_edit(current_setting('st.m_old')::bigint, 'правка через 16 минут'); insert into r(t, v) values ('a1_edit_after_16min', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_edit_after_16min (норма: Можно править только 15 минут)', sqlerrm); end;
  begin j := public.chat_edit(current_setting('st.m_a')::bigint, 'Сообщение точки (исправлено)'); insert into r(t, v) values ('a1_edit_own (норма: edited_at есть)', case when j->>'edited_at' is not null then 'edited_at есть' else 'нет' end); exception when others then insert into r(t, v) values ('a1_edit_own', sqlerrm); end;
  begin perform public.chat_edit(current_setting('st.m_a')::bigint, repeat('б', 4001)); insert into r(t, v) values ('a1_edit_4001', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_edit_4001 (норма: отказ)', sqlerrm); end;
  begin j := public.chat_delete(current_setting('st.m_old')::bigint); insert into r(t, v) values ('a1_delete_own (норма: deleted=true)', 'deleted=' || (j->>'deleted')); exception when others then insert into r(t, v) values ('a1_delete_own', sqlerrm); end;
  begin perform public.chat_edit(current_setting('st.m_a')::bigint, '   '); insert into r(t, v) values ('a1_edit_blank', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_edit_blank (норма: Пустое сообщение)', sqlerrm); end;
end $$;

-- ===== 6. Маркетолог Б с точкой просмотра А; продавец Б =====
select set_config('request.jwt.claims', '{"email":"stress-chat-mk@example.invalid","sub":"00000000-0000-4000-8000-0000000000c5","role":"authenticated"}', true);
do $$
declare j json; pa text := current_setting('st.pa'); pb text := current_setting('st.pb');
begin
  begin j := public.chat_threads();
    insert into r(t, v) values ('mk_threads (норма: Стресс-А без (w), Стресс-Б(w))',
      (select string_agg(e->>'title' || case when (e->>'can_write')::boolean then '(w)' else '' end, ', ' order by e->>'title')
       from json_array_elements(j) e where e->>'kind' = 'point'));
  exception when others then insert into r(t, v) values ('mk_threads', sqlerrm); end;
  begin j := public.chat_messages(pa::uuid, null, 10); insert into r(t, v) values ('mk_read_view_point (норма: 10 сообщений)', json_array_length(j) || ' сообщений'); exception when others then insert into r(t, v) values ('mk_read_view_point', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'пишу в точку просмотра', gen_random_uuid()); insert into r(t, v) values ('mk_write_view_point', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('mk_write_view_point (норма: В эту беседу писать нельзя)', sqlerrm); end;
  begin perform public.chat_send(pb::uuid, 'пишу в свою точку', gen_random_uuid()); insert into r(t, v) values ('mk_write_main_point (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('mk_write_main_point', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || pa || '/mk.jpg', '00000000-0000-4000-8000-0000000000c5', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('mk_upload_view_point', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('mk_upload_view_point (норма: отказ)', sqlerrm); end;
end $$;
insert into r(t, v) select 'mk_storage_select_view_point_photo (норма: 1)', count(*)::text from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || current_setting('st.pa') || '/l1.jpg';
select set_config('request.jwt.claims', '{"email":"stress-chat-b1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c4","role":"authenticated"}', true);
insert into r(t, v) select 'b1_storage_select_other_point_photo (норма: 0)', count(*)::text from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || current_setting('st.pa') || '/l1.jpg';
insert into r(t, v) select 'b1_storage_select_dm_a1_photo (норма: 0)', count(*)::text from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || current_setting('st.dm_own') || '/dm.jpg';
do $$
declare j json;
begin
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('chat-files', 'chat/' || current_setting('st.dm_own') || '/b1.jpg', '00000000-0000-4000-8000-0000000000c4', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('b1_upload_dm_of_a1', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('b1_upload_dm_of_a1 (норма: отказ RLS)', sqlerrm); end;
  begin perform public.chat_messages(current_setting('st.dm_own')::uuid); insert into r(t, v) values ('b1_read_dm_of_a1', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('b1_read_dm_of_a1 (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin j := public.chat_threads(); insert into r(t, v) values ('b1_threads_points (норма: Стресс-Б)', (select string_agg(e->>'title', ', ') from json_array_elements(j) e where e->>'kind' = 'point')); exception when others then insert into r(t, v) values ('b1_threads_points', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-chat-z1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c6","role":"authenticated"}', true);
do $$
declare j json;
begin
  begin j := public.chat_threads(); insert into r(t, v) values ('z1_closed_point_threads (норма: Владелец, Общая — беседы закрытой точки нет)', (select string_agg(e->>'title', ', ' order by e->>'title') from json_array_elements(j) e)); exception when others then insert into r(t, v) values ('z1_closed_point_threads', sqlerrm); end;
end $$;

-- ===== 7. Админ =====
select set_config('request.jwt.claims', '{"email":"stress-chat-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000c8","role":"authenticated"}', true);
do $$
declare j json; d json; i int; ok int := 0; e text; mid bigint; pa text := current_setting('st.pa');
begin
  begin j := public.chat_threads();
    insert into r(t, v) values ('adm_threads (норма: Стресс-А, Стресс-Б, Стресс-З(архив); dm владельца не видно=true)',
      (select string_agg(x->>'title' || case when (x->>'archived')::boolean then '(архив)' else '' end, ', ' order by x->>'title')
       from json_array_elements(j) x where x->>'kind' = 'point' and x->>'title' like 'Стресс-%')
      || '; dm владельца не видно=' || (not exists (select 1 from json_array_elements(j) x where x->>'id' = current_setting('st.dm_own')))::text);
  exception when others then insert into r(t, v) values ('adm_threads', sqlerrm); end;
  begin perform public.chat_messages(current_setting('st.dm_own')::uuid); insert into r(t, v) values ('adm_read_owner_dm', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_read_owner_dm (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin insert into r(t, v) values ('adm_direct_select_owner_dm (норма: 0)', (select count(*) from public.chat_messages where thread_id = current_setting('st.dm_own')::uuid)::text); exception when others then insert into r(t, v) values ('adm_direct_select_owner_dm', sqlerrm); end;
  begin insert into r(t, v) values ('adm_direct_select_point_a (норма: больше 0)', (select count(*) from public.chat_messages where thread_id = pa::uuid)::text); exception when others then insert into r(t, v) values ('adm_direct_select_point_a', sqlerrm); end;
  begin perform deleted_body from public.chat_messages limit 1; insert into r(t, v) values ('adm_direct_deleted_body', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_direct_deleted_body (норма: permission denied)', sqlerrm); end;
  begin insert into public.chat_messages(thread_id, author_email, client_id, body) values (pa::uuid, 'stress-chat-adm@example.invalid', gen_random_uuid(), 'напрямую'); insert into r(t, v) values ('adm_direct_insert', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_direct_insert (норма: отказ — только RPC)', sqlerrm); end;
  begin j := public.chat_open_dm('stress-chat-a1@example.invalid'); perform set_config('st.dm_adm', j->>'id', true);
    j := public.chat_send(current_setting('st.dm_adm')::uuid, 'Привет от админа', '00000000-0000-4000-8000-00000000d001');
    insert into r(t, v) values ('adm_dm_with_seller (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('adm_dm_with_seller', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'Сообщение админа', '00000000-0000-4000-8000-00000000d002'); perform set_config('st.m_adm_pa', j->>'id', true);
    j := public.chat_send(pa::uuid, 'Сообщение админа на удаление', '00000000-0000-4000-8000-00000000d003');
    j := public.chat_delete((j->>'id')::bigint);
    insert into r(t, v) values ('adm_delete_own (норма: deleted=true)', 'deleted=' || (j->>'deleted')); exception when others then insert into r(t, v) values ('adm_delete_own', sqlerrm); end;
  begin perform public.chat_open_dm(current_setting('st.owner')); insert into r(t, v) values ('adm_dm_with_owner', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_dm_with_owner (норма: Личные беседы — только с сотрудником)', sqlerrm); end;
  begin perform public.chat_open_dm('stress-chat-adm@example.invalid'); insert into r(t, v) values ('adm_dm_with_self', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_dm_with_self (норма: отказ)', sqlerrm); end;
  begin perform public.chat_open_dm('stress-chat-g@example.invalid'); insert into r(t, v) values ('adm_dm_with_guest', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_dm_with_guest (норма: У сотрудника нет доступа к чату)', sqlerrm); end;
  begin perform public.chat_open_dm('stress-chat-off@example.invalid'); insert into r(t, v) values ('adm_dm_with_inactive', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_dm_with_inactive (норма: Сотрудник не найден или выключен)', sqlerrm); end;
  begin perform public.chat_edit(current_setting('st.m_a2')::bigint, 'админ правит чужое'); insert into r(t, v) values ('adm_edit_foreign', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_edit_foreign (норма: Можно править только своё сообщение)', sqlerrm); end;
  begin j := public.chat_delete(current_setting('st.m_photo')::bigint);
    insert into r(t, v) values ('adm_delete_foreign (норма: deleted=true, путь фото вернулся=true)', 'deleted=' || (j->>'deleted') || ', путь фото вернулся=' || (j->>'photo_path' like 'chat/%')::text);
  exception when others then insert into r(t, v) values ('adm_delete_foreign', sqlerrm); end;
  -- deleted_body админу не отдаётся ни в странице, ни в опросе
  begin
    select x into d from json_array_elements(public.chat_messages(pa::uuid, null, 100, current_setting('st.m_photo')::bigint)) x
      where (x->>'id')::bigint = current_setting('st.m_photo')::bigint;
    insert into r(t, v) values ('adm_messages_no_deleted_body (норма: найдено=true, deleted_body нет=true)',
      'найдено=' || (d is not null)::text || ', deleted_body нет=' || (d->>'deleted_body' is null)::text);
    d := null;
    select x into d from json_array_elements(public.chat_poll(pa::uuid, current_setting('st.m_a')::bigint, 0)->'changed') x
      where (x->>'id')::bigint = current_setting('st.m_photo')::bigint;
    insert into r(t, v) values ('adm_poll_no_deleted_body (норма: найдено=true, deleted_body нет=true)',
      'найдено=' || (d is not null)::text || ', deleted_body нет=' || (d->>'deleted_body' is null)::text);
  exception when others then insert into r(t, v) values ('adm_no_deleted_body', sqlerrm); end;
  begin perform public.chat_pin(current_setting('st.m_photo')::bigint, true); insert into r(t, v) values ('adm_pin_deleted', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_pin_deleted (норма: Удалённое не закрепить)', sqlerrm); end;
  begin perform public.chat_pin(current_setting('st.m_a2')::bigint, true); insert into r(t, v) values ('adm_pin (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('adm_pin', sqlerrm); end;
  for mid in select (x->>'id')::bigint from json_array_elements(public.chat_messages(pa::uuid, null, 100)) x where x->>'body' ~ '^m[0-9]+$' order by 1 limit 10 loop
    begin perform public.chat_pin(mid, true); ok := ok + 1; exception when others then e := sqlerrm; end;
  end loop;
  insert into r(t, v) values ('adm_pin_limit (норма: 9 и отказ — всего 10 на беседу)', ok || ' закреплено, следующее: ' || coalesce(e, 'ПРОШЛО!'));
  begin j := public.chat_people();
    insert into r(t, v) values ('adm_people (норма: owner/admin нет=true, dm с a1 есть=true)',
      'owner/admin нет=' || (not exists (select 1 from json_array_elements(j) x where x->>'role' in ('owner', 'admin')))::text
      || ', dm с a1 есть=' || exists (select 1 from json_array_elements(j) x where x->>'email' = 'stress-chat-a1@example.invalid' and x->>'dm_id' = current_setting('st.dm_adm'))::text);
  exception when others then insert into r(t, v) values ('adm_people', sqlerrm); end;
  begin perform public.chat_trash_list(); insert into r(t, v) values ('adm_trash_list', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_trash_list (норма: Только владелец)', sqlerrm); end;
end $$;
insert into r(t, v) select 'adm_storage_select_deleted_photo (норма: 1 — админ может удалить файл)', count(*)::text from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || current_setting('st.pa') || '/a1.jpg';


-- ===== 7б. Второй админ: чужую личку админа не видит, сообщения админа не удаляет =====
select set_config('request.jwt.claims', '{"email":"stress-chat-adm2@example.invalid","sub":"00000000-0000-4000-8000-0000000000cb","role":"authenticated"}', true);
do $$
declare j json;
begin
  begin j := public.chat_threads();
    insert into r(t, v) values ('adm2_threads (норма: dm первого админа не видно=true)',
      'dm первого админа не видно=' || (not exists (select 1 from json_array_elements(j) x where x->>'id' = current_setting('st.dm_adm')))::text);
  exception when others then insert into r(t, v) values ('adm2_threads', sqlerrm); end;
  begin perform public.chat_messages(current_setting('st.dm_adm')::uuid); insert into r(t, v) values ('adm2_read_dm_of_adm', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm2_read_dm_of_adm (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin j := public.chat_poll(current_setting('st.dm_adm')::uuid, null, 0); insert into r(t, v) values ('adm2_poll_dm_of_adm (норма: gone=true)', 'gone=' || (j->>'gone')); exception when others then insert into r(t, v) values ('adm2_poll_dm_of_adm', sqlerrm); end;
  begin insert into r(t, v) values ('adm2_direct_select_dm_of_adm (норма: 0)', (select count(*) from public.chat_messages where thread_id = current_setting('st.dm_adm')::uuid)::text); exception when others then insert into r(t, v) values ('adm2_direct_select_dm_of_adm', sqlerrm); end;
  begin perform public.chat_send(current_setting('st.dm_adm')::uuid, 'в чужую личку', gen_random_uuid()); insert into r(t, v) values ('adm2_write_dm_of_adm', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm2_write_dm_of_adm (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin perform public.chat_delete(current_setting('st.m_adm_pa')::bigint); insert into r(t, v) values ('adm2_delete_admin_message', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm2_delete_admin_message (норма: Сообщения владельца и админов удаляет только автор или владелец)', sqlerrm); end;
end $$;

-- ===== 8. После удаления: сотрудники =====
select set_config('request.jwt.claims', '{"email":"stress-chat-a2@example.invalid","sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
insert into r(t, v) select 'a2_storage_select_deleted_photo (норма: 0)', count(*)::text from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || current_setting('st.pa') || '/a1.jpg';
do $$
declare n int; j json;
begin
  begin delete from storage.objects where bucket_id = 'chat-files' and name = 'chat/' || current_setting('st.pa') || '/a1.jpg'; get diagnostics n = row_count; insert into r(t, v) values ('a2_storage_delete_foreign (норма: 0 строк)', n || ' строк'); exception when others then insert into r(t, v) values ('a2_storage_delete_foreign (норма: отказ)', sqlerrm); end;
  begin perform public.chat_messages(current_setting('st.dm_adm')::uuid); insert into r(t, v) values ('a2_read_dm_of_a1', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a2_read_dm_of_a1 (норма: Нет доступа к этой беседе)', sqlerrm); end;
  begin j := public.chat_unread(); insert into r(t, v) values ('a2_unread (норма: больше 0)', j->>'total'); exception when others then insert into r(t, v) values ('a2_unread', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare j json; d json; mx bigint; x0 bigint; pa text := current_setting('st.pa');
begin
  begin j := public.chat_messages(pa::uuid, null, 100, current_setting('st.m_photo')::bigint);
    select x into d from json_array_elements(j) x where (x->>'id')::bigint = current_setting('st.m_photo')::bigint;
    insert into r(t, v) values ('a1_sees_deleted (норма: body пусто=true, deleted_at есть=true, deleted_body нет=true, фото нет=true)',
      'body пусто=' || ((d->>'body') = '')::text || ', deleted_at есть=' || (d->>'deleted_at' is not null)::text
      || ', deleted_body нет=' || (not (d::jsonb ? 'deleted_body'))::text || ', фото нет=' || (d->>'photo_path' is null)::text);
  exception when others then insert into r(t, v) values ('a1_sees_deleted', sqlerrm); end;
  begin perform public.chat_send(pa::uuid, 'ответ на удалённое', gen_random_uuid(), null, current_setting('st.m_photo')::bigint); insert into r(t, v) values ('a1_reply_deleted', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_reply_deleted (норма: Нельзя ответить на удалённое сообщение)', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'ответ', gen_random_uuid(), null, current_setting('st.m_a2')::bigint);
    d := (select x from json_array_elements(public.chat_messages(pa::uuid, null, 1)) x);
    insert into r(t, v) values ('a1_reply_ok (норма: цитата есть, автор не почта)', coalesce(d->'reply'->>'author_label', 'нет цитаты'));
  exception when others then insert into r(t, v) values ('a1_reply_ok', sqlerrm); end;
  begin j := public.chat_poll(pa::uuid, current_setting('st.m_a')::bigint, 0);
    insert into r(t, v) values ('a1_poll_changed (норма: удалённое в changed=true, закреп в pins=true)',
      'удалённое в changed=' || exists (select 1 from json_array_elements(j->'changed') x where x->>'id' = current_setting('st.m_photo'))::text
      || ', закреп в pins=' || exists (select 1 from json_array_elements(j->'pins') x where x->>'id' = current_setting('st.m_a2'))::text);
  exception when others then insert into r(t, v) values ('a1_poll_changed', sqlerrm); end;
  begin
    mx := (select max((x->>'id')::bigint) from json_array_elements(public.chat_messages(pa::uuid, null, 1)) x);
    j := public.chat_read(pa::uuid, 9223372036854775807);
    insert into r(t, v) values ('a1_read_beyond_max (норма: last_id = последнее=true)', 'last_id = последнее=' || ((j->>'last_id')::bigint = mx)::text);
    j := public.chat_read(pa::uuid, 1);
    insert into r(t, v) values ('a1_read_backwards (норма: не уменьшилось=true)', 'не уменьшилось=' || ((j->>'last_id')::bigint = mx)::text);
  exception when others then insert into r(t, v) values ('a1_read', sqlerrm); end;
  begin j := public.chat_threads();
    insert into r(t, v) values ('a1_threads_dm (норма: Админ, Владелец; виртуальной нет=true)',
      (select string_agg(x->>'title', ', ' order by x->>'title') from json_array_elements(j) x where x->>'kind' = 'dm')
      || '; виртуальной нет=' || (not exists (select 1 from json_array_elements(j) x where (x->>'virtual')::boolean))::text);
  exception when others then insert into r(t, v) values ('a1_threads_dm', sqlerrm); end;
  -- окно вокруг сообщения: p_limit/2 (мин. 1) с id ≤ p_around, остальное — после
  begin
    x0 := (public.chat_messages(pa::uuid, null, 100)->50->>'id')::bigint;
    j := public.chat_messages(pa::uuid, null, 10, x0);
    insert into r(t, v) values ('a1_around_10 (норма: до=5, после=5, само есть=true)',
      'до=' || (select count(*) from json_array_elements(j) x where (x->>'id')::bigint <= x0)
      || ', после=' || (select count(*) from json_array_elements(j) x where (x->>'id')::bigint > x0)
      || ', само есть=' || exists (select 1 from json_array_elements(j) x where (x->>'id')::bigint = x0)::text);
    j := public.chat_messages(pa::uuid, null, 7, x0);
    insert into r(t, v) values ('a1_around_7 (норма: до=3, после=4)',
      'до=' || (select count(*) from json_array_elements(j) x where (x->>'id')::bigint <= x0)
      || ', после=' || (select count(*) from json_array_elements(j) x where (x->>'id')::bigint > x0));
    j := public.chat_messages(pa::uuid, null, 1, x0);
    insert into r(t, v) values ('a1_around_1 (норма: до=1, после=0)',
      'до=' || (select count(*) from json_array_elements(j) x where (x->>'id')::bigint <= x0)
      || ', после=' || (select count(*) from json_array_elements(j) x where (x->>'id')::bigint > x0));
  exception when others then insert into r(t, v) values ('a1_around', sqlerrm); end;
  begin perform public.chat_messages(pa::uuid, null, 10, current_setting('st.m_all')::bigint); insert into r(t, v) values ('a1_around_other_thread', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_around_other_thread (норма: Сообщение не найдено)', sqlerrm); end;
  -- утечка почт: ни одной «.invalid» в выдаче сотруднику
  begin insert into r(t, v) values ('a1_no_emails (норма: false false false)',
      (position('.invalid' in public.chat_threads()::text) > 0)::text || ' '
      || (position('.invalid' in public.chat_poll(pa::uuid, null, 0)::text) > 0)::text || ' '
      || (position('.invalid' in public.chat_messages(pa::uuid, null, 100)::text) > 0)::text);
  exception when others then insert into r(t, v) values ('a1_no_emails', sqlerrm); end;
end $$;

-- ===== 8б. Чистка фото 90 дней (без входа): фото в dm a1 «состарено» на 91 день =====
reset role;
select set_config('st.rev_dm', (select rev::text from public.chat_threads where id = current_setting('st.dm_own')::uuid), true);
update public.chat_messages set created_at = now() - interval '91 days' where id = current_setting('st.m_dm_photo')::bigint;
select set_config('st.pruned', public.chat_prune()::text, true);
insert into r(t, v) select 'prune_91_days (норма: очищено ≥1=true, photo_path пусто=true, в корзине=true, rev вырос=true, touched=rev=true)',
  'очищено ≥1=' || (current_setting('st.pruned')::int >= 1)::text
  || ', photo_path пусто=' || ((select m.photo_path from public.chat_messages m where m.id = current_setting('st.m_dm_photo')::bigint) is null)::text
  || ', в корзине=' || exists (select 1 from public.chat_files_trash x where x.path = 'chat/' || current_setting('st.dm_own') || '/dm.jpg')::text
  || ', rev вырос=' || ((select t.rev from public.chat_threads t where t.id = current_setting('st.dm_own')::uuid) > current_setting('st.rev_dm')::bigint)::text
  || ', touched=rev=' || ((select m.touched_rev from public.chat_messages m where m.id = current_setting('st.m_dm_photo')::bigint)
                          = (select t.rev from public.chat_threads t where t.id = current_setting('st.dm_own')::uuid))::text;
set local role authenticated;

-- ===== 9. Владелец =====
select set_config('request.jwt.claims', json_build_object('email', current_setting('st.owner'), 'sub', '00000000-0000-4000-8000-0000000000cf', 'role', 'authenticated')::text, true);
do $$
declare j json; d json; pa text := current_setting('st.pa');
begin
  begin j := public.chat_threads();
    insert into r(t, v) values ('owner_sees_dms (норма: свой=true, админа=true)',
      'свой=' || exists (select 1 from json_array_elements(j) x where x->>'id' = current_setting('st.dm_own'))::text
      || ', админа=' || exists (select 1 from json_array_elements(j) x where x->>'id' = current_setting('st.dm_adm'))::text);
  exception when others then insert into r(t, v) values ('owner_sees_dms', sqlerrm); end;
  begin j := public.chat_messages(pa::uuid, null, 100, current_setting('st.m_photo')::bigint);
    select x into d from json_array_elements(j) x where (x->>'id')::bigint = current_setting('st.m_photo')::bigint;
    insert into r(t, v) values ('owner_deleted_body (норма: Фото витрины)', coalesce(d->>'deleted_body', 'нет'));
  exception when others then insert into r(t, v) values ('owner_deleted_body', sqlerrm); end;
  begin
    select x into d from json_array_elements(public.chat_poll(pa::uuid, current_setting('st.m_a')::bigint, 0)->'changed') x
      where (x->>'id')::bigint = current_setting('st.m_photo')::bigint;
    insert into r(t, v) values ('owner_poll_deleted_body (норма: Фото витрины)', coalesce(d->>'deleted_body', 'нет'));
  exception when others then insert into r(t, v) values ('owner_poll_deleted_body', sqlerrm); end;
  begin j := public.chat_send(pa::uuid, 'Сообщение владельца', '00000000-0000-4000-8000-00000000e001'); perform set_config('st.m_own_pa', j->>'id', true);
    insert into r(t, v) values ('owner_write_point (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('owner_write_point', sqlerrm); end;
  begin j := public.chat_delete(current_setting('st.m_adm_pa')::bigint); insert into r(t, v) values ('owner_delete_admin_message (норма: deleted=true)', 'deleted=' || (j->>'deleted')); exception when others then insert into r(t, v) values ('owner_delete_admin_message', sqlerrm); end;
  begin perform public.chat_send(current_setting('st.dm_adm')::uuid, 'владелец пишет в dm админа', gen_random_uuid()); insert into r(t, v) values ('owner_write_admin_dm', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('owner_write_admin_dm (норма: В эту беседу писать нельзя)', sqlerrm); end;
  begin j := public.chat_send(current_setting('st.dm_own')::uuid, 'Ответ владельца', gen_random_uuid()); perform set_config('st.m_own_dm', j->>'id', true); insert into r(t, v) values ('owner_write_own_dm (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('owner_write_own_dm', sqlerrm); end;
  begin j := public.chat_trash_list(); insert into r(t, v) values ('owner_trash_list (норма: фото удалённого в списке=true)', exists (select 1 from json_array_elements_text(j->'paths') p where p = 'chat/' || pa || '/a1.jpg')::text); exception when others then insert into r(t, v) values ('owner_trash_list', sqlerrm); end;
  begin j := public.chat_trash_done(array['chat/' || pa || '/a1.jpg']); insert into r(t, v) values ('owner_trash_done_file_still_there (норма: 0 — файл ещё в хранилище)', j->>'removed'); exception when others then insert into r(t, v) values ('owner_trash_done', sqlerrm); end;
  begin j := public.chat_orphans(); insert into r(t, v) values ('owner_orphans (норма: список, свежие файлы не входят)', json_array_length(j->'paths') || ' путей'); exception when others then insert into r(t, v) values ('owner_orphans', sqlerrm); end;
end $$;

-- ===== 9б. Админ не удаляет сообщение владельца =====
select set_config('request.jwt.claims', '{"email":"stress-chat-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000c8","role":"authenticated"}', true);
do $$ begin
  begin perform public.chat_delete(current_setting('st.m_own_pa')::bigint); insert into r(t, v) values ('adm_delete_owner_message', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_delete_owner_message (норма: Сообщения владельца и админов удаляет только автор или владелец)', sqlerrm); end;
end $$;

-- ===== 9в. Почта владельца не уходит сотруднику (ни в списке, ни в ленте, ни в цитате); сама почта не печатается =====
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare j json; pa text := current_setting('st.pa'); dm text := current_setting('st.dm_own'); em text := current_setting('st.owner');
begin
  begin j := public.chat_send(dm::uuid, 'Спасибо', gen_random_uuid(), null, current_setting('st.m_own_dm')::bigint);
    insert into r(t, v) values ('a1_reply_to_owner (норма: принято)', 'принято'); exception when others then insert into r(t, v) values ('a1_reply_to_owner', sqlerrm); end;
  begin insert into r(t, v) values ('a1_owner_label_in_point (норма: Владелец)',
      coalesce((select x->>'author_label' from json_array_elements(public.chat_messages(pa::uuid, null, 100)) x
                where (x->>'id')::bigint = current_setting('st.m_own_pa')::bigint), 'нет'));
  exception when others then insert into r(t, v) values ('a1_owner_label_in_point', sqlerrm); end;
  begin insert into r(t, v) values ('a1_no_owner_email (норма: false false false false false)',
      (position(em in public.chat_threads()::text) > 0)::text || ' '
      || (position(em in public.chat_poll(dm::uuid, null, 0)::text) > 0)::text || ' '
      || (position(em in public.chat_messages(dm::uuid, null, 100)::text) > 0)::text || ' '
      || (position(em in public.chat_poll(pa::uuid, null, 0)::text) > 0)::text || ' '
      || (position(em in public.chat_messages(pa::uuid, null, 100)::text) > 0)::text);
  exception when others then insert into r(t, v) values ('a1_no_owner_email', sqlerrm); end;
end $$;

-- ===== 9г. Продавец A4: граница суток лимита — полночь Ташкента (19:00 UTC накануне) =====
-- 300 сообщений в 23:59 Ташкента вчера (18:59 UTC) в сегодняшний лимит не входят; 299 из них на 00:01 (19:01 UTC) — входят.
reset role;
insert into public.chat_messages(thread_id, author_email, author_label, client_id, body, created_at)
  select current_setting('st.pa')::uuid, 'stress-chat-a4@example.invalid', '', md5('a4-edge-' || i)::uuid, 'граница ' || i,
         (date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent') - interval '1 minute'
  from generate_series(1, 300) i;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-chat-a4@example.invalid","sub":"00000000-0000-4000-8000-0000000000ca","role":"authenticated"}', true);
do $$ begin
  begin perform public.chat_send(current_setting('st.pa')::uuid, 'после полуночи', gen_random_uuid()); insert into r(t, v) values ('a4_limit_2359_yesterday (норма: принято — 300 в 23:59 Ташкента вчера не считаются)', 'принято');
  exception when others then insert into r(t, v) values ('a4_limit_2359_yesterday', sqlerrm); end;
end $$;
reset role;
update public.chat_messages set created_at = (date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent') + interval '1 minute'
  where author_email = 'stress-chat-a4@example.invalid' and body ~ '^граница [0-9]+$' and body <> 'граница 300';
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-chat-a4@example.invalid","sub":"00000000-0000-4000-8000-0000000000ca","role":"authenticated"}', true);
do $$ begin
  begin perform public.chat_send(current_setting('st.pa')::uuid, 'ещё одно', gen_random_uuid()); insert into r(t, v) values ('a4_limit_0001_today', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('a4_limit_0001_today (норма: Лимит: 300 сообщений в сутки — 299 в 00:01 + 1)', sqlerrm); end;
end $$;

-- ===== 9д. Упоминания (миграция 20261216_02_chat_mentions.sql) =====
-- Ключи участников считаются здесь без входа (как в chat_member_rows): md5(соль:почта:беседа). Почты в вывод не попадают.
reset role;
-- сотрудник с подписью из спецсимволов регулярных выражений
insert into public.members(email, role, point, label) values ('stress-chat-sp@example.invalid', 'seller', 'Стресс-А', 'Тест (А+) [1]');
do $$
declare s text := public.chat_msalt(); em text;
begin
  foreach em in array array['a1', 'a2', 'a3', 'a4', 'b1', 'z1', 'mk', 'g', 'off', 'adm', 'adm2', 'sp'] loop
    perform set_config('st.k_' || em || '_pa', md5(s || ':stress-chat-' || em || '@example.invalid:' || current_setting('st.pa')), true);
    perform set_config('st.k_' || em || '_pb', md5(s || ':stress-chat-' || em || '@example.invalid:' || current_setting('st.pb')), true);
    perform set_config('st.k_' || em || '_all', md5(s || ':stress-chat-' || em || '@example.invalid:' || current_setting('st.all')), true);
  end loop;
  perform set_config('st.k_own_pa', md5(s || ':' || current_setting('st.owner') || ':' || current_setting('st.pa')), true);
  perform set_config('st.k_own_pb', md5(s || ':' || current_setting('st.owner') || ':' || current_setting('st.pb')), true);
  perform set_config('st.k_own_dm', md5(s || ':' || current_setting('st.owner') || ':' || current_setting('st.dm_own')), true);
  perform set_config('st.k_a1_dmadm', md5(s || ':stress-chat-a1@example.invalid:' || current_setting('st.dm_adm')), true);
end $$;
-- a3 без записи «прочитано» в Стресс-А и упоминание старше 3 дней: в счётчик не входит (baseline)
delete from public.chat_reads where email = 'stress-chat-a3@example.invalid' and thread_id = current_setting('st.pa')::uuid;
insert into public.chat_messages(thread_id, author_email, author_label, client_id, body, created_at, mentions, mention_emails)
  values (current_setting('st.pa')::uuid, 'stress-chat-a2@example.invalid', '', gen_random_uuid(), '@Кассир Стресс-А старое',
          now() - interval '4 days', jsonb_build_array(jsonb_build_object('key', current_setting('st.k_a3_pa'), 'label', 'Кассир Стресс-А')),
          array['stress-chat-a3@example.invalid']);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  begin perform public.chat_members(current_setting('st.pa')::uuid); insert into r(t, v) values ('m_anon_members', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_anon_members (норма: отказ)', sqlerrm); end;
end $$;
reset role;
set local role authenticated;

-- состав списков, почт нет
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare j json; ks text[]; e text;
begin
  begin j := public.chat_members(current_setting('st.pa')::uuid); ks := array(select x->>'key' from json_array_elements(j) x);
    insert into r(t, v) values ('m_a1_pa (норма: есть=true, лишних=false, Все=false, почт=false, ключ 32 hex=true)',
      'есть=' || (ks @> array[current_setting('st.k_a2_pa'), current_setting('st.k_a3_pa'), current_setting('st.k_a4_pa'), current_setting('st.k_mk_pa'),
                              current_setting('st.k_adm_pa'), current_setting('st.k_adm2_pa'), current_setting('st.k_own_pa')])::text
      || ', лишних=' || (ks && array[current_setting('st.k_a1_pa'), current_setting('st.k_b1_pa'), current_setting('st.k_z1_pa'), current_setting('st.k_g_pa'), current_setting('st.k_off_pa')])::text
      || ', Все=' || ('all' = any(ks))::text
      || ', почт=' || (position('@' in j::text) > 0 or position(current_setting('st.owner') in j::text) > 0)::text
      || ', ключ 32 hex=' || (select bool_and(x ~ '^[0-9a-f]{32}$') from unnest(ks) x)::text);
    insert into r(t, v) values ('m_a1_pa_labels (норма: Продавец Стресс-А | Продавец Стресс-А 2 | Кассир Стресс-А | Маркетолог Стресс-Б)',
      (select string_agg(coalesce((select x->>'label' from json_array_elements(j) x where x->>'key' = current_setting('st.k_' || w || '_pa')), 'нет'), ' | ' order by o)
       from unnest(array['a2', 'a4', 'a3', 'mk']) with ordinality u(w, o)));
    insert into r(t, v) values ('m_a1_pa_order (норма: true — владелец и админы сверху)',
      ((select min(o) from json_array_elements(j) with ordinality x(v, o) where v->>'key' in (current_setting('st.k_own_pa'), current_setting('st.k_adm_pa'), current_setting('st.k_adm2_pa')))
        = 1 and (select max(o) from json_array_elements(j) with ordinality x(v, o) where v->>'key' in (current_setting('st.k_own_pa'), current_setting('st.k_adm_pa'), current_setting('st.k_adm2_pa')))
        < (select min(o) from json_array_elements(j) with ordinality x(v, o) where v->>'key' = current_setting('st.k_a2_pa')))::text);
  exception when others then insert into r(t, v) values ('m_a1_pa', sqlerrm); end;
  begin j := public.chat_members(current_setting('st.all')::uuid); ks := array(select x->>'key' from json_array_elements(j) x);
    insert into r(t, v) values ('m_a1_all (норма: есть=true, лишних=false, почт=false)',
      'есть=' || (ks @> array[current_setting('st.k_a2_all'), current_setting('st.k_b1_all'), current_setting('st.k_mk_all'), current_setting('st.k_z1_all'), current_setting('st.k_adm_all')])::text
      || ', лишних=' || (ks && array[current_setting('st.k_a1_all'), current_setting('st.k_g_all'), current_setting('st.k_off_all'), 'all'])::text
      || ', почт=' || (position('@' in j::text) > 0)::text);
  exception when others then insert into r(t, v) values ('m_a1_all', sqlerrm); end;
  begin j := public.chat_members(current_setting('st.dm_own')::uuid);
    insert into r(t, v) values ('m_a1_dm (норма: 1 участник — владелец=true)', json_array_length(j) || ' участник — владелец=' || (j->0->>'key' = current_setting('st.k_own_dm'))::text);
  exception when others then insert into r(t, v) values ('m_a1_dm', sqlerrm); end;
  begin perform public.chat_members(current_setting('st.pb')::uuid); insert into r(t, v) values ('m_a1_members_pb', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_a1_members_pb (норма: Нет доступа к этой беседе)', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-chat-mk@example.invalid","sub":"00000000-0000-4000-8000-0000000000c5","role":"authenticated"}', true);
do $$ begin
  begin perform public.chat_members(current_setting('st.pa')::uuid); insert into r(t, v) values ('m_mk_members_view_point', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_mk_members_view_point (норма: В эту беседу писать нельзя — точка просмотра)', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-chat-b1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c4","role":"authenticated"}', true);
do $$
declare j json; ks text[];
begin
  begin j := public.chat_members(current_setting('st.pb')::uuid); ks := array(select x->>'key' from json_array_elements(j) x);
    insert into r(t, v) values ('m_b1_pb (норма: есть=true, лишних=false)',
      'есть=' || (ks @> array[current_setting('st.k_mk_pb'), current_setting('st.k_adm_pb'), current_setting('st.k_adm2_pb'), current_setting('st.k_own_pb')])::text
      || ', лишних=' || (ks && array[current_setting('st.k_b1_pb'), current_setting('st.k_a1_pb'), current_setting('st.k_a2_pb'), current_setting('st.k_a3_pb'), current_setting('st.k_a4_pb'), current_setting('st.k_z1_pb'), 'all'])::text);
  exception when others then insert into r(t, v) values ('m_b1_pb', sqlerrm); end;
  -- ключ чужой беседы (pa) и свой ключ — отбрасываются, сообщение уходит
  begin j := public.chat_send(current_setting('st.pb')::uuid, '@Тест Первый @Маркетолог Стресс-Б @Продавец Стресс-Б', gen_random_uuid(), null, null, null,
                              array[current_setting('st.k_a1_pa'), current_setting('st.k_mk_pa'), current_setting('st.k_b1_pb')]);
    insert into r(t, v) values ('m_b1_foreign_and_own_keys (норма: принято, упоминаний 0)', 'принято, упоминаний '
      || (select json_array_length(x->'mentions') from json_array_elements(public.chat_messages(current_setting('st.pb')::uuid, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint));
  exception when others then insert into r(t, v) values ('m_b1_foreign_and_own_keys', sqlerrm); end;
end $$;

-- админ: «Все» первой строкой, dm — только собеседник; владелец в чужом dm админа — списка нет
select set_config('request.jwt.claims', '{"email":"stress-chat-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000c8","role":"authenticated"}', true);
do $$
declare j json;
begin
  begin j := public.chat_members(current_setting('st.pa')::uuid);
    insert into r(t, v) values ('m_adm_pa (норма: первая=Все, себя нет=true, почт=false)', 'первая=' || (j->0->>'label') || ', себя нет='
      || (not exists (select 1 from json_array_elements(j) x where x->>'key' = current_setting('st.k_adm_pa')))::text || ', почт=' || (position('@' in j::text) > 0)::text);
  exception when others then insert into r(t, v) values ('m_adm_pa', sqlerrm); end;
  begin j := public.chat_members(current_setting('st.dm_adm')::uuid);
    insert into r(t, v) values ('m_adm_dm (норма: 1, a1=true, без Все)', json_array_length(j) || ', a1=' || (j->0->>'key' = current_setting('st.k_a1_dmadm'))::text);
  exception when others then insert into r(t, v) values ('m_adm_dm', sqlerrm); end;
  begin perform public.chat_send(current_setting('st.dm_adm')::uuid, '@Все привет', gen_random_uuid(), null, null, null, array['all']);
    insert into r(t, v) values ('m_adm_all_in_dm', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_adm_all_in_dm (норма: В личной беседе нельзя упомянуть всех)', sqlerrm); end;
  begin
    perform set_config('st.adm_m0', public.chat_unread()->>'mentions', true);
    j := public.chat_send(current_setting('st.pa')::uuid, '@Все завтра собрание', gen_random_uuid(), null, null, null, array['all', 'ALL']);
    perform set_config('st.m_all', j->>'id', true);
    insert into r(t, v) values ('m_adm_all_pa (норма: принято)', 'принято');
    insert into r(t, v) values ('m_adm_all_author_counter (норма: +0 — автор @Все не считается упомянутым)',
      '+' || ((public.chat_unread()->>'mentions')::int - current_setting('st.adm_m0')::int)::text);
  exception when others then insert into r(t, v) values ('m_adm_all_pa', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"' || current_setting('st.owner') || '","sub":"00000000-0000-4000-8000-0000000000cf","role":"authenticated"}', true);
do $$ begin
  begin perform public.chat_members(current_setting('st.dm_adm')::uuid); insert into r(t, v) values ('m_owner_members_admin_dm', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_owner_members_admin_dm (норма: В эту беседу писать нельзя)', sqlerrm); end;
end $$;

-- a2: стартовые счётчики (после @Все от админа: +1)
select set_config('request.jwt.claims', '{"email":"stress-chat-a2@example.invalid","sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
do $$
declare j json;
begin
  j := public.chat_unread(); perform set_config('st.a2_m0', j->>'mentions', true);
  insert into r(t, v) values ('m_a2_unread_shape (норма: total и mentions есть)', 'total=' || coalesce((j->>'total' is not null)::text, 'нет') || ', mentions=' || coalesce((j->>'mentions' is not null)::text, 'нет'));
end $$;

-- a1 пишет с упоминаниями
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare j json; d json; pa uuid := current_setting('st.pa')::uuid;
begin
  begin j := public.chat_send(pa, 'Привет, @Продавец Стресс-А, глянь витрину', '00000000-0000-4000-8000-00000000f001', null, null, null, array[current_setting('st.k_a2_pa')]);
    perform set_config('st.m_men1', j->>'id', true);
    insert into r(t, v) values ('m_a1_send_a2 (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('m_a1_send_a2', sqlerrm); end;
  begin j := public.chat_send(pa, 'Привет, @Продавец Стресс-А, глянь витрину', '00000000-0000-4000-8000-00000000f001', null, null, null, array[current_setting('st.k_a2_pa')]);
    insert into r(t, v) values ('m_a1_repeat (норма: dup=true)', 'dup=' || (j->>'dup'));
  exception when others then insert into r(t, v) values ('m_a1_repeat', sqlerrm); end;
  -- длинная подпись первой: «@Продавец Стресс-А 2» — только a4, хотя переданы оба ключа
  begin j := public.chat_send(pa, '@Продавец Стресс-А 2, на кассу', gen_random_uuid(), null, null, null, array[current_setting('st.k_a2_pa'), current_setting('st.k_a4_pa')]);
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_longest_first (норма: Продавец Стресс-А 2)', (select string_agg(y->>'label', ', ') from json_array_elements(d->'mentions') y));
  exception when others then insert into r(t, v) values ('m_a1_longest_first', sqlerrm); end;
  -- подпись из спецсимволов регулярных выражений
  begin j := public.chat_send(pa, '@Тест (А+) [1], привет', gen_random_uuid(), null, null, null, array[current_setting('st.k_sp_pa')]);
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_special_label (норма: Тест (А+) [1])', coalesce((select string_agg(y->>'label', ', ') from json_array_elements(d->'mentions') y), 'нет'));
  exception when others then insert into r(t, v) values ('m_a1_special_label', sqlerrm); end;
  -- другой регистр: «@продавец стресс-а 2»
  begin j := public.chat_send(pa, '@продавец стресс-а 2 проверь', gen_random_uuid(), null, null, null, array[current_setting('st.k_a4_pa')]);
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_other_case (норма: Продавец Стресс-А 2)', coalesce((select string_agg(y->>'label', ', ') from json_array_elements(d->'mentions') y), 'нет'));
  exception when others then insert into r(t, v) values ('m_a1_other_case', sqlerrm); end;
  -- ключ есть, «@Подписи» в тексте нет — отбрасывается
  begin j := public.chat_send(pa, 'без упоминания', gen_random_uuid(), null, null, null, array[current_setting('st.k_a3_pa')]);
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_key_without_text (норма: 0)', json_array_length(d->'mentions')::text);
  exception when others then insert into r(t, v) values ('m_a1_key_without_text', sqlerrm); end;
  -- «@Кассир Стресс-Ая» — не граница слова
  begin j := public.chat_send(pa, 'a@Кассир Стресс-А и @Кассир Стресс-Ая', gen_random_uuid(), null, null, null, array[current_setting('st.k_a3_pa')]);
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_boundary (норма: 0)', json_array_length(d->'mentions')::text);
  exception when others then insert into r(t, v) values ('m_a1_boundary', sqlerrm); end;
  -- свой ключ, выключенный, без права chat, чужая точка — молча отбрасываются
  begin j := public.chat_send(pa, '@Тест Первый @Продавец Стресс-А @Маркетолог Стресс-А @Продавец Стресс-Б', gen_random_uuid(), null, null, null,
                              array[current_setting('st.k_a1_pa'), current_setting('st.k_off_pa'), current_setting('st.k_g_pa'), current_setting('st.k_b1_pa')]);
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_self_off_g_b1 (норма: 0)', json_array_length(d->'mentions')::text);
  exception when others then insert into r(t, v) values ('m_a1_self_off_g_b1', sqlerrm); end;
  -- мусор: null, пусто, не ключ — без ошибки
  begin perform public.chat_send(pa, 'мусор', gen_random_uuid(), null, null, null, array[null, '', 'zzz', '<b>x</b>', repeat('a', 5000)]);
    perform public.chat_send(pa, 'пусто', gen_random_uuid(), null, null, null, '{}'::text[]);
    perform public.chat_send(pa, 'null', gen_random_uuid(), null, null, null, null);
    insert into r(t, v) values ('m_a1_garbage (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('m_a1_garbage', sqlerrm); end;
  -- 21 одинаковый — одно упоминание; 21 уникальный — ошибка; 101 элемент — ошибка
  begin j := public.chat_send(pa, '@Кассир Стресс-А', gen_random_uuid(), null, null, null, array_fill(current_setting('st.k_a3_pa'), array[21]));
    select x into d from json_array_elements(public.chat_messages(pa, null, 100)) x where (x->>'id')::bigint = (j->>'id')::bigint;
    insert into r(t, v) values ('m_a1_21_same (норма: 1)', json_array_length(d->'mentions')::text);
  exception when others then insert into r(t, v) values ('m_a1_21_same', sqlerrm); end;
  begin perform public.chat_send(pa, 'много', gen_random_uuid(), null, null, null, array(select md5('k' || g.n) from generate_series(1, 21) g(n)));
    insert into r(t, v) values ('m_a1_21_unique', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_a1_21_unique (норма: Не больше 20 упоминаний в сообщении)', sqlerrm); end;
  begin perform public.chat_send(pa, 'очень много', gen_random_uuid(), null, null, null, array(select 'x' || g.n from generate_series(1, 101) g(n)));
    insert into r(t, v) values ('m_a1_101_items', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_a1_101_items (норма: Не больше 20 упоминаний в сообщении)', sqlerrm); end;
  begin perform public.chat_send(pa, '@Все', gen_random_uuid(), null, null, null, array['all']);
    insert into r(t, v) values ('m_a1_all', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('m_a1_all (норма: Упомянуть всех может только владелец или админ [42501])', sqlerrm || ' [' || sqlstate || ']'); end;
  -- старая сигнатура (6 именованных параметров)
  begin j := public.chat_send(p_thread => pa, p_body => 'старый вызов', p_client_id => gen_random_uuid(), p_photo => null, p_reply => null, p_peer => null);
    insert into r(t, v) values ('m_old_signature (норма: dup=false)', 'dup=' || (j->>'dup'));
  exception when others then insert into r(t, v) values ('m_old_signature', sqlerrm); end;
  -- упоминание a2, потом удалено: не считается
  begin j := public.chat_send(pa, '@Продавец Стресс-А удалю', gen_random_uuid(), null, null, null, array[current_setting('st.k_a2_pa')]);
    perform public.chat_delete((j->>'id')::bigint); perform set_config('st.m_men_del', j->>'id', true);
    insert into r(t, v) values ('m_a1_mention_deleted (норма: удалено)', 'удалено');
  exception when others then insert into r(t, v) values ('m_a1_mention_deleted', sqlerrm); end;
  -- второе подряд упоминание a2
  begin j := public.chat_send(pa, 'И ещё, @Продавец Стресс-А!', gen_random_uuid(), null, null, null, array[current_setting('st.k_a2_pa')]);
    perform set_config('st.m_men2', j->>'id', true);
    insert into r(t, v) values ('m_a1_second (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('m_a1_second', sqlerrm); end;
  -- правка не меняет упоминаний
  begin perform public.chat_edit(current_setting('st.m_men2')::bigint, 'И ещё!');
    insert into r(t, v) values ('m_a1_edit (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('m_a1_edit', sqlerrm); end;
  -- у автора счётчик не растёт
  begin insert into r(t, v) values ('m_a1_author_mentions_unread (норма: 1 — только @Все от админа, свои упоминания не считаются)',
      (select x->>'mentions_unread' from json_array_elements(public.chat_threads()) x where x->>'id' = pa::text));
  exception when others then insert into r(t, v) values ('m_a1_author_mentions_unread', sqlerrm); end;
end $$;
reset role;
insert into r(t, v) select 'm_edit_keeps_mentions (норма: true)', (mention_emails = array['stress-chat-a2@example.invalid'])::text
  from public.chat_messages where id = current_setting('st.m_men2')::bigint;
insert into r(t, v) select 'm_repeat_single_row (норма: 1)', count(*)::text
  from public.chat_messages where client_id = '00000000-0000-4000-8000-00000000f001';
set local role authenticated;

-- a2: счётчики растут, first_mention_id, mentions_me; после chat_read — ноль
select set_config('request.jwt.claims', '{"email":"stress-chat-a2@example.invalid","sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
do $$
declare j json; t json; d json; pa uuid := current_setting('st.pa')::uuid;
begin
  begin j := public.chat_unread();
    insert into r(t, v) values ('m_a2_mentions_total (норма: +2 — два живых упоминания, удалённое и повтор не считаются)', '+' || ((j->>'mentions')::int - current_setting('st.a2_m0')::int)::text);
  exception when others then insert into r(t, v) values ('m_a2_mentions_total', sqlerrm); end;
  begin select x into t from json_array_elements(public.chat_threads()) x where x->>'id' = pa::text;
    insert into r(t, v) values ('m_a2_thread (норма: mentions_unread=3 (2 + @Все), first=@Все от админа)',
      'mentions_unread=' || (t->>'mentions_unread') || ', first=' || case when (t->>'first_mention_id')::bigint = current_setting('st.m_all')::bigint then '@Все от админа' else coalesce(t->>'first_mention_id', 'null') end);
  exception when others then insert into r(t, v) values ('m_a2_thread', sqlerrm); end;
  begin j := public.chat_poll(pa, null, null);
    insert into r(t, v) values ('m_a2_poll_mentions (норма: есть)', case when j->>'mentions' is not null then 'есть' else 'нет' end);
    select x into d from json_array_elements(j->'messages') x where (x->>'id')::bigint = current_setting('st.m_men1')::bigint;
    insert into r(t, v) values ('m_a2_mentions_me (норма: true, Продавец Стресс-А)', (d->>'mentions_me') || ', ' || (d->'mentions'->0->>'label'));
    select x into d from json_array_elements(j->'messages') x where (x->>'id')::bigint = current_setting('st.m_men_del')::bigint;
    insert into r(t, v) values ('m_a2_deleted_mention (норма: false, 0)', (d->>'mentions_me') || ', ' || json_array_length(d->'mentions'));
    select x into d from json_array_elements(j->'messages') x where (x->>'id')::bigint = current_setting('st.m_all')::bigint;
    insert into r(t, v) values ('m_a2_all_mention (норма: true, Все)', (d->>'mentions_me') || ', ' || (d->'mentions'->0->>'label'));
  exception when others then insert into r(t, v) values ('m_a2_poll', sqlerrm); end;
  -- прочитано до первого упоминания: счётчик уменьшается, first — следующее
  begin perform public.chat_read(pa, current_setting('st.m_all')::bigint);
    select x into t from json_array_elements(public.chat_threads()) x where x->>'id' = pa::text;
    insert into r(t, v) values ('m_a2_read_first (норма: 2, first=первое от a1)', (t->>'mentions_unread') || ', first='
      || case when (t->>'first_mention_id')::bigint = current_setting('st.m_men1')::bigint then 'первое от a1' else coalesce(t->>'first_mention_id', 'null') end);
    perform public.chat_read(pa, 9223372036854775807);
    select x into t from json_array_elements(public.chat_threads()) x where x->>'id' = pa::text;
    insert into r(t, v) values ('m_a2_read_all (норма: 0, null)', (t->>'mentions_unread') || ', ' || coalesce(t->>'first_mention_id', 'null'));
  exception when others then insert into r(t, v) values ('m_a2_read', sqlerrm); end;
end $$;
-- a3: старое (до baseline) не считается, @Все — считается; у a1 сообщение админа с @Все тоже видно как mentions_me
select set_config('request.jwt.claims', '{"email":"stress-chat-a3@example.invalid","sub":"00000000-0000-4000-8000-0000000000c3","role":"authenticated"}', true);
do $$ begin
  begin insert into r(t, v) values ('m_a3_old_mention (норма: 2 в Стресс-А — @Все и «21 одинаковый»; упоминание старше 3 дней не считается)',
      (select x->>'mentions_unread' from json_array_elements(public.chat_threads()) x where x->>'id' = current_setting('st.pa')));
  exception when others then insert into r(t, v) values ('m_a3_old_mention', sqlerrm); end;
end $$;

-- ===== 10. Сотрудник выключен: dm в архиве, у самого — отказ =====
reset role;
update public.members set active = false where email = 'stress-chat-a1@example.invalid';
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-chat-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000c8","role":"authenticated"}', true);
do $$
declare j json;
begin
  begin j := public.chat_threads();
    insert into r(t, v) values ('adm_dm_after_deactivation (норма: archived=true, can_write=false)',
      (select 'archived=' || (x->>'archived') || ', can_write=' || (x->>'can_write') from json_array_elements(j) x where x->>'id' = current_setting('st.dm_adm')));
  exception when others then insert into r(t, v) values ('adm_dm_after_deactivation', sqlerrm); end;
  begin perform public.chat_send(current_setting('st.dm_adm')::uuid, 'в архив', gen_random_uuid()); insert into r(t, v) values ('adm_write_archived_dm', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('adm_write_archived_dm (норма: В эту беседу писать нельзя)', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-chat-a1@example.invalid","sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$ begin
  begin perform public.chat_poll(); insert into r(t, v) values ('a1_inactive_poll', 'ПРОШЛО!'); exception when others then insert into r(t, v) values ('a1_inactive_poll (норма: Нет доступа к чату, код 42501)', sqlerrm || ' [' || sqlstate || ']'); end;
end $$;
reset role;
select t, v from r order by at;
rollback;
