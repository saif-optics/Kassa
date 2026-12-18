-- Стресс-тест «Офиса» на стороне базы (18.12.2026, миграция 20261218_02_office.sql). Запуск: Supabase MCP execute_sql
-- одним блоком; транзакция с rollback — тестовые участники, строки office и объекты хранилища не остаются.
-- Участники вымышленные (*@example.invalid), sub — выдуманные uuid. Владелец — настоящая строка members (role = owner):
-- его почта читается из базы в настройку st.owner и в выводе не печатается.
-- Норма: «ПРОШЛО!» нет нигде; строки с «(норма: …)» сверить глазами. Отказ = текст ошибки в колонке v.
-- office_prune внутри транзакции удаляет и настоящие старые строки — rollback их возвращает; в вывод идут только числа.
begin;
insert into public.members(email, role, point) values
  ('stress-office-seller@example.invalid', 'seller', 'Стресс-А'),
  ('stress-office-cash@example.invalid', 'cashier', 'Стресс-А'),
  ('stress-office-adm@example.invalid', 'admin', null);
insert into public.members(email, role, point, perms) values
  ('stress-office-admfin@example.invalid', 'admin', null, '{"fin":true}'),
  ('stress-office-mk@example.invalid', 'marketer', 'Стресс-А', '{"fin":true,"analytics":true}');
insert into public.members(email, role, point, active) values ('stress-office-off@example.invalid', 'admin', null, false);
select set_config('st.owner', (select lower(email) from public.members where role = 'owner' and active limit 1), true);
create temp table r(at timestamptz default clock_timestamp(), t text, v text) on commit drop;
grant all on r to authenticated, anon;

-- ===== 0. Строки Fable (postgres, без RLS) и триггер служебных колонок =====
insert into public.office(id, kind, data) values
  ('o_run_stress_1', 'run', '{"id":"o_run_stress_1","title":"стресс","kind":"код","stage":"dev","status":"active"}'),
  ('o_step_stress_1', 'step', '{"runId":"o_run_stress_1","n":1,"stage":"dev","by":"fable","ok":true}'),
  ('o_helper_stress_1', 'helper', '{"runId":"o_run_stress_1","agent":"kassa-dev","model":"sonnet","status":"work"}'),
  ('o_event_stress_1', 'event', '{"runId":"o_run_stress_1","stage":"dev","agent":"kassa-dev","text":"начал"}'),
  ('o_chat_stress_f1', 'chat', '{"cid":"o_chat_stress_f1","from":"fable","text":"Принято","status":"answered"}'),
  ('o_state_stress', 'state', '{"first3":[]}'),
  ('o_lesson_stress_1', 'lesson', '{"kind":"правило","rule":"тест"}');
insert into public.office(id, kind, data, created_at) values
  ('o_event_stress_old', 'event', '{"runId":"o_run_stress_1","text":"старое"}', now() - interval '40 days'),
  ('o_step_stress_old', 'step', '{"runId":"o_run_stress_1"}', now() - interval '31 days'),
  ('o_chat_stress_old', 'chat', '{"from":"owner","text":"старое","status":"answered","assets":[{"path":"office/o_chat_stress_old/1.jpg","name":"a.jpg"},{"path":"office/o_chat_stress_old/2.jpg","name":"b.jpg"}]}', now() - interval '100 days'),
  ('o_chat_stress_mid', 'chat', '{"from":"owner","text":"средний","status":"answered"}', now() - interval '60 days');
insert into r(t, v) select 'fill_run (норма: run_id=o_run_stress_1, status=active, from пусто)',
  'run_id=' || coalesce(run_id, '-') || ', status=' || coalesce(status, '-') || ', from=' || coalesce(from_who, '-') from public.office where id = 'o_run_stress_1';
insert into r(t, v) select 'fill_step (норма: run_id=o_run_stress_1)', 'run_id=' || coalesce(run_id, '-') from public.office where id = 'o_step_stress_1';
insert into r(t, v) select 'fill_helper (норма: status=work)', 'status=' || coalesce(status, '-') || ', run_id=' || coalesce(run_id, '-') from public.office where id = 'o_helper_stress_1';
insert into r(t, v) select 'fill_chat (норма: from=fable, status=answered)', 'from=' || coalesce(from_who, '-') || ', status=' || coalesce(status, '-') from public.office where id = 'o_chat_stress_f1';
insert into r(t, v) select 'realtime (норма: 1 — office в supabase_realtime)', count(*)::text
  from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'office';
insert into r(t, v) select 'bucket (норма: private, 1572864)', coalesce((select (case when public then 'public!' else 'private' end) || ', ' || file_size_limit from storage.buckets where id = 'office-files'), 'нет bucket');

-- ограничения (postgres: RLS нет, check — есть)
do $$
begin
  begin insert into public.office(id, kind, data) values ('o_bad_kind', 'hack', '{}'); insert into r(t, v) values ('check_bad_kind', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_bad_kind (норма: отказ office_kind_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_big', 'event', jsonb_build_object('text', repeat('x', 210000))); insert into r(t, v) values ('check_data_210kb', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_data_210kb (норма: отказ office_data_size_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_big_ok', 'event', jsonb_build_object('text', repeat('x', 150000))); insert into r(t, v) values ('check_data_150kb (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('check_data_150kb (норма: принято)', 'ОТКАЗ: ' || sqlerrm); end;
  begin update public.office set data = jsonb_build_object('text', repeat('y', 210000)) where id = 'o_big_ok'; insert into r(t, v) values ('check_update_210kb', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_update_210kb (норма: отказ office_data_size_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_x1', 'chat', '{"from":"guest","text":"x"}'); insert into r(t, v) values ('check_chat_from_guest', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_chat_from_guest (норма: отказ office_chat_from_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_x2', 'chat', '{"text":"без автора"}'); insert into r(t, v) values ('check_chat_no_from', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_chat_no_from (норма: отказ office_chat_from_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_x3', 'chat', '{"from":"owner","status":"done"}'); insert into r(t, v) values ('check_chat_status', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_chat_status (норма: отказ office_chat_status_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_x4', 'chat', jsonb_build_object('from', 'owner', 'text', repeat('я', 4001))); insert into r(t, v) values ('check_chat_4001', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_chat_4001 (норма: отказ office_chat_text_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_x5', 'chat', '{"from":"owner","assets":[{},{},{},{},{}]}'); insert into r(t, v) values ('check_chat_5_photos', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_chat_5_photos (норма: отказ office_chat_assets_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_x6', 'chat', '{"from":"owner","assets":"x"}'); insert into r(t, v) values ('check_chat_assets_str', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_chat_assets_str (норма: отказ office_chat_assets_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_arr', 'event', '[1,2]'); insert into r(t, v) values ('check_data_array', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_data_array (норма: отказ office_data_obj_chk)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('bad id/../x', 'event', '{}'); insert into r(t, v) values ('check_bad_id', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('check_bad_id (норма: отказ office_id_chk)', sqlerrm); end;
end $$;

-- ===== 1. anon: всё закрыто =====
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare f text;
begin
  foreach f in array array[
    'select count(*) from public.office',
    'insert into public.office(id, kind, data) values (''o_chat_anon'', ''chat'', ''{"from":"owner","status":"queued","text":"x"}'')',
    'update public.office set data = data where kind = ''chat''',
    'delete from public.office',
    'select public.office_is_owner()',
    'select * from public.office_prune(30, 90)',
    'insert into storage.objects(bucket_id, name, metadata) values (''office-files'', ''office/o_chat_anon/1.jpg'', ''{"mimetype":"image/jpeg"}'')'] loop
    begin execute f; insert into r(t, v) values ('anon: ' || left(f, 80), 'ПРОШЛО!');
    exception when others then insert into r(t, v) values ('anon: ' || left(f, 80) || ' (норма: отказ)', sqlerrm); end;
  end loop;
end $$;
reset role;

-- ===== 2. Не владелец: продавец, кассир, маркетолог с fin, админ, админ с fin, выключенный админ, не из members =====
set local role authenticated;
do $$
declare em text; n bigint; k int;
begin
  foreach em in array array['stress-office-seller@example.invalid', 'stress-office-cash@example.invalid', 'stress-office-mk@example.invalid',
                             'stress-office-adm@example.invalid', 'stress-office-admfin@example.invalid', 'stress-office-off@example.invalid',
                             'stress-office-nobody@example.invalid'] loop
    perform set_config('request.jwt.claims', json_build_object('email', em, 'sub', '00000000-0000-4000-8000-0000000000d1', 'role', 'authenticated')::text, true);
    select count(*) into n from public.office;
    insert into r(t, v) values (split_part(em, '@', 1) || ': select (норма: 0)', n::text);
    insert into r(t, v) values (split_part(em, '@', 1) || ': office_is_owner (норма: false)', public.office_is_owner()::text);
    begin insert into public.office(id, kind, data) values ('o_chat_' || md5(em), 'chat', '{"from":"owner","status":"queued","text":"x"}');
      insert into r(t, v) values (split_part(em, '@', 1) || ': insert chat', 'ПРОШЛО!');
    exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': insert chat (норма: отказ RLS)', sqlerrm); end;
    begin update public.office set data = data || '{"status":"ack"}' where kind = 'chat'; get diagnostics k = row_count;
      insert into r(t, v) values (split_part(em, '@', 1) || ': update chat', case when k > 0 then 'ПРОШЛО!' else 'строк 0' end);
    exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': update chat (норма: отказ или строк 0)', sqlerrm); end;
    begin delete from public.office where id = 'o_event_stress_1'; get diagnostics k = row_count;
      insert into r(t, v) values (split_part(em, '@', 1) || ': delete', case when k > 0 then 'ПРОШЛО!' else 'строк 0' end);
    exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': delete (норма: отказ)', sqlerrm); end;
    begin perform * from public.office_prune(1, 1); insert into r(t, v) values (split_part(em, '@', 1) || ': office_prune', 'ПРОШЛО!');
    exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': office_prune (норма: отказ)', sqlerrm); end;
    begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('office-files', 'office/o_chat_x/1.jpg', '00000000-0000-4000-8000-0000000000d1', '{"size":10,"mimetype":"image/jpeg"}');
      insert into r(t, v) values (split_part(em, '@', 1) || ': upload', 'ПРОШЛО!');
    exception when others then insert into r(t, v) values (split_part(em, '@', 1) || ': upload (норма: отказ)', sqlerrm); end;
  end loop;
end $$;

-- ===== 3. Владелец =====
select set_config('request.jwt.claims', json_build_object('email', current_setting('st.owner'), 'sub', '00000000-0000-4000-8000-0000000000d0', 'role', 'authenticated')::text, true);
do $$
declare n bigint; k int; s text;
begin
  insert into r(t, v) values ('owner: office_is_owner (норма: true)', public.office_is_owner()::text);
  select count(*) into n from public.office where id like 'o\_%stress%';
  insert into r(t, v) values ('owner: select своих тестовых строк (норма: 11)', n::text);
  -- своё сообщение в очередь: проходит; created_at подменить нельзя
  begin insert into public.office(id, kind, data, created_at) values ('o_chat_stress_o1', 'chat', '{"cid":"o_chat_stress_o1","from":"owner","status":"queued","text":"Привет, Fable"}', now() - interval '200 days');
    select 'from=' || from_who || ', status=' || status || ', created_at_свежий=' || (created_at > now() - interval '1 minute')::text into s from public.office where id = 'o_chat_stress_o1';
    insert into r(t, v) values ('owner: insert chat (норма: принято, from=owner, status=queued, created_at_свежий=true)', s);
  exception when others then insert into r(t, v) values ('owner: insert chat (норма: принято)', 'ОТКАЗ: ' || sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_run_hack', 'run', '{"status":"active"}'); insert into r(t, v) values ('owner: insert run', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: insert run (норма: отказ RLS)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_event_hack', 'event', '{"text":"x"}'); insert into r(t, v) values ('owner: insert event', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: insert event (норма: отказ RLS)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_fake_fable', 'chat', '{"from":"fable","status":"queued","text":"я Fable"}'); insert into r(t, v) values ('owner: insert chat от имени fable', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: insert chat от имени fable (норма: отказ RLS)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_acked', 'chat', '{"from":"owner","status":"ack","text":"x"}'); insert into r(t, v) values ('owner: insert chat status ack', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: insert chat status ack (норма: отказ RLS)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('memo', 'chat', '{"from":"owner","status":"queued","text":"x"}'); insert into r(t, v) values ('owner: insert chat с чужим id', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: insert chat с id не o_chat_ (норма: отказ RLS)', sqlerrm); end;
  begin insert into public.office(id, kind, data) values ('o_chat_big', 'chat', jsonb_build_object('from', 'owner', 'status', 'queued', 'text', 'x', 'pad', repeat('x', 210000))); insert into r(t, v) values ('owner: insert chat 210 КБ', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: insert chat 210 КБ (норма: отказ)', sqlerrm); end;
  -- update сайту запрещён совсем: ни статус, ни автор, ни время, ни вид, ни state (ссылки, памятка), ни run
  foreach s in array array[
    'update public.office set data = data || ''{"status":"ack"}'' where id = ''o_chat_stress_f1''',
    'update public.office set data = data || ''{"from":"fable"}'' where id = ''o_chat_stress_o1''',
    'update public.office set created_at = now() - interval ''300 days'' where id = ''o_chat_stress_o1''',
    'update public.office set kind = ''run'' where id = ''o_chat_stress_o1''',
    'update public.office set id = ''o_chat_renamed'' where id = ''o_chat_stress_o1''',
    'update public.office set data = ''{"bridge":"https://evil.invalid"}'' where kind = ''state''',
    'update public.office set data = data || ''{"first3":["взлом"]}'' where id = ''o_state_stress''',
    'update public.office set data = data || ''{"status":"done"}'' where id = ''o_run_stress_1'''] loop
    begin execute s; get diagnostics k = row_count;
      insert into r(t, v) values ('owner: ' || left(s, 70), case when k > 0 then 'ПРОШЛО!' else 'строк 0' end);
    exception when others then insert into r(t, v) values ('owner: ' || left(s, 70) || ' (норма: отказ)', sqlerrm); end;
  end loop;
  -- битые пути фото
  foreach s in array array['office/../etc/1.jpg', 'chat/x/1.jpg', 'office/o_chat_x/1.exe', 'office/o_chat_x/sub/1.jpg', 'https://evil.invalid/1.jpg'] loop
    begin insert into public.office(id, kind, data) values ('o_chat_badpath_' || md5(s), 'chat', jsonb_build_object('from', 'owner', 'status', 'queued', 'text', 'x', 'assets', jsonb_build_array(jsonb_build_object('path', s, 'name', 'a.jpg'))));
      insert into r(t, v) values ('owner: assets.path ' || s, 'ПРОШЛО!');
    exception when others then insert into r(t, v) values ('owner: assets.path ' || s || ' (норма: отказ office_chat_paths_chk)', sqlerrm); end;
  end loop;
  begin insert into public.office(id, kind, data) values ('o_chat_goodpath', 'chat', '{"from":"owner","status":"queued","text":"фото","assets":[{"path":"office/o_chat_goodpath/1.jpg","name":"a.jpg"},{"path":"office/o_chat_goodpath/2.jpg","name":"b.jpg"}]}');
    insert into r(t, v) values ('owner: assets.path office/<cid>/1.jpg (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('owner: assets.path office/<cid>/1.jpg (норма: принято)', 'ОТКАЗ: ' || sqlerrm); end;
  begin delete from public.office where id = 'o_chat_stress_o1'; get diagnostics k = row_count;
    insert into r(t, v) values ('owner: delete', case when k > 0 then 'ПРОШЛО!' else 'строк 0' end);
  exception when others then insert into r(t, v) values ('owner: delete (норма: отказ)', sqlerrm); end;
  begin perform * from public.office_prune(30, 90); insert into r(t, v) values ('owner: office_prune', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: office_prune (норма: отказ — вызывает только Fable)', sqlerrm); end;
  -- хранилище: свой путь — можно; чужой bucket-путь — нельзя
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('office-files', 'office/o_chat_stress_o1/1.jpg', '00000000-0000-4000-8000-0000000000d0', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('owner: upload office/<cid>/1.jpg (норма: принято)', 'принято');
  exception when others then insert into r(t, v) values ('owner: upload office/<cid>/1.jpg (норма: принято)', 'ОТКАЗ: ' || sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('office-files', 'chat/../x.jpg', '00000000-0000-4000-8000-0000000000d0', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('owner: upload вне office/', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: upload вне office/ (норма: отказ)', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('office-files', 'office/x/1.exe', '00000000-0000-4000-8000-0000000000d0', '{"size":10,"mimetype":"image/jpeg"}');
    insert into r(t, v) values ('owner: upload .exe', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('owner: upload .exe (норма: отказ)', sqlerrm); end;
  select count(*) into n from storage.objects where bucket_id = 'office-files' and name = 'office/o_chat_stress_o1/1.jpg';
  insert into r(t, v) values ('owner: видит своё фото (норма: 1)', n::text);
  begin delete from storage.objects where bucket_id = 'office-files' and name = 'office/o_chat_stress_o1/1.jpg'; get diagnostics k = row_count;
    insert into r(t, v) values ('owner: storage delete', case when k > 0 then 'ПРОШЛО!' else 'строк 0 (норма)' end);
  exception when others then insert into r(t, v) values ('owner: storage delete (норма: отказ или строк 0)', sqlerrm); end;
end $$;

-- ===== 4. Админ не видит фото владельца =====
select set_config('request.jwt.claims', '{"email":"stress-office-admfin@example.invalid","sub":"00000000-0000-4000-8000-0000000000d2","role":"authenticated"}', true);
do $$
declare n bigint;
begin
  select count(*) into n from storage.objects where bucket_id = 'office-files';
  insert into r(t, v) values ('admfin: видит фото office-files (норма: 0)', n::text);
end $$;
reset role;

-- ===== 5. Чистка (как Fable: postgres) =====
do $$
declare p text[];
begin
  select coalesce(array_agg(path order by path), '{}') into p from public.office_prune(30, 90);
  insert into r(t, v) values ('prune: пути фото тестового чата (норма: 2)', (select count(*) from unnest(p) x where x like 'office/o_chat_stress_old/%')::text);
  insert into r(t, v) values ('prune: старое событие и шаг удалены (норма: 0)', (select count(*) from public.office where id in ('o_event_stress_old', 'o_step_stress_old'))::text);
  insert into r(t, v) values ('prune: чат 100 дней удалён, 60 дней остался (норма: 0 / 1)',
    (select count(*) from public.office where id = 'o_chat_stress_old')::text || ' / ' || (select count(*) from public.office where id = 'o_chat_stress_mid')::text);
  insert into r(t, v) values ('prune: свежие run/event/lesson/state на месте (норма: 4)',
    (select count(*) from public.office where id in ('o_run_stress_1', 'o_event_stress_1', 'o_lesson_stress_1', 'o_state_stress'))::text);
  begin perform * from public.office_prune(0, 90); insert into r(t, v) values ('prune(0) ', 'ПРОШЛО!');
  exception when others then insert into r(t, v) values ('prune(0) (норма: отказ «срок хранения»)', sqlerrm); end;
end $$;

select t, v from r order by at;
rollback;
