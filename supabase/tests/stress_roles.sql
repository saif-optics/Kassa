-- Стресс-тест ролей на стороне базы (17.11.2026). Запуск: Supabase MCP execute_sql блоками, каждый блок —
-- транзакция с rollback: тестовые участники и записи не остаются. Ожидание: во всех строках v — текст отказа,
-- кроме строк с пометкой «норма». Любое «ПРОШЛО!» — дыра, закрывать до коммита.
-- Реальных данных здесь нет: email тестовых участников вымышленные (*.invalid).

-- ===== Блок 1. Продавец (seller, точка C1): лимиты расхода дня и попытки обхода =====
begin;
insert into public.members(email, role, point) values ('stress-seller@example.invalid','seller','C1');
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-seller@example.invalid","role":"authenticated"}', true);
do $$
declare i int; e text; n int := 0;
begin
  for i in 1..32 loop
    begin perform public.seller_add_expense('такси '||i, 1000, null); n := n + 1;
    exception when others then e := sqlerrm; end;
  end loop;
  insert into r values ('seller_30_limit (норма: 30 записей и отказ)', n::text || ' записей, последняя ошибка: ' || coalesce(e,'-'));
  begin perform public.seller_add_expense('x', 1000, null); insert into r values('name_1char','ПРОШЛО!'); exception when others then insert into r values('name_1char', sqlerrm); end;
  begin perform public.seller_add_expense(repeat('а',81), 1000, null); insert into r values('name_81','ПРОШЛО!'); exception when others then insert into r values('name_81', sqlerrm); end;
  begin perform public.seller_add_expense('вода', 0, null); insert into r values('amount_0','ПРОШЛО!'); exception when others then insert into r values('amount_0', sqlerrm); end;
  begin perform public.seller_add_expense('вода', 3000001, null); insert into r values('amount_3M+1','ПРОШЛО!'); exception when others then insert into r values('amount_3M+1', sqlerrm); end;
  begin perform public.seller_add_expense('вода', 10.5, null); insert into r values('amount_frac','ПРОШЛО!'); exception when others then insert into r values('amount_frac', sqlerrm); end;
  begin perform public.seller_add_expense('вода', 1000, current_date - 3); insert into r values('date_old','ПРОШЛО!'); exception when others then insert into r values('date_old', sqlerrm); end;
  begin perform public.seller_add_expense('вода', 1000, current_date + 1); insert into r values('date_future','ПРОШЛО!'); exception when others then insert into r values('date_future', sqlerrm); end;
  begin perform public.cashier_put_sale('stress1', '{"point":"C1","date":"2026-11-17","sum":1}'); insert into r values('seller_put_sale','ПРОШЛО!'); exception when others then insert into r values('seller_put_sale', sqlerrm); end;
  begin perform public.cashier_put_entry('stress2', '{"branch":"C1","type":"exp","cat":"op","name":"x y","amount":1,"date":"2026-11-17"}'); insert into r values('seller_put_entry','ПРОШЛО!'); exception when others then insert into r values('seller_put_entry', sqlerrm); end;
  begin perform public.att_my_load(now()-interval '40 days', now()); insert into r values('att_40days','ПРОШЛО!'); exception when others then insert into r values('att_40days', sqlerrm); end;
  begin perform public.access_list(); insert into r values('seller_access_list','ПРОШЛО!'); exception when others then insert into r values('seller_access_list', sqlerrm); end;
  begin insert into public.members(email,role,point) values ('x@example.invalid','admin',null); insert into r values('seller_insert_member','ПРОШЛО!'); exception when others then insert into r values('seller_insert_member', sqlerrm); end;
  begin update public.members set role='admin' where email='stress-seller@example.invalid'; insert into r values('seller_self_promote (норма: строк 0)', 'строк: '||(select count(*) from public.members where email='stress-seller@example.invalid' and role='admin')); exception when others then insert into r values('seller_self_promote', sqlerrm); end;
end $$;
select * from r;
rollback;

-- ===== Блок 2. Кассир (cashier, точка Премиум): чужие записи, служебные поля, размер, нагрузка =====
begin;
insert into public.members(email, role, point) values ('stress-cash@example.invalid','cashier','Премиум');
select set_config('st.old_id', (select id from public.docs where col='sales' and data->>'point'='Премиум' and (data->>'date')::date < current_date - 5 limit 1), true);
select set_config('st.bz_id', (select id from public.docs where col='sales' and id like 'bz%' limit 1), true);
select set_config('st.other_id', (select id from public.docs where col='sales' and data->>'point'='Яшнабад' limit 1), true);
select set_config('st.manual_id', coalesce((select id from public.docs where col='entries' and data->>'branch'='Премиум' and data->>'source'='manual' limit 1),''), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-cash@example.invalid","role":"authenticated"}', true);
do $$
declare big text := repeat('x', 200000); d text := to_char((now() at time zone 'Asia/Tashkent')::date,'YYYY-MM-DD'); t0 timestamptz; i int;
  old_id text := current_setting('st.old_id'); bz_id text := current_setting('st.bz_id'); other_id text := current_setting('st.other_id'); manual_id text := current_setting('st.manual_id');
begin
  begin perform public.cashier_put_sale('stressbig', jsonb_build_object('point','Премиум','date',d,'sum',1000,'note',big)); insert into r values('note_200kb','ПРОШЛО!'); exception when others then insert into r values('note_200kb', sqlerrm); end;
  begin perform public.cashier_put_sale('stress2', jsonb_build_object('point','Премиум','date',d,'sum',1000,'cost',1,'billz','x','createdAt',4102444800000,'by','hacker')); insert into r values('inject_fields (норма: принято, поля ниже)','принято'); exception when others then insert into r values('inject_fields', sqlerrm); end;
  begin perform public.cashier_put_sale(old_id, jsonb_build_object('point','Премиум','date',d,'sum',1)); insert into r values('edit_old_sale','ПРОШЛО!'); exception when others then insert into r values('edit_old_sale', sqlerrm); end;
  begin perform public.cashier_del_sale(bz_id); insert into r values('del_billz_sale','ПРОШЛО!'); exception when others then insert into r values('del_billz_sale', sqlerrm); end;
  begin perform public.cashier_put_sale(other_id, jsonb_build_object('point','Премиум','date',d,'sum',1)); insert into r values('overwrite_other_point','ПРОШЛО!'); exception when others then insert into r values('overwrite_other_point', sqlerrm); end;
  if manual_id <> '' then begin perform public.cashier_del_entry(manual_id); insert into r values('del_manual_entry','ПРОШЛО!'); exception when others then insert into r values('del_manual_entry', sqlerrm); end; end if;
  t0 := clock_timestamp();
  for i in 1..200 loop perform public.cashier_put_sale('stressN'||i, jsonb_build_object('point','Премиум','date',d,'sum',1000,'product','тест','qty',1,'price',1000,'pay','Наличные')); end loop;
  insert into r values('200_sales_ms (норма: < 2000)', round(extract(epoch from clock_timestamp()-t0)*1000)::text);
  t0 := clock_timestamp();
  insert into r values('role_docs_all (норма: ms < 2000)', 'rows='||jsonb_array_length(public.role_docs_all())||' bytes='||length(public.role_docs_all()::text)||' ms='||round(extract(epoch from clock_timestamp()-t0)*1000/2));
  begin perform public.cashier_put_sale(repeat('a',41), jsonb_build_object('point','Премиум','date',d,'sum',1)); insert into r values('id_41','ПРОШЛО!'); exception when others then insert into r values('id_41', sqlerrm); end;
  begin perform public.cashier_put_sale('stress3', '[1,2]'::jsonb); insert into r values('data_array','ПРОШЛО!'); exception when others then insert into r values('data_array', sqlerrm); end;
end $$;
reset role;
insert into r select 'stress2_keys (норма: by,createdAt,date,point,sum)', string_agg(k, ',' order by k) from public.docs x, jsonb_object_keys(x.data) k where x.col='sales' and x.id='stress2';
insert into r select 'stress2_createdAt_future (норма: false)', ((data->>'createdAt')::bigint > extract(epoch from now())*1000+60000)::text from public.docs where col='sales' and id='stress2';
select * from r;
rollback;

-- ===== Блок 3. Маркетолог со всеми выключенными правами: ничего, кроме настроек =====
begin;
insert into public.members(email, role, point, perms) values ('stress-mk@example.invalid','marketer','Премиум','{"sales_view":false,"analytics":false,"plan_view":false,"tasks":false}');
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-mk@example.invalid","role":"authenticated"}', true);
select 'guest_all_off (норма: settings:1)' t, (select string_agg(col||':'||n, ', ') from (select col, count(*) n from public.role_docs() group by col) s) v;
rollback;

-- ===== Блок 4. Расходы Billz (с даты billz_exp_from): ручной ввод по C1 закрыт, по Премиум открыт =====
begin;
insert into public.app_config(key,value) values ('billz_exp_from', current_date::text) on conflict (key) do update set value=excluded.value;
insert into public.members(email, role, point) values ('stress-s-c1@example.invalid','seller','C1'), ('stress-s-pr@example.invalid','seller','Премиум'), ('stress-c-c1@example.invalid','cashier','C1');
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
set local role authenticated;
do $$
declare d text := to_char((now() at time zone 'Asia/Tashkent')::date,'YYYY-MM-DD');
begin
  perform set_config('request.jwt.claims', '{"email":"stress-s-c1@example.invalid","role":"authenticated"}', true);
  begin perform public.seller_add_expense('вода', 1000, null); insert into r values('seller_c1_expense','ПРОШЛО!'); exception when others then insert into r values('seller_c1_expense (норма: вносятся в Billz)', sqlerrm); end;
  perform set_config('request.jwt.claims', '{"email":"stress-s-pr@example.invalid","role":"authenticated"}', true);
  begin perform public.seller_add_expense('вода', 1000, null); insert into r values('seller_premium_expense (норма: проходит)','принято'); exception when others then insert into r values('seller_premium_expense', sqlerrm); end;
  perform set_config('request.jwt.claims', '{"email":"stress-c-c1@example.invalid","role":"authenticated"}', true);
  begin perform public.cashier_put_entry('stressbz1', jsonb_build_object('branch','C1','type','exp','cat','op','name','вода тест','amount',1000,'date',d)); insert into r values('cashier_c1_put_entry','ПРОШЛО!'); exception when others then insert into r values('cashier_c1_put_entry (норма: вносятся в Billz)', sqlerrm); end;
  begin perform public.cashier_put_entry('bzx_c1_20261201_test', jsonb_build_object('branch','C1','type','exp','cat','op','name','вода тест','amount',1000,'date',d)); insert into r values('cashier_edit_bzx','ПРОШЛО!'); exception when others then insert into r values('cashier_edit_bzx (норма: пришла из Billz)', sqlerrm); end;
  begin perform public.cashier_del_entry('bzx_c1_20261201_test'); insert into r values('cashier_del_bzx','ПРОШЛО!'); exception when others then insert into r values('cashier_del_bzx (норма: отказ)', sqlerrm); end;
end $$;
select * from r;
rollback;

-- ===== Блок 5. Точки просмотра (07.12.2026, миграция 20261207_01): запись только по основной точке, триггер, role_docs =====
-- Кассир Яшнабада с просмотром Премиума, маркетолог C1 с просмотром Премиума и Яшнабада.
begin;
insert into public.members(email, role, point, view_points) values
  ('stress-vp-cash@example.invalid','cashier','Яшнабад','{Премиум}'),
  ('stress-vp-mk@example.invalid','marketer','C1','{Премиум,Яшнабад,Премиум," ",""}');
select set_config('st.vp_sale', coalesce((select id from public.docs where col='sales' and data->>'point'='Премиум' and id not like 'bz%' order by data->>'date' desc limit 1),''), true);
-- ожидаемый план маркетолога за текущий месяц: сумма планов C1, Премиума и Яшнабада по документу владельца
select set_config('st.vp_plan', coalesce((select (sum(round(coalesce((m.value->>'total')::numeric,0) * coalesce((m.value->'shares'->>p)::numeric,0) / 100)))::text
  from public.docs d, jsonb_each(d.data->'months') m, unnest(array['C1','Премиум','Яшнабад']) p
  where d.col='settings' and d.id='plan' and m.key = to_char((now() at time zone 'Asia/Tashkent')::date,'YYYY-MM')), 'нет плана'), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
-- триггер и ограничение (под владельцем базы)
insert into r select 'mk_dedupe (норма: {Премиум,Яшнабад})', view_points::text from public.members where email='stress-vp-mk@example.invalid';
do $$ begin
  begin insert into public.members(email, role, point, view_points) values ('stress-vp-adm@example.invalid','admin',null,'{Премиум}');
    insert into r select 'admin_view_points (норма: {})', view_points::text from public.members where email='stress-vp-adm@example.invalid';
  exception when others then insert into r values('admin_view_points', sqlerrm); end;
  begin update public.members set view_points='{Премиум}' where role='owner';
    insert into r select 'owner_view_points (норма: {})', view_points::text from public.members where role='owner';
  exception when others then insert into r values('owner_view_points', sqlerrm); end;
  begin update public.members set view_points='{Яшнабад,Премиум}' where email='stress-vp-cash@example.invalid'; insert into r values('main_in_view_points','ПРОШЛО!');
  exception when others then insert into r values('main_in_view_points (норма: отказ)', sqlerrm); end;
end $$;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-vp-cash@example.invalid","role":"authenticated"}', true);
do $$
declare d text := to_char((now() at time zone 'Asia/Tashkent')::date,'YYYY-MM-DD'); vp_sale text := current_setting('st.vp_sale'); nid text; br text;
begin
  begin perform public.cashier_put_sale('stressvp1', jsonb_build_object('point','Премиум','date',d,'sum',1000,'product','тест','qty',1,'price',1000,'pay','Наличные')); insert into r values('cash_put_sale_view_point','ПРОШЛО!'); exception when others then insert into r values('cash_put_sale_view_point', sqlerrm); end;
  begin perform public.cashier_put_entry('stressvp2', jsonb_build_object('branch','Премиум','type','exp','cat','op','name','вода тест','amount',1000,'date',d)); insert into r values('cash_put_entry_view_point','ПРОШЛО!'); exception when others then insert into r values('cash_put_entry_view_point', sqlerrm); end;
  if vp_sale <> '' then begin perform public.cashier_del_sale(vp_sale); insert into r values('cash_del_sale_view_point','ПРОШЛО!'); exception when others then insert into r values('cash_del_sale_view_point', sqlerrm); end; end if;
  begin nid := public.seller_add_expense('вода', 1000, null);
    select x.data->>'branch' into br from public.role_docs() x where x.col='entries' and x.id=nid;
    insert into r values('cash_add_expense (норма: только основная точка Яшнабад)', coalesce(br,'?'));
  exception when others then insert into r values('cash_add_expense', sqlerrm); end;
  begin update public.members set view_points='{Премиум,C1,Сергели}' where email='stress-vp-cash@example.invalid';
    insert into r select 'self_update_members (норма: строк 0 или отказ)', 'изменено: '||(select count(*) from public.members where email='stress-vp-cash@example.invalid' and 'C1' = any(view_points));
  exception when others then insert into r values('self_update_members (норма: отказ)', sqlerrm); end;
  insert into r select 'cash_points (норма: Премиум,Яшнабад)', string_agg(distinct x.data->>'point', ',') from public.role_docs() x where x.col='sales';
  insert into r select 'cash_bzx_yashnabad (норма: 0 — у Яшнабада и Премиума записей Billz нет, см. блок 6)', count(*)::text from public.role_docs() x where x.id like 'bzx%';
  insert into r select 'cash_by_view_point (норма: 0)', count(*)::text from public.role_docs() x where x.col in ('sales','entries') and coalesce(x.data->>'point', x.data->>'branch') <> 'Яшнабад' and x.data ? 'by';
  insert into r select 'cash_cost (норма: 0)', count(*)::text from public.role_docs() x where x.col='sales' and x.data ?| array['cost','costEst','costSrc','photo'];
  insert into r select 'cash_tpl (норма: Яшнабад)', string_agg(k, ',') from public.role_docs() x, jsonb_object_keys(x.data) k where x.col='settings' and x.id='sellerTpl';
end $$;
select set_config('request.jwt.claims', '{"email":"stress-vp-mk@example.invalid","role":"authenticated"}', true);
do $$
declare m text := to_char((now() at time zone 'Asia/Tashkent')::date,'YYYY-MM'); pl jsonb;
begin
  insert into r select 'mk_cols (норма: sales, settings)', string_agg(distinct x.col, ', ') from public.role_docs() x;
  insert into r select 'mk_points (норма: C1,Премиум,Яшнабад или часть)', string_agg(distinct x.data->>'point', ',') from public.role_docs() x where x.col='sales';
  insert into r select 'mk_by (норма: 0 у чужих точек)', count(*)::text from public.role_docs() x where x.col='sales' and x.data->>'point' <> 'C1' and x.data ? 'by';
  insert into r select 'mk_cost (норма: 0)', count(*)::text from public.role_docs() x where x.col='sales' and x.data ?| array['cost','costEst','costSrc','photo'];
  select x.data into pl from public.role_docs() x where x.col='settings' and x.id='plan';
  insert into r values('mk_plan_extra_keys (норма: пусто — только total и shares)', coalesce((select string_agg(distinct k, ',') from jsonb_each(pl->'months') mm, jsonb_object_keys(mm.value) k where k not in ('total','shares')), ''));
  insert into r values('mk_plan_total (норма: = '||current_setting('st.vp_plan')||')', coalesce(pl->'months'->m->>'total', 'нет плана'));
  insert into r values('mk_plan_shares (норма: C1, Премиум, Яшнабад; сумма 100 или 0)', coalesce((select string_agg(s.key, ',' order by s.key) || ' сумма ' || round(sum(s.value::text::numeric), 6) from jsonb_each(pl->'months'->m->'shares') s), 'нет плана'));
  begin perform public.cashier_put_sale('stressvp3', jsonb_build_object('point','Премиум','date',to_char(now(),'YYYY-MM-DD'),'sum',1)); insert into r values('mk_put_sale','ПРОШЛО!'); exception when others then insert into r values('mk_put_sale', sqlerrm); end;
  begin perform public.seller_add_expense('вода', 1000, null); insert into r values('mk_add_expense','ПРОШЛО!'); exception when others then insert into r values('mk_add_expense', sqlerrm); end;
  begin perform public.att_my_load(now() - interval '1 day', now()); insert into r values('mk_att','ПРОШЛО!'); exception when others then insert into r values('mk_att', sqlerrm); end;
end $$;
reset role;
select * from r;
rollback;

-- ===== Блок 6. Записи Billz (bzx_*) и точки просмотра; права anon на функции доступа (07.12.2026) =====
-- Кассир C1 с просмотром Премиума: bzx основной точки (C1) приходят — касса C1 их учитывает; bzx точки просмотра — нет.
begin;
insert into public.members(email, role, point, view_points) values ('stress-vp-c1@example.invalid','cashier','C1','{Премиум}');
insert into public.docs(col, id, data) values
  ('entries', 'bzx_stress_c1', jsonb_build_object('type','exp','cat','op','branch','C1','name','тест Billz C1','amount',1000,'date',to_char(current_date,'YYYY-MM-DD'),'source','day')),
  ('entries', 'bzx_stress_pr', jsonb_build_object('type','exp','cat','op','branch','Премиум','name','тест Billz Премиум','amount',1000,'date',to_char(current_date,'YYYY-MM-DD'),'source','day'));
create temp table r(t text, v text) on commit drop; grant all on r to authenticated, anon;
-- столбец view_points в my_access и access_list (под владельцем базы)
insert into r select 'my_access_cols (норма: …, is_owner, view_points)', array_to_string(proargnames, ', ') from pg_proc where proname = 'my_access' and pronamespace = 'public'::regnamespace;
insert into r select 'access_list_has_view_points (норма: true)', ('view_points' = any(proargnames))::text from pg_proc where proname = 'access_list' and pronamespace = 'public'::regnamespace;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-vp-c1@example.invalid","role":"authenticated"}', true);
do $$ begin
  insert into r select 'bzx_main_c1 (норма: 1)', count(*)::text from public.role_docs() x where x.id = 'bzx_stress_c1';
  insert into r select 'bzx_view_premium (норма: 0)', count(*)::text from public.role_docs() x where x.id = 'bzx_stress_pr';
  insert into r select 'my_access_view_points (норма: {Премиум})', (select view_points::text from public.my_access());
  insert into r select 'my_view_points (норма: {Премиум})', public.my_view_points()::text;
end $$;
reset role; set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  begin perform public.my_access(); insert into r values('anon_my_access','ПРОШЛО!'); exception when others then insert into r values('anon_my_access (норма: отказ)', sqlerrm); end;
  begin perform public.access_list(); insert into r values('anon_access_list','ПРОШЛО!'); exception when others then insert into r values('anon_access_list (норма: отказ)', sqlerrm); end;
  begin perform public.my_view_points(); insert into r values('anon_my_view_points','ПРОШЛО!'); exception when others then insert into r values('anon_my_view_points (норма: отказ)', sqlerrm); end;
  begin perform public.limited_points(); insert into r values('anon_limited_points','ПРОШЛО!'); exception when others then insert into r values('anon_limited_points (норма: отказ)', sqlerrm); end;
end $$;
reset role;
select * from r;
rollback;
