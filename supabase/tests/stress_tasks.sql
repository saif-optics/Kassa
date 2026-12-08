-- Стресс-тест вкладки «Задания» на стороне базы (23.11.2026). Запуск: Supabase MCP execute_sql одним блоком,
-- транзакция с rollback: тестовые участники, задания и комментарии не остаются. Норма: во всех строках v — текст
-- отказа или пометка «норма» с ожидаемым значением; любое «ПРОШЛО!» — дыра, закрывать до коммита.
-- Email участников вымышленные (*.invalid); проверка «почт нет» ищет «.invalid» (в тексте настоящих заданий бывает «@»). Прогон 23.11.2026: все 20 строк в норме; 08.12.2026 после 20261208_01 — в норме.
begin;
insert into public.members(email, role, point) values ('stress-seller@example.invalid','seller','C1'), ('stress-seller-b@example.invalid','seller','Яшнабад'), ('stress-mkt@example.invalid','marketer','C1');
update public.members set perms = '{"tasks":false}' where email = 'stress-mkt@example.invalid'; -- с 07.12 у маркетолога tasks по умолчанию; здесь проверяем выключенное право
-- с 08.12 (20261208_01) у новых заданий владельца обязательны срок и ответственный — здесь «старые» строки (created_at до границы)
insert into public.tasks(point,title,body,created_by,created_at) values ('C1','Задание C1','тело','owner@example.invalid','2026-12-01 10:00+05'),('Яшнабад','Задание Яшнабад','тело','owner@example.invalid','2026-12-01 10:00+05');
-- с 08.12 «сделано» = ждёт проверки (видно всегда), скрывается «принято» через 14 дней после приёмки
insert into public.tasks(point,title,status,verified_at,created_by,created_at) values ('C1','Старое сделанное','closed',now() - interval '20 days','owner@example.invalid','2026-12-01 10:00+05');
select set_config('st.c1', (select id::text from public.tasks where title='Задание C1'), true);
select set_config('st.y', (select id::text from public.tasks where title='Задание Яшнабад'), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated, anon;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-seller@example.invalid","role":"authenticated"}', true);
do $$
declare j json; e text; n int := 0; i int; nid uuid;
begin
  begin j := public.tasks_my_list(); insert into r values('seller_list (норма: 1 задание C1, без старого done)', (json_array_length(j->'tasks'))::text || ' заданий: ' || (select string_agg(x->>'title', ', ') from json_array_elements(j->'tasks') x)); exception when others then insert into r values('seller_list', sqlerrm); end;
  begin perform public.tasks_comment(current_setting('st.y')::uuid, 'чужая точка'); insert into r values('comment_other_point','ПРОШЛО!'); exception when others then insert into r values('comment_other_point', sqlerrm); end;
  begin perform public.tasks_comment(gen_random_uuid(), 'нет такого'); insert into r values('comment_missing','ПРОШЛО!'); exception when others then insert into r values('comment_missing', sqlerrm); end;
  begin perform public.tasks_comment(current_setting('st.c1')::uuid, '   '); insert into r values('comment_empty','ПРОШЛО!'); exception when others then insert into r values('comment_empty', sqlerrm); end;
  begin perform public.tasks_comment(current_setting('st.c1')::uuid, repeat('а',2001)); insert into r values('comment_2001','ПРОШЛО!'); exception when others then insert into r values('comment_2001', sqlerrm); end;
  begin perform public.tasks_problem(repeat('а',201), 'x'); insert into r values('problem_title_201','ПРОШЛО!'); exception when others then insert into r values('problem_title_201', sqlerrm); end;
  begin perform public.tasks_problem('x', repeat('а',4001)); insert into r values('problem_body_4001','ПРОШЛО!'); exception when others then insert into r values('problem_body_4001', sqlerrm); end;
  begin perform public.tasks_problem(null, null); insert into r values('problem_null','ПРОШЛО!'); exception when others then insert into r values('problem_null', sqlerrm); end;
  for i in 1..22 loop
    begin if i % 2 = 0 then perform public.tasks_comment(current_setting('st.c1')::uuid, 'к '||i); else nid := public.tasks_problem('проблема '||i, 'текст'); end if; n := n + 1;
    exception when others then e := sqlerrm; end;
  end loop;
  insert into r values('limit_20 (норма: 20 записей и отказ)', n::text || ' записей, последняя ошибка: ' || coalesce(e,'-'));
  begin j := public.tasks_my_list(); insert into r values('seller_list_after (норма: метки Вы/Владелец, email нет)', (json_array_length(j->'tasks'))::text || ' заданий; метки: ' || (select string_agg(distinct x->>'created_label', ',') from json_array_elements(j->'tasks') x) || '; почты в json: ' || (position('.invalid' in j::text) > 0)::text); exception when others then insert into r values('seller_list_after', sqlerrm); end;
  begin perform 1 from public.tasks; insert into r values('direct_select_tasks (норма: строк 0)', 'строк: '||(select count(*) from public.tasks)); exception when others then insert into r values('direct_select_tasks', sqlerrm); end;
  begin insert into public.tasks(point,title) values ('C1','взлом'); insert into r values('direct_insert_tasks','ПРОШЛО!'); exception when others then insert into r values('direct_insert_tasks', sqlerrm); end;
  begin update public.tasks set status='done' where point='C1'; insert into r values('direct_update_tasks (норма: не изменилось)', 'done у Задание C1: '||(select count(*) from public.tasks where status='done' and title='Задание C1')); exception when others then insert into r values('direct_update_tasks', sqlerrm); end;
  begin delete from public.task_comments; insert into r values('direct_delete_comments (норма: 0 видно)', 'видно строк: '||(select count(*) from public.task_comments)); exception when others then insert into r values('direct_delete_comments', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-mkt@example.invalid","role":"authenticated"}', true);
do $$ begin
  begin perform public.tasks_my_list(); insert into r values('marketer_list','ПРОШЛО!'); exception when others then insert into r values('marketer_list', sqlerrm); end;
  begin perform public.tasks_problem('x','y'); insert into r values('marketer_problem','ПРОШЛО!'); exception when others then insert into r values('marketer_problem', sqlerrm); end;
end $$;
-- владелец: RPC для ограниченных ролей отказывает, прямой доступ по RLS есть (подставьте email владельца из members)
-- select set_config('request.jwt.claims', '{"email":"<owner email>","role":"authenticated"}', true);
reset role; set local role anon;
do $$ begin
  begin perform public.tasks_my_list(); insert into r values('anon_rpc','ПРОШЛО!'); exception when others then insert into r values('anon_rpc', sqlerrm); end;
  begin perform 1 from public.tasks; insert into r values('anon_select','ПРОШЛО!'); exception when others then insert into r values('anon_select', sqlerrm); end;
end $$;
reset role;
select * from r;
rollback;

-- ===== Точки просмотра (07.12.2026, миграция 20261207_01): задания и события точек просмотра видны и комментируются =====
-- Маркетолог C1 с просмотром Премиума: видит задания C1 и Премиума, не видит Яшнабада; комментирует Премиум, Яшнабад — отказ.
begin;
insert into public.members(email, role, point, view_points) values ('stress-vp-mk@example.invalid','marketer','C1','{Премиум}');
insert into public.tasks(point,title,body,created_by,created_at) values ('C1','ВП C1','тело','owner@example.invalid','2026-12-01 10:00+05'),('Премиум','ВП Премиум','тело','owner@example.invalid','2026-12-01 10:00+05'),('Яшнабад','ВП Яшнабад','тело','owner@example.invalid','2026-12-01 10:00+05');
insert into public.cal_events(title, starts_on, scope, point) values ('ВП событие Премиум', current_date, 'point', 'Премиум'), ('ВП событие Яшнабад', current_date, 'point', 'Яшнабад');
select set_config('st.pr', (select id::text from public.tasks where title='ВП Премиум'), true);
select set_config('st.y', (select id::text from public.tasks where title='ВП Яшнабад'), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-vp-mk@example.invalid","role":"authenticated"}', true);
do $$
declare j json;
begin
  begin j := public.tasks_visible(null, null); insert into r values('vp_tasks (норма: ВП C1, ВП Премиум; без Яшнабада)', (select string_agg(x->>'title', ', ' order by x->>'title') from json_array_elements(j->'tasks') x where x->>'title' like 'ВП %')); exception when others then insert into r values('vp_tasks', sqlerrm); end;
  begin j := public.cal_events_visible(current_date - 1, current_date + 1); insert into r values('vp_events (норма: ВП событие Премиум)', coalesce((select string_agg(x->>'title', ', ') from json_array_elements(j) x where x->>'title' like 'ВП %'), '')); exception when others then insert into r values('vp_events', sqlerrm); end;
  begin perform public.tasks_comment(current_setting('st.pr')::uuid, 'комментарий точки просмотра'); insert into r values('vp_comment_view_point (норма: принято)', 'принято'); exception when others then insert into r values('vp_comment_view_point', sqlerrm); end;
  begin perform public.tasks_comment(current_setting('st.y')::uuid, 'чужая точка'); insert into r values('vp_comment_other_point','ПРОШЛО!'); exception when others then insert into r values('vp_comment_other_point', sqlerrm); end;
  begin perform public.tasks_problem('ВП проблема', 'текст'); exception when others then insert into r values('vp_problem', sqlerrm); end;
end $$;
reset role;
insert into r select 'vp_problem_point (норма: C1 — проблема только в основную точку)', coalesce((select point from public.tasks where title='ВП проблема' limit 1), 'нет');
select * from r;
rollback;

-- ===== Задания v2 (08.12.2026, миграция 20261208_01): срок и ответственный, сдача с доказательством, приёмка, очередь, хранилище =====
-- Нужен bucket task-files (создаётся миграцией). Пользователи вымышленные (*.invalid), sub — выдуманные uuid (для auth.uid()).
-- Прямой delete из storage.objects Supabase может запрещать своим триггером (protect_delete) — тогда в строке «del_evidence»
-- будет его текст: это тоже отказ; правило «доказательство не удалить» отдельно проверяет task_file_deletable.
-- Норма: «ПРОШЛО!» нет нигде; строки с «(норма: …)» сверить глазами.
begin;
insert into public.members(email, role, point) values
  ('stress-v2-adm@example.invalid','admin',null), ('stress-v2-s1@example.invalid','seller','C1'),
  ('stress-v2-s2@example.invalid','seller','C1'), ('stress-v2-y@example.invalid','seller','Яшнабад');
-- маркетолог Премиума с точкой просмотра C1 (право tasks у маркетолога по умолчанию)
insert into public.members(email, role, point, view_points) values ('stress-v2-mk@example.invalid','marketer','Премиум','{C1}');
insert into public.tasks(scope,point,title,due,assignee,assignee_email,created_by) values
  ('point','C1','V2 T1',(now() at time zone 'Asia/Tashkent')::date,'Продавец 1','stress-v2-s1@example.invalid','stress-v2-adm@example.invalid'),
  ('point','Яшнабад','V2 T2',(now() at time zone 'Asia/Tashkent')::date,'Продавец Я','stress-v2-y@example.invalid','stress-v2-adm@example.invalid'),
  ('point','C1','V2 T3',(now() at time zone 'Asia/Tashkent')::date + 1,'Продавец 1','stress-v2-s1@example.invalid','stress-v2-adm@example.invalid'),
  ('point','C1','V2 T4',(now() at time zone 'Asia/Tashkent')::date - 1,'Продавец 1','stress-v2-s1@example.invalid','stress-v2-adm@example.invalid'),
  ('point','C1','V2 T5',(now() at time zone 'Asia/Tashkent')::date + 3,'Продавец 1','stress-v2-s1@example.invalid','stress-v2-adm@example.invalid');
insert into public.tasks(point,title,created_by,created_at) values ('C1','V2 старое без срока','owner@example.invalid','2026-12-01 10:00+05');
select set_config('st.t1', (select id::text from public.tasks where title='V2 T1'), true);
select set_config('st.t2', (select id::text from public.tasks where title='V2 T2'), true);
select set_config('st.t3', (select id::text from public.tasks where title='V2 T3'), true);
select set_config('st.t5', (select id::text from public.tasks where title='V2 T5'), true);
select set_config('st.old', (select id::text from public.tasks where title='V2 старое без срока'), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated, anon;
insert into r select 'old_row_created_at_kept (норма: 01.12 — вставка без входа сохраняет дату)', to_char(created_at at time zone 'Asia/Tashkent', 'DD.MM') from public.tasks where id = current_setting('st.old')::uuid;
insert into r select 'assigned_on_insert (норма: 4 у s1, 1 у y)', (select count(*) from public.notify_queue where to_email='stress-v2-s1@example.invalid' and kind='assigned')::text || ' / ' || (select count(*) from public.notify_queue where to_email='stress-v2-y@example.invalid' and kind='assigned')::text;
set local role authenticated;

-- чужой сотрудник той же точки (не ответственный) и сотрудник другой точки
select set_config('request.jwt.claims', '{"email":"stress-v2-s2@example.invalid","sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
do $$ begin
  begin perform public.tasks_take(current_setting('st.t1')::uuid); insert into r values('s2_take_foreign','ПРОШЛО!'); exception when others then insert into r values('s2_take_foreign', sqlerrm); end;
  begin perform public.tasks_finish(current_setting('st.t1')::uuid, 'не моё', '["task/x"]'::jsonb); insert into r values('s2_finish_foreign','ПРОШЛО!'); exception when others then insert into r values('s2_finish_foreign', sqlerrm); end;
  -- та же точка, задание видно, но s2 не ответственный — загрузка запрещена
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t1') || '/s2.jpg', '00000000-0000-4000-8000-0000000000a2', '{"size":100,"mimetype":"image/jpeg"}');
    insert into r values('s2_upload_not_assignee','ПРОШЛО!'); exception when others then insert into r values('s2_upload_not_assignee (норма: отказ)', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-v2-y@example.invalid","sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}', true);
do $$ begin
  insert into r values('y_visible_t1 (норма: false)', public.task_visible_to_me(current_setting('st.t1')::uuid)::text);
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t1') || '/y.jpg', '00000000-0000-4000-8000-0000000000a3', '{"size":100,"mimetype":"image/jpeg"}');
    insert into r values('y_upload_foreign_task','ПРОШЛО!'); exception when others then insert into r values('y_upload_foreign_task', sqlerrm); end;
end $$;

-- ответственный
select set_config('request.jwt.claims', '{"email":"stress-v2-s1@example.invalid","sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$
declare j json; nid uuid; t1 text := current_setting('st.t1'); n int;
begin
  begin perform public.tasks_finish(t1::uuid, 'готово', '[]'::jsonb); insert into r values('finish_no_file','ПРОШЛО!'); exception when others then insert into r values('finish_no_file', sqlerrm); end;
  begin perform public.tasks_finish(t1::uuid, '  ', ('["task/' || t1 || '/a.jpg"]')::jsonb); insert into r values('finish_no_body','ПРОШЛО!'); exception when others then insert into r values('finish_no_body', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || t1 || '/a.jpg', '00000000-0000-4000-8000-0000000000a1', '{"size":1000,"mimetype":"image/jpeg"}');
    insert into r values('upload_ok (норма: загружено)', 'загружено'); exception when others then insert into r values('upload_ok', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || t1 || '/../b.jpg', '00000000-0000-4000-8000-0000000000a1', '{}');
    insert into r values('upload_bad_path_dots','ПРОШЛО!'); exception when others then insert into r values('upload_bad_path_dots', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/not-a-uuid/b.jpg', '00000000-0000-4000-8000-0000000000a1', '{}');
    insert into r values('upload_bad_path_uuid','ПРОШЛО!'); exception when others then insert into r values('upload_bad_path_uuid', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'TASK/' || upper(t1) || '/b.jpg', '00000000-0000-4000-8000-0000000000a1', '{}');
    insert into r values('upload_bad_path_case','ПРОШЛО!'); exception when others then insert into r values('upload_bad_path_case', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t2') || '/b.jpg', '00000000-0000-4000-8000-0000000000a1', '{}');
    insert into r values('upload_other_point_task','ПРОШЛО!'); exception when others then insert into r values('upload_other_point_task', sqlerrm); end;
  begin perform public.tasks_take(t1::uuid); insert into r values('take (норма: принято)', 'принято'); exception when others then insert into r values('take', sqlerrm); end;
  begin perform public.tasks_finish(current_setting('st.t3')::uuid, 'чужой файл', ('["task/' || t1 || '/a.jpg"]')::jsonb); insert into r values('finish_file_of_other_task','ПРОШЛО!'); exception when others then insert into r values('finish_file_of_other_task', sqlerrm); end;
  begin n := public.tasks_finish(t1::uuid, 'готово, фото приложено', ('[{"path":"task/' || t1 || '/a.jpg","name":"фото.jpg"}]')::jsonb); insert into r values('finish_ok (норма: 1 файл)', n::text || ' файл'); exception when others then insert into r values('finish_ok', sqlerrm); end;
  begin perform public.tasks_finish(t1::uuid, 'ещё раз', ('["task/' || t1 || '/a.jpg"]')::jsonb); insert into r values('finish_twice','ПРОШЛО!'); exception when others then insert into r values('finish_twice', sqlerrm); end;
  begin insert into r values('s1_direct_task_files (норма: 0 видно)', (select count(*) from public.task_files)::text); exception when others then insert into r values('s1_direct_task_files (норма: отказ)', sqlerrm); end;
  -- T5: первая сдача (потом возврат и повторная сдача в тот же день)
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t5') || '/a.jpg', '00000000-0000-4000-8000-0000000000a1', '{"size":1000,"mimetype":"image/jpeg"}');
    n := public.tasks_finish(current_setting('st.t5')::uuid, 'сдано первый раз', ('["task/' || current_setting('st.t5') || '/a.jpg"]')::jsonb);
    insert into r values('finish_t5_first (норма: 1 файл)', n::text || ' файл'); exception when others then insert into r values('finish_t5_first', sqlerrm); end;
  -- файл без mimetype в metadata (блок откатывается вместе с загрузкой — на лимит 10 файлов T3 не влияет)
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t3') || '/nomime.jpg', '00000000-0000-4000-8000-0000000000a1', '{"size":1000}');
    perform public.tasks_attach(current_setting('st.t3')::uuid, ('["task/' || current_setting('st.t3') || '/nomime.jpg"]')::jsonb);
    insert into r values('attach_no_mimetype','ПРОШЛО!'); exception when others then insert into r values('attach_no_mimetype (норма: отказ)', sqlerrm); end;
  begin update public.tasks set status = 'closed' where id = t1::uuid; get diagnostics n = row_count; insert into r values('direct_close_by_seller (норма: 0 строк)', n::text || ' строк'); exception when others then insert into r values('direct_close_by_seller', sqlerrm); end;
  begin perform public.tasks_verify(t1::uuid, true, null); insert into r values('seller_verify','ПРОШЛО!'); exception when others then insert into r values('seller_verify', sqlerrm); end;
  begin delete from storage.objects where bucket_id = 'task-files' and name = 'task/' || t1 || '/a.jpg'; get diagnostics n = row_count; insert into r values('del_evidence (норма: 0 строк или отказ)', n::text || ' строк'); exception when others then insert into r values('del_evidence (норма: отказ)', sqlerrm); end;
  insert into r values('evidence_deletable (норма: false)', public.task_file_deletable('task/' || t1 || '/a.jpg', '00000000-0000-4000-8000-0000000000a1', now())::text);
  begin j := public.tasks_visible(null, null);
    insert into r values('visible_t1 (норма: done, mine=true, 1 файл, почт нет)', (select e->>'status' || ', mine=' || (e->>'mine') from json_array_elements(j->'tasks') e where e->>'id' = t1) || ', файлов ' || (select count(*) from json_array_elements(j->'files') f where f->>'task_id' = t1) || ', почты в json: ' || (position('.invalid' in j::text) > 0)::text);
  exception when others then insert into r values('visible_t1', sqlerrm); end;
  -- проблема с типом и срочностью + фото
  begin nid := public.tasks_problem2('V2 терминал', 'не печатает', 'terminal', true); perform set_config('st.p', nid::text, true); insert into r values('problem2 (норма: создана)', 'создана'); exception when others then insert into r values('problem2', sqlerrm); end;
  begin perform public.tasks_problem2('V2 тип', 'x', 'nonsense', false); insert into r values('problem2_bad_type','ПРОШЛО!'); exception when others then insert into r values('problem2_bad_type', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.p') || '/p.jpg', '00000000-0000-4000-8000-0000000000a1', '{"size":500,"mimetype":"image/png"}');
    n := public.tasks_attach(current_setting('st.p')::uuid, ('["task/' || current_setting('st.p') || '/p.jpg"]')::jsonb); insert into r values('problem_attach (норма: 1)', n::text);
  exception when others then insert into r values('problem_attach', sqlerrm); end;
  begin perform public.tasks_problem('V2 старая подпись', 'текст'); insert into r values('old_tasks_problem (норма: работает)', 'работает'); exception when others then insert into r values('old_tasks_problem', sqlerrm); end;
  begin perform public.tasks_create_batch('[{"point":"C1","title":"x","due":"2026-12-31","assignee_email":"stress-v2-s1@example.invalid"}]'::jsonb); insert into r values('seller_create_batch','ПРОШЛО!'); exception when others then insert into r values('seller_create_batch', sqlerrm); end;
  begin perform public.notify_build(); insert into r values('seller_notify_build','ПРОШЛО!'); exception when others then insert into r values('seller_notify_build', sqlerrm); end;
  begin j := public.my_notifications(); insert into r values('s1_notifications (норма: assigned ×4)', (select string_agg(e->>'kind', ',' order by e->>'kind') from json_array_elements(j) e)); exception when others then insert into r values('s1_notifications', sqlerrm); end;
  begin perform 1 from public.notify_queue; insert into r values('s1_direct_queue (норма: 0 видно)', (select count(*) from public.notify_queue)::text); exception when others then insert into r values('s1_direct_queue', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-v2-s2@example.invalid","sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
insert into r select 's2_reads_file_same_point (норма: 1)', count(*)::text from storage.objects where bucket_id = 'task-files' and name = 'task/' || current_setting('st.t1') || '/a.jpg';
select set_config('request.jwt.claims', '{"email":"stress-v2-y@example.invalid","sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}', true);
insert into r select 'y_reads_file_other_point (норма: 0)', count(*)::text from storage.objects where bucket_id = 'task-files' and name = 'task/' || current_setting('st.t1') || '/a.jpg';
-- чужой (не автор, не ответственный, не админ) прикрепляет файл к проблеме s1 своей точки
select set_config('request.jwt.claims', '{"email":"stress-v2-s2@example.invalid","sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
do $$ begin
  begin perform public.tasks_attach(current_setting('st.p')::uuid, ('["task/' || current_setting('st.p') || '/s2.jpg"]')::jsonb); insert into r values('s2_attach_foreign_problem','ПРОШЛО!'); exception when others then insert into r values('s2_attach_foreign_problem (норма: отказ)', sqlerrm); end;
end $$;
-- маркетолог с точкой просмотра C1: файл задания C1 читает, загрузить в задание C1 не может
select set_config('request.jwt.claims', '{"email":"stress-v2-mk@example.invalid","sub":"00000000-0000-4000-8000-0000000000a5","role":"authenticated"}', true);
insert into r select 'mk_view_point_reads_file (норма: 1)', count(*)::text from storage.objects where bucket_id = 'task-files' and name = 'task/' || current_setting('st.t1') || '/a.jpg';
do $$ begin
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t3') || '/mk.jpg', '00000000-0000-4000-8000-0000000000a5', '{"size":100,"mimetype":"image/jpeg"}');
    insert into r values('mk_view_point_upload','ПРОШЛО!'); exception when others then insert into r values('mk_view_point_upload (норма: отказ)', sqlerrm); end;
end $$;

-- админ: прямой insert без срока, приёмка, возврат, лимит 10 файлов, пакет «каждой точке», правка старой строки
select set_config('request.jwt.claims', '{"email":"stress-v2-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000a4","role":"authenticated"}', true);
do $$
declare i int; ok int := 0; e text; ids uuid[]; n int;
begin
  begin insert into public.tasks(scope, point, title, assignee_email, created_by) values ('point', 'C1', 'без срока', 'stress-v2-s1@example.invalid', 'stress-v2-adm@example.invalid'); insert into r values('admin_insert_no_due','ПРОШЛО!'); exception when others then insert into r values('admin_insert_no_due', sqlerrm); end;
  begin insert into public.tasks(scope, point, title, due, created_by) values ('point', 'C1', 'без ответственного', current_date, 'stress-v2-adm@example.invalid'); insert into r values('admin_insert_no_assignee','ПРОШЛО!'); exception when others then insert into r values('admin_insert_no_assignee', sqlerrm); end;
  begin insert into public.tasks(scope, point, title, due, assignee_email, created_by) values ('all', null, 'всем', current_date, 'stress-v2-s1@example.invalid', 'stress-v2-adm@example.invalid'); insert into r values('admin_insert_scope_all','ПРОШЛО!'); exception when others then insert into r values('admin_insert_scope_all', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.t3')::uuid, true, null); insert into r values('verify_not_done_owner_task','ПРОШЛО!'); exception when others then insert into r values('verify_not_done_owner_task', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.t1')::uuid, false, ' '); insert into r values('return_without_comment','ПРОШЛО!'); exception when others then insert into r values('return_without_comment', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.t1')::uuid, true, null); insert into r values('verify_ok (норма: closed)', (select status from public.tasks where id = current_setting('st.t1')::uuid)); exception when others then insert into r values('verify_ok', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p')::uuid, true, 'починили'); insert into r values('verify_problem_from_new (норма: closed)', (select status from public.tasks where id = current_setting('st.p')::uuid)); exception when others then insert into r values('verify_problem_from_new', sqlerrm); end;
  -- метки ставит база: прямая правка created_at / verified_at / verified_by админом не меняет их
  begin update public.tasks set created_at = '2026-12-01 10:00+05', verified_by = 'someone@example.invalid', verified_at = now() - interval '30 days' where id = current_setting('st.t1')::uuid;
    insert into r select 'admin_edit_stamps (норма: создано сегодня=true, кем = adm, принято сегодня=true)',
      'создано сегодня=' || (created_at > now() - interval '1 hour')::text || ', кем ' || coalesce(verified_by, '—') || ', принято сегодня=' || (verified_at > now() - interval '1 hour')::text
      from public.tasks where id = current_setting('st.t1')::uuid;
  exception when others then insert into r values('admin_edit_stamps (норма: отказ)', sqlerrm); end;
  begin insert into public.tasks(scope, point, title, assignee_email, created_by, created_at) values ('point', 'C1', 'задним числом', 'stress-v2-s1@example.invalid', 'stress-v2-adm@example.invalid', '2026-12-01 10:00+05');
    insert into r values('admin_insert_backdated_no_due','ПРОШЛО!'); exception when others then insert into r values('admin_insert_backdated_no_due (норма: отказ)', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.t5')::uuid, false, 'доделать'); insert into r values('return_t5 (норма: work)', (select status from public.tasks where id = current_setting('st.t5')::uuid)); exception when others then insert into r values('return_t5', sqlerrm); end;
  -- задание «на человека» s1, затем переназначено на s2: у s1 строка «назначено» остаётся в очереди, но выдаваться не должна
  begin insert into public.tasks(scope, point, title, due, assignee, assignee_email, created_by) values ('person', null, 'V2 T6 личное', (now() at time zone 'Asia/Tashkent')::date + 5, 'Продавец 1', 'stress-v2-s1@example.invalid', 'stress-v2-adm@example.invalid');
    perform set_config('st.t6', (select id::text from public.tasks where title = 'V2 T6 личное'), true);
    update public.tasks set assignee_email = 'stress-v2-s2@example.invalid', assignee = 'Продавец 2' where id = current_setting('st.t6')::uuid;
    insert into r values('t6_reassigned (норма: переназначено)', 'переназначено'); exception when others then insert into r values('t6_reassigned', sqlerrm); end;
  for i in 1..11 loop
    begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || current_setting('st.t3') || '/f' || i || '.jpg', '00000000-0000-4000-8000-0000000000a4', '{"size":10,"mimetype":"image/jpeg"}'); ok := ok + 1;
    exception when others then e := sqlerrm; end;
  end loop;
  insert into r values('limit_10_files (норма: 10 и отказ)', ok::text || ' загружено, 11-й: ' || coalesce(e, 'ПРОШЛО!'));
  begin ids := public.tasks_create_batch(('[{"point":"C1","title":"V2 пакет","due":"2026-12-31","assignee_email":"stress-v2-s1@example.invalid","assignee":"Продавец 1"},'
      || '{"point":"Яшнабад","title":"V2 пакет","due":"2026-12-31","assignee_email":"stress-v2-y@example.invalid","assignee":"Продавец Я"}]')::jsonb);
    insert into r values('batch_ok (норма: 2)', cardinality(ids)::text); exception when others then insert into r values('batch_ok', sqlerrm); end;
  begin perform public.tasks_create_batch('[{"point":"C1","title":"V2 чужой","due":"2026-12-31","assignee_email":"stress-v2-y@example.invalid"}]'::jsonb); insert into r values('batch_wrong_point_person','ПРОШЛО!'); exception when others then insert into r values('batch_wrong_point_person', sqlerrm); end;
  begin update public.tasks set title = 'V2 старое без срока (правка)' where id = current_setting('st.old')::uuid; get diagnostics n = row_count; insert into r values('update_old_row_no_due (норма: 1 строка)', n::text || ' строка'); exception when others then insert into r values('update_old_row_no_due', sqlerrm); end;
end $$;
reset role;
-- без входа (как SQL Editor): проблема s1 «создана 31 минуту назад» (триггер меток на время выключен), сводка без задания продавцу
select set_config('request.jwt.claims', '', true);
alter table public.tasks disable trigger tasks_touch_trg;
update public.tasks set created_at = now() - interval '31 minutes' where id = current_setting('st.p')::uuid;
alter table public.tasks enable trigger tasks_touch_trg;
insert into public.notify_queue (to_email, kind, task_id, title, due_at) values ('stress-v2-s1@example.invalid', 'overdue', null, 'Сводка (не для продавца)', now() - interval '1 minute');
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-v2-s1@example.invalid","sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$
declare j json; n int; t5 text := current_setting('st.t5');
begin
  -- файл в T3 загружал админ (f1.jpg) — сдать им своё задание нельзя
  begin perform public.tasks_finish(current_setting('st.t3')::uuid, 'чужой файл', ('["task/' || current_setting('st.t3') || '/f1.jpg"]')::jsonb); insert into r values('finish_with_others_file','ПРОШЛО!'); exception when others then insert into r values('finish_with_others_file (норма: отказ)', sqlerrm); end;
  begin perform public.tasks_attach(current_setting('st.p')::uuid, ('["task/' || current_setting('st.p') || '/late.jpg"]')::jsonb); insert into r values('author_attach_after_31min','ПРОШЛО!'); exception when others then insert into r values('author_attach_after_31min (норма: отказ)', sqlerrm); end;
  -- повторная сдача T5 после возврата, тот же день
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || t5 || '/b.jpg', '00000000-0000-4000-8000-0000000000a1', '{"size":1000,"mimetype":"image/jpeg"}');
    n := public.tasks_finish(t5::uuid, 'доделано', ('["task/' || t5 || '/b.jpg"]')::jsonb);
    insert into r values('finish_t5_again (норма: 1 файл)', n::text || ' файл'); exception when others then insert into r values('finish_t5_again', sqlerrm); end;
  begin j := public.my_notifications();
    insert into r values('s1_notif_after_reassign (норма: по T6 0, без задания 0)',
      'по T6 ' || (select count(*) from json_array_elements(j) e where e->>'task_id' = current_setting('st.t6'))
      || ', без задания ' || (select count(*) from json_array_elements(j) e where e->>'task_id' is null));
  exception when others then insert into r values('s1_notif_after_reassign', sqlerrm); end;
end $$;
reset role;
insert into r select 'closed_fields (норма: closed, кем = adm, done_at есть)', status || ', кем ' || coalesce(verified_by, '—') || ', done_at ' || (done_at is not null)::text from public.tasks where id = current_setting('st.t1')::uuid;
insert into r select 'queue_admin (норма: awaiting_check, problem_new, problem_urgent)', string_agg(distinct kind, ',' order by kind) from public.notify_queue where to_email = 'stress-v2-adm@example.invalid' and task_id is not null;
insert into r select 'queue_s1_verified (норма: 2 — T1 ответственному и проблема автору)', count(*)::text from public.notify_queue where to_email = 'stress-v2-s1@example.invalid' and kind = 'verified';
insert into r select 'resubmit_same_day (норма: сдано 2, возвращено 1)', 'сдано ' || (select count(*) from public.notify_queue where to_email = 'stress-v2-adm@example.invalid' and kind = 'awaiting_check' and task_id = current_setting('st.t5')::uuid)
  || ', возвращено ' || (select count(*) from public.notify_queue where to_email = 'stress-v2-s1@example.invalid' and kind = 'returned' and task_id = current_setting('st.t5')::uuid);
insert into r select 'old_problem_type (норма: other, false)', ptype || ', ' || urgent::text from public.tasks where title = 'V2 старая подпись';
-- принятое скрыто через 14 дней (в окне со сроком — видно); правка без входа — метки триггер не перебивает
select set_config('request.jwt.claims', '', true);
update public.tasks set verified_at = now() - interval '15 days' where id = current_setting('st.t1')::uuid;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-v2-s1@example.invalid","sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$ declare j json; d date := (now() at time zone 'Asia/Tashkent')::date; begin
  j := public.tasks_visible(null, null); insert into r values('closed_hidden_14d (норма: 0)', (select count(*) from json_array_elements(j->'tasks') e where e->>'id' = current_setting('st.t1'))::text);
  j := public.tasks_visible(d - 1, d + 1); insert into r values('closed_in_window (норма: 1)', (select count(*) from json_array_elements(j->'tasks') e where e->>'id' = current_setting('st.t1'))::text);
end $$;
reset role;
-- notify_build: второй вызов ничего не добавляет (сводки владельцу/админам тоже без дублей)
do $$ declare a int; b int; c1 int; c2 int; begin
  a := public.notify_build(); c1 := (select count(*) from public.notify_queue);
  b := public.notify_build(); c2 := (select count(*) from public.notify_queue);
  insert into r values('notify_build_idempotent (норма: второй 0, строк поровну)', 'первый ' || a || ', второй ' || b || ', строк ' || c1 || ' → ' || c2);
  insert into r values('notify_summary_admin (норма: awaiting_check, overdue — T5 ждёт проверки)', coalesce((select string_agg(kind, ',' order by kind) from public.notify_queue where to_email = 'stress-v2-adm@example.invalid' and task_id is null), 'нет'));
  insert into r values('notify_s1_due (норма: due_tomorrow, overdue — T1 уже принято)', coalesce((select string_agg(kind, ',' order by kind) from public.notify_queue where to_email = 'stress-v2-s1@example.invalid' and task_id is not null and kind in ('due_tomorrow', 'due_today', 'overdue')), 'нет'));
end $$;
-- anon (без входа): новые RPC закрыты
select set_config('request.jwt.claims', '', true);
set local role anon;
do $$
declare u uuid := gen_random_uuid(); ok text := '';
begin
  begin perform public.tasks_take(u); ok := ok || 'take '; exception when others then null; end;
  begin perform public.tasks_finish(u, 'x', '["x"]'::jsonb); ok := ok || 'finish '; exception when others then null; end;
  begin perform public.tasks_verify(u, true, null); ok := ok || 'verify '; exception when others then null; end;
  begin perform public.tasks_attach(u, '["x"]'::jsonb); ok := ok || 'attach '; exception when others then null; end;
  begin perform public.tasks_problem2('x', 'y', 'other', false); ok := ok || 'problem2 '; exception when others then null; end;
  begin perform public.tasks_create_batch('[]'::jsonb); ok := ok || 'create_batch '; exception when others then null; end;
  begin perform public.tasks_visible(null, null); ok := ok || 'visible '; exception when others then null; end;
  begin perform public.my_notifications(); ok := ok || 'my_notifications '; exception when others then null; end;
  begin perform public.notify_read(null); ok := ok || 'notify_read '; exception when others then null; end;
  begin perform public.notify_build(); ok := ok || 'notify_build '; exception when others then null; end;
  begin perform 1 from public.task_files; ok := ok || 'select_task_files '; exception when others then null; end;
  insert into r values('anon_new_rpc (норма: все отказ)', case when ok = '' then 'все отказ' else 'ПРОШЛО! ' || ok end);
  begin perform public.my_notifications(); exception when others then insert into r values('anon_my_notifications (норма: нет прав)', sqlerrm); end;
end $$;
reset role;
select * from r;
rollback;

-- ===== Проблемы с точки (08.12.2026, миграция 20261208_02): срок и ответственный при взятии в работу, закрытие с причиной =====
-- Нужна применённая 20261208_02. Пользователи вымышленные (*.invalid), sub — выдуманные uuid (для auth.uid()).
-- Проблемы вставляются без входа (как старые строки), задание владельца — со сроком и ответственным.
-- Норма: «ПРОШЛО!» нет нигде; строки с «(норма: …)» сверить глазами. Прогон 08.12.2026 (миграция и блок в одной откатанной транзакции): все строки в норме.
begin;
insert into public.members(email, role, point) values
  ('stress-pr-adm@example.invalid','admin',null), ('stress-pr-s1@example.invalid','seller','C1'),
  ('stress-pr-s2@example.invalid','seller','C1'), ('stress-pr-y@example.invalid','seller','Яшнабад'),
  ('stress-pr-nt@example.invalid','seller','C1'), ('stress-pr-off@example.invalid','seller','C1');
update public.members set perms = '{"tasks":false}' where email = 'stress-pr-nt@example.invalid';  -- без права «Задания»
update public.members set active = false where email = 'stress-pr-off@example.invalid';           -- выключен
-- маркетолог Премиума, у которого C1 — только точка просмотра
insert into public.members(email, role, point, view_points) values ('stress-pr-mk@example.invalid','marketer','Премиум','{C1}');
insert into public.tasks(scope, point, title, body, priority, source, created_by, ptype, urgent) values
  ('point','C1','PR1 терминал','не печатает','high','seller','stress-pr-s1@example.invalid','terminal',true),
  ('point','C1','PR2 ключ','нет ключа','normal','seller','stress-pr-s2@example.invalid','place',false),
  ('point','C1','PR3 само прошло','','normal','seller','stress-pr-s1@example.invalid','other',false),
  ('point','C1','PR4 лампа','','normal','seller','stress-pr-s1@example.invalid','place',false),
  ('point','C1','PR5 без срока','','normal','seller','stress-pr-s1@example.invalid','other',false),
  ('point','C1','PR6 починили','','normal','seller','stress-pr-s1@example.invalid','other',false),
  ('point','C1','PR7 срок сегодня','','normal','seller','stress-pr-s1@example.invalid','goods',false);
insert into public.tasks(scope, point, title, source, created_by, ptype, status, verified_at) values
  ('point','C1','PR закрытая','seller','stress-pr-s1@example.invalid','other','closed', now());
insert into public.tasks(scope, point, title, source, created_by, ptype, status, due, assignee, assignee_email) values
  ('point','C1','PR сданная','seller','stress-pr-s1@example.invalid','other','done', (now() at time zone 'Asia/Tashkent')::date, 'Продавец 2', 'stress-pr-s2@example.invalid');
insert into public.tasks(scope, point, title, due, assignee, assignee_email, created_by) values
  ('point','C1','PR задание владельца',(now() at time zone 'Asia/Tashkent')::date + 2,'Продавец 2','stress-pr-s2@example.invalid','stress-pr-adm@example.invalid');
select set_config('st.p1', (select id::text from public.tasks where title='PR1 терминал'), true);
select set_config('st.p2', (select id::text from public.tasks where title='PR2 ключ'), true);
select set_config('st.p3', (select id::text from public.tasks where title='PR3 само прошло'), true);
select set_config('st.p4', (select id::text from public.tasks where title='PR4 лампа'), true);
select set_config('st.p5', (select id::text from public.tasks where title='PR5 без срока'), true);
select set_config('st.p6', (select id::text from public.tasks where title='PR6 починили'), true);
select set_config('st.p7', (select id::text from public.tasks where title='PR7 срок сегодня'), true);
select set_config('st.pc', (select id::text from public.tasks where title='PR закрытая'), true);
select set_config('st.pd', (select id::text from public.tasks where title='PR сданная'), true);
select set_config('st.po', (select id::text from public.tasks where title='PR задание владельца'), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated, anon;
set local role authenticated;

-- продавец (автор) и маркетолог: взять в работу не могут
select set_config('request.jwt.claims', '{"email":"stress-pr-s1@example.invalid","sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ declare j json; begin
  begin perform public.tasks_problem_take(current_setting('st.p1')::uuid, (now() at time zone 'Asia/Tashkent')::date, null, 'stress-pr-s1@example.invalid', null); insert into r values('seller_take','ПРОШЛО!'); exception when others then insert into r values('seller_take', sqlerrm); end;
  -- автор видит свою проблему как «Вы», чужую — «Сотрудник точки»; почт и created_by нет
  begin j := public.tasks_visible(null, null);
    insert into r values('seller_labels (норма: PR1 — Вы, PR2 — Сотрудник точки, created_by нет, почт нет)',
      'PR1 — ' || (select e->>'created_label' from json_array_elements(j->'tasks') e where e->>'id' = current_setting('st.p1'))
      || ', PR2 — ' || (select e->>'created_label' from json_array_elements(j->'tasks') e where e->>'id' = current_setting('st.p2'))
      || ', created_by ' || coalesce((select e->>'created_by' from json_array_elements(j->'tasks') e where e->>'id' = current_setting('st.p1')), 'нет')
      || ', почты в json: ' || (position('.invalid' in j::text) > 0)::text);
  exception when others then insert into r values('seller_labels', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-pr-mk@example.invalid","sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}', true);
do $$ begin
  begin perform public.tasks_problem_take(current_setting('st.p1')::uuid, (now() at time zone 'Asia/Tashkent')::date, null, 'stress-pr-mk@example.invalid', null); insert into r values('marketer_take','ПРОШЛО!'); exception when others then insert into r values('marketer_take', sqlerrm); end;
end $$;

-- админ: отказы take
select set_config('request.jwt.claims', '{"email":"stress-pr-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000b4","role":"authenticated"}', true);
do $$ declare d date := (now() at time zone 'Asia/Tashkent')::date; p1 uuid := current_setting('st.p1')::uuid; s2 text := 'stress-pr-s2@example.invalid'; begin
  begin perform public.tasks_problem_take(p1, null, null, s2, null); insert into r values('take_no_due','ПРОШЛО!'); exception when others then insert into r values('take_no_due', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d - 1, null, s2, null); insert into r values('take_due_yesterday','ПРОШЛО!'); exception when others then insert into r values('take_due_yesterday', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d + 401, null, s2, null); insert into r values('take_due_401','ПРОШЛО!'); exception when others then insert into r values('take_due_401', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, '  ', null); insert into r values('take_no_assignee','ПРОШЛО!'); exception when others then insert into r values('take_no_assignee', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, 'stress-pr-y@example.invalid', null); insert into r values('take_other_point','ПРОШЛО!'); exception when others then insert into r values('take_other_point', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, 'stress-pr-nt@example.invalid', null); insert into r values('take_no_tasks_perm','ПРОШЛО!'); exception when others then insert into r values('take_no_tasks_perm', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, 'stress-pr-off@example.invalid', null); insert into r values('take_inactive','ПРОШЛО!'); exception when others then insert into r values('take_inactive', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, 'stress-pr-mk@example.invalid', null); insert into r values('take_view_point_only','ПРОШЛО!'); exception when others then insert into r values('take_view_point_only', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, 'nobody@example.invalid', null); insert into r values('take_unknown_person','ПРОШЛО!'); exception when others then insert into r values('take_unknown_person', sqlerrm); end;
  begin perform public.tasks_problem_take(current_setting('st.po')::uuid, d, null, s2, null); insert into r values('take_owner_task','ПРОШЛО!'); exception when others then insert into r values('take_owner_task', sqlerrm); end;
  begin perform public.tasks_problem_take(current_setting('st.pd')::uuid, d, null, s2, null); insert into r values('take_done','ПРОШЛО!'); exception when others then insert into r values('take_done', sqlerrm); end;
  begin perform public.tasks_problem_take(current_setting('st.pc')::uuid, d, null, s2, null); insert into r values('take_closed','ПРОШЛО!'); exception when others then insert into r values('take_closed', sqlerrm); end;
  begin perform public.tasks_problem_take(gen_random_uuid(), d, null, s2, null); insert into r values('take_missing','ПРОШЛО!'); exception when others then insert into r values('take_missing', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, null, s2, repeat('а', 2001)); insert into r values('take_body_2001','ПРОШЛО!'); exception when others then insert into r values('take_body_2001', sqlerrm); end;
end $$;

-- админ: норма take, повтор, перенос срока, смена ответственного, себе
do $$ declare d date := (now() at time zone 'Asia/Tashkent')::date; p1 uuid := current_setting('st.p1')::uuid; s2 text := 'stress-pr-s2@example.invalid'; st text; begin
  begin st := public.tasks_problem_take(p1, d, time '18:00', s2, 'Поменяйте рулон');
    insert into r select 'take_ok (норма: work, срок сегодня 18:00, подпись «Сотрудник точки», 1 комментарий, assigned у s2 = 1)',
      st || ', ' || x.status || ', срок ' || to_char(x.due, 'DD.MM') || ' ' || coalesce(to_char(x.due_time, 'HH24:MI'), '—') || ', подпись ' || coalesce(x.assignee, '—')
      || ', комментариев ' || (select count(*) from public.task_comments k where k.task_id = p1 and k.kind = 'comment')
      || ', assigned у s2 = ' || (select count(*) from public.notify_queue q where q.to_email = s2 and q.kind = 'assigned' and q.task_id = p1)
      from public.tasks x where x.id = p1;
  exception when others then insert into r values('take_ok', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d, time '18:00', s2, null);
    insert into r select 'take_same_again (норма: assigned у s2 всё ещё 1)', 'assigned у s2 = ' || count(*) from public.notify_queue q where q.to_email = s2 and q.kind = 'assigned' and q.task_id = p1;
  exception when others then insert into r values('take_same_again', sqlerrm); end;
  begin perform public.tasks_problem_take(p1, d + 1, null, s2, null);
    -- в одной транзакции created_at у строк одинаковый — ищем строку переноса по тексту
    insert into r select 'take_move_due (норма: assigned у s2 = 2, из них «срок перенесён на …» — 1)', 'assigned у s2 = ' || count(*) || ', перенос: '
      || count(*) filter (where q.body like 'срок перенесён на %') || ' — ' || coalesce(max(q.body) filter (where q.body like 'срок перенесён на %'), 'нет')
      from public.notify_queue q where q.to_email = s2 and q.kind = 'assigned' and q.task_id = p1;
  exception when others then insert into r values('take_move_due', sqlerrm); end;
  -- смена ответственного на автора проблемы s1: «назначено» ему, s2 — ничего нового
  begin perform public.tasks_problem_take(p1, d + 1, null, 'stress-pr-s1@example.invalid', null);
    insert into r values('take_change_person (норма: s1 = 1, s2 = 2)',
      's1 = ' || (select count(*) from public.notify_queue q where q.to_email = 'stress-pr-s1@example.invalid' and q.kind = 'assigned' and q.task_id = p1)
      || ', s2 = ' || (select count(*) from public.notify_queue q where q.to_email = s2 and q.kind = 'assigned' and q.task_id = p1));
  exception when others then insert into r values('take_change_person', sqlerrm); end;
  -- админ назначил себя: строки «назначено» нет (норма — себе не пишем), в том числе при переносе срока
  begin perform public.tasks_problem_take(current_setting('st.p2')::uuid, d, null, 'stress-pr-adm@example.invalid', null);
    perform public.tasks_problem_take(current_setting('st.p2')::uuid, d + 3, null, 'stress-pr-adm@example.invalid', null);
    insert into r select 'take_self (норма: work, очередь админа по PR2 пустая)', x.status || ', строк ' || (select count(*) from public.notify_queue q where q.task_id = x.id and q.kind = 'assigned')
      from public.tasks x where x.id = current_setting('st.p2')::uuid;
  exception when others then insert into r values('take_self', sqlerrm); end;
  -- PR4 и PR7 — в работу s2 (PR7 со сроком сегодня — для notify_build)
  begin perform public.tasks_problem_take(current_setting('st.p4')::uuid, d + 2, null, s2, null); perform public.tasks_problem_take(current_setting('st.p7')::uuid, d, null, s2, null);
    insert into r values('take_p4_p7 (норма: в работе)', 'в работе'); exception when others then insert into r values('take_p4_p7', sqlerrm); end;
  -- тот же ответственный и тот же день, но другое время: строка «срок перенесён» в очереди
  begin perform public.tasks_problem_take(current_setting('st.p7')::uuid, d, time '19:00', s2, null);
    insert into r select 'take_move_time (норма: «срок перенесён на …» — 1)', 'перенос: ' || count(*) filter (where q.body like 'срок перенесён на %') || ' — ' || coalesce(max(q.body) filter (where q.body like 'срок перенесён на %'), 'нет')
      from public.notify_queue q where q.to_email = s2 and q.kind = 'assigned' and q.task_id = current_setting('st.p7')::uuid;
  exception when others then insert into r values('take_move_time', sqlerrm); end;
end $$;

-- админ: приёмка и возврат по правилам проблем, ограничение от прямой правки
do $$ declare n int; begin
  begin perform public.tasks_verify(current_setting('st.p3')::uuid, true, null); insert into r values('verify_no_due_no_comment','ПРОШЛО!'); exception when others then insert into r values('verify_no_due_no_comment', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p3')::uuid, true, 'ок'); insert into r values('verify_no_due_2_chars','ПРОШЛО!'); exception when others then insert into r values('verify_no_due_2_chars', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p3')::uuid, true, 'не проблема, само прошло');
    insert into r select 'verify_no_due_reason (норма: closed)', status from public.tasks where id = current_setting('st.p3')::uuid;
  exception when others then insert into r values('verify_no_due_reason', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p3')::uuid, false, 'снова повторилось');
    insert into r select 'return_closed_no_due (норма: new)', status from public.tasks where id = current_setting('st.p3')::uuid;
  exception when others then insert into r values('return_closed_no_due', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p6')::uuid, true, 'починили');
    insert into r select 'old_style_close_pochinili (норма: closed)', status from public.tasks where id = current_setting('st.p6')::uuid;
  exception when others then insert into r values('old_style_close_pochinili', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p4')::uuid, true, null); insert into r values('verify_work_no_comment','ПРОШЛО!'); exception when others then insert into r values('verify_work_no_comment', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p4')::uuid, true, 'да'); insert into r values('verify_work_2_chars','ПРОШЛО!'); exception when others then insert into r values('verify_work_2_chars', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p4')::uuid, true, 'заменил лампу сам');
    insert into r select 'verify_work_comment (норма: closed)', status from public.tasks where id = current_setting('st.p4')::uuid;
  exception when others then insert into r values('verify_work_comment', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p1')::uuid, true, null); insert into r values('verify_p1_work_no_comment','ПРОШЛО!'); exception when others then insert into r values('verify_p1_work_no_comment', sqlerrm); end;
  -- прямая правка админом (RLS разрешает): «В работе» без срока и ответственный без срока — отказ по ограничению
  begin update public.tasks set status = 'work' where id = current_setting('st.p5')::uuid; get diagnostics n = row_count; insert into r values('direct_work_no_due', 'ПРОШЛО! ' || n); exception when others then insert into r values('direct_work_no_due (норма: tasks_problem_work_chk)', sqlerrm); end;
  begin update public.tasks set assignee_email = 'stress-pr-s2@example.invalid', assignee = 'Продавец 2' where id = current_setting('st.p5')::uuid; get diagnostics n = row_count; insert into r values('direct_assignee_no_due', 'ПРОШЛО! ' || n); exception when others then insert into r values('direct_assignee_no_due (норма: tasks_problem_work_chk)', sqlerrm); end;
  begin update public.tasks set due = null where id = current_setting('st.p7')::uuid; get diagnostics n = row_count; insert into r values('direct_drop_due_in_work', 'ПРОШЛО! ' || n); exception when others then insert into r values('direct_drop_due_in_work (норма: tasks_problem_work_chk)', sqlerrm); end;
  begin update public.tasks set title = 'PR5 без срока (правка)' where id = current_setting('st.p5')::uuid; get diagnostics n = row_count; insert into r values('direct_edit_new_problem (норма: 1 строка)', n || ' строка'); exception when others then insert into r values('direct_edit_new_problem', sqlerrm); end;
  -- админ видит почту автора (created_by)
  begin insert into r select 'admin_created_by (норма: stress-pr-s2@…)', coalesce((select e->>'created_by' from json_array_elements(public.tasks_visible(null, null)->'tasks') e where e->>'id' = current_setting('st.p2')), 'нет');
  exception when others then insert into r values('admin_created_by', sqlerrm); end;
end $$;

-- автор проблемы, назначенный ответственным (s1): видит «моё», загружает фото и сдаёт
select set_config('request.jwt.claims', '{"email":"stress-pr-s1@example.invalid","sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ declare p1 text := current_setting('st.p1'); n int; j json; begin
  begin j := public.tasks_visible(null, null);
    insert into r values('author_assignee_visible (норма: work, mine=true, срок есть)', (select e->>'status' || ', mine=' || (e->>'mine') || ', срок ' || coalesce(e->>'due', 'нет') from json_array_elements(j->'tasks') e where e->>'id' = p1));
  exception when others then insert into r values('author_assignee_visible', sqlerrm); end;
  -- продавец-ответственный не видит почт: ни assignee_email, ни created_by, ни «.invalid» в карточке
  begin j := public.tasks_visible(null, null);
    insert into r select 'seller_no_emails (норма: assignee_email нет, created_by нет, .invalid нет)',
      'assignee_email ' || coalesce(e->>'assignee_email', 'нет') || ', created_by ' || coalesce(e->>'created_by', 'нет') || ', .invalid ' || case when e::text like '%.invalid%' then 'ЕСТЬ!' else 'нет' end
      from json_array_elements(j->'tasks') e where e->>'id' = p1;
  exception when others then insert into r values('seller_no_emails', sqlerrm); end;
  begin insert into storage.objects(bucket_id, name, owner_id, metadata) values ('task-files', 'task/' || p1 || '/fix.jpg', '00000000-0000-4000-8000-0000000000b1', '{"size":1000,"mimetype":"image/jpeg"}');
    insert into r values('author_assignee_upload (норма: загружено)', 'загружено'); exception when others then insert into r values('author_assignee_upload', sqlerrm); end;
  begin n := public.tasks_finish(p1::uuid, 'заменили рулон', ('["task/' || p1 || '/fix.jpg"]')::jsonb);
    insert into r values('author_assignee_finish (норма: 1 файл, done)', n || ' файл, ' || coalesce((select e->>'status' from json_array_elements(public.tasks_visible(null, null)->'tasks') e where e->>'id' = p1), '—'));
  exception when others then insert into r values('author_assignee_finish', sqlerrm); end;
end $$;
select set_config('request.jwt.claims', '{"email":"stress-pr-adm@example.invalid","sub":"00000000-0000-4000-8000-0000000000b4","role":"authenticated"}', true);
do $$ begin
  begin perform public.tasks_verify(current_setting('st.p1')::uuid, true, null);
    insert into r select 'verify_done_problem_no_comment (норма: closed)', status from public.tasks where id = current_setting('st.p1')::uuid;
  exception when others then insert into r values('verify_done_problem_no_comment', sqlerrm); end;
  begin perform public.tasks_verify(current_setting('st.p1')::uuid, false, 'не держится, переделать');
    insert into r select 'return_closed_with_due (норма: work)', status from public.tasks where id = current_setting('st.p1')::uuid;
  exception when others then insert into r values('return_closed_with_due', sqlerrm); end;
end $$;
reset role;

-- notify_build: ответственному проблемы со сроком сегодня — due_today
select set_config('request.jwt.claims', '', true);
do $$ begin
  perform public.notify_build();
  insert into r values('notify_build_problem (норма: due_today)', coalesce((select string_agg(kind, ',') from public.notify_queue
    where to_email = 'stress-pr-s2@example.invalid' and task_id = current_setting('st.p7')::uuid and kind in ('due_tomorrow', 'due_today', 'overdue')), 'нет'));
end $$;

-- anon: новая функция закрыта
set local role anon;
do $$ begin
  begin perform public.tasks_problem_take(gen_random_uuid(), current_date, null, 'x@example.invalid', null); insert into r values('anon_problem_take','ПРОШЛО!'); exception when others then insert into r values('anon_problem_take (норма: нет прав)', sqlerrm); end;
end $$;
reset role;
select * from r;
rollback;
