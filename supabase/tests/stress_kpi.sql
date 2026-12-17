-- Стресс-тест KPI продавцов на стороне базы (18.12.2026, миграция 20261218_01_kpi.sql): урезанный settings/kpi в role_docs().
-- Запуск: Supabase MCP execute_sql блоками, каждый блок — транзакция с rollback: тестовые участники и документ не остаются
-- (настоящий settings/kpi, если есть, после rollback прежний). Ожидание — значение из «норма: …» в названии строки.
-- Реальных данных здесь нет: почты (*.invalid) и продавцы выдуманные.

-- ===== Блок 1. Обычный документ: своя связка, чужие точки, лишние поля, роли без права, выключенный, админ =====
begin;
insert into public.docs(col, id, data) values ('settings', 'kpi', jsonb_build_object(
  'scale', '[{"to":100000,"a":5000},{"to":null,"a":150000}]'::jsonb, 'planBonus', 1000000,
  'points', '{"C1":"shift","Премиум":"shared","Яшнабад":"shared","Сергели":"off"}'::jsonb,
  'shifts', '{"C1":{"anchor":"2026-12-08","order":["s1","s2"],"days":2,"override":{"2026-12-20":"s2"}}}'::jsonb,
  'sellers', '[
    {"sid":"s1","email":"  KPI-Test-C1@example.invalid ","pay":"pay_x1","emp":"00000000-0000-0000-0000-000000000001","salary":5000000,"point":"C1","from":"2026-12-08","to":null,
     "extra":[{"point":"Яшнабад","from":"2026-12-01","to":"2026-12-07","note":"лишнее"}]},
    {"sid":"s2","email":"kpi-test-c1b@example.invalid","pay":"pay_x2","point":"C1","from":"2026-12-08","to":null,"extra":[]},
    {"sid":"s3","email":"kpi-test-prem@example.invalid","pay":"pay_x3","point":"Премиум","from":"2026-12-01","to":null,"extra":[]},
    {"sid":"s4","email":"kpi-test-prem2@example.invalid","pay":"pay_x4","point":"Премиум","from":"2026-12-10","to":null,"extra":[{"point":"C1","from":"2026-12-01","to":"2026-12-07"}]},
    {"sid":"s5","email":"kpi-test-yash@example.invalid","pay":"pay_x5","point":"Яшнабад","from":"2026-12-01","to":"2026-12-07","extra":[]}]'::jsonb,
  'updatedAt', 1797000000000))
  on conflict (col, id) do update set data = excluded.data;
insert into public.members(email, role, point, perms, view_points) values
  ('kpi-test-c1@example.invalid', 'seller', 'C1', '{}', '{}'),
  ('kpi-test-prem@example.invalid', 'seller', 'Премиум', '{}', '{}'),
  ('kpi-test-vp@example.invalid', 'cashier', 'Премиум', '{}', '{Яшнабад}'),
  ('kpi-test-nosv@example.invalid', 'cashier', 'C1', '{"sales_view":false}', '{}'),
  ('kpi-test-off@example.invalid', 'seller', 'C1', '{}', '{}'),
  ('kpi-test-stranger@example.invalid', 'seller', 'C1', '{}', '{}'),
  ('kpi-test-adm@example.invalid', 'admin', null, '{}', '{}');
update public.members set active = false where email = 'kpi-test-off@example.invalid';
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
create temp view k as select x.data from public.role_docs() x where x.col = 'settings' and x.id = 'kpi';
grant select on k to authenticated;
set local role authenticated;
-- продавец C1 (почта в документе — с другим регистром и пробелами)
select set_config('request.jwt.claims', '{"email":"kpi-test-c1@example.invalid","role":"authenticated"}', true);
insert into r select 'c1_rows (норма: 1)', count(*)::text from k;
insert into r select 'c1_me_sid (норма: s1)', data->'me'->>'sid' from k;
insert into r select 'c1_me_keys (норма: extra,from,point,sid,to)', (select string_agg(x, ',' order by x) from jsonb_object_keys(data->'me') x) from k;
insert into r select 'c1_me_extra_keys (норма: from,point,to)', (select string_agg(x, ',' order by x) from jsonb_object_keys(data->'me'->'extra'->0) x) from k;
insert into r select 'c1_secrets (норма: false)', (data::text ~* '"(email|pay|emp|salary|note)"|example\.invalid|pay_x|00000000-')::text from k;
insert into r select 'c1_points (норма: C1)', (select string_agg(x, ',' order by x) from jsonb_object_keys(data->'points') x) from k;
insert into r select 'c1_shifts (норма: C1, order s1,s2)', (select string_agg(x, ',') from jsonb_object_keys(data->'shifts') x) || ', order ' || (select string_agg(o, ',') from jsonb_array_elements_text(data->'shifts'->'C1'->'order') o) from k;
insert into r select 'c1_peers (норма: s2,s4)', (select string_agg(p->>'sid', ',' order by p->>'sid') from jsonb_array_elements(data->'peers') p) from k;
insert into r select 'c1_peer_s4 (норма: point null, extra C1)', 'point ' || coalesce(p->>'point', 'null') || ', extra ' || coalesce((select string_agg(e->>'point', ',') from jsonb_array_elements(p->'extra') e), '-')
  from k, jsonb_array_elements(data->'peers') p where p->>'sid' = 's4';
insert into r select 'c1_peer_keys (норма: extra,from,point,sid,to)', (select string_agg(distinct x, ',' order by x) from jsonb_array_elements(data->'peers') p, jsonb_object_keys(p) x) from k;
insert into r select 'c1_scale_bonus (норма: 2, 1000000)', jsonb_array_length(data->'scale') || ', ' || (data->>'planBonus') from k;
insert into r select 'c1_settings_ids (норма: kpi + прежние: plan,problem_types,sales,sellerTpl — как есть в базе)', string_agg(x.id, ',' order by x.id) from public.role_docs() x where x.col = 'settings';
-- продавец Премиума: графика C1 не видит, коллег C1 нет
select set_config('request.jwt.claims', '{"email":"kpi-test-prem@example.invalid","role":"authenticated"}', true);
insert into r select 'prem_me (норма: s3)', data->'me'->>'sid' from k;
insert into r select 'prem_shifts (норма: пусто)', coalesce((select string_agg(x, ',') from jsonb_object_keys(data->'shifts') x), 'пусто') from k;
insert into r select 'prem_points (норма: Премиум)', (select string_agg(x, ',' order by x) from jsonb_object_keys(data->'points') x) from k;
insert into r select 'prem_peers (норма: s4)', (select string_agg(p->>'sid', ',' order by p->>'sid') from jsonb_array_elements(data->'peers') p) from k;
-- кассир Премиума с точкой просмотра Яшнабад: связки нет, коллеги обеих точек, extra чужой точки не отдаётся
select set_config('request.jwt.claims', '{"email":"kpi-test-vp@example.invalid","role":"authenticated"}', true);
insert into r select 'vp_me (норма: null)', coalesce(data->>'me', 'null') from k;
insert into r select 'vp_points (норма: Премиум,Яшнабад)', (select string_agg(x, ',' order by x) from jsonb_object_keys(data->'points') x) from k;
insert into r select 'vp_peers (норма: s1,s3,s4,s5)', (select string_agg(p->>'sid', ',' order by p->>'sid') from jsonb_array_elements(data->'peers') p) from k;
insert into r select 'vp_peer_s4_extra (норма: 0)', jsonb_array_length(p->'extra')::text from k, jsonb_array_elements(data->'peers') p where p->>'sid' = 's4';
insert into r select 'vp_peer_s1 (норма: point null, extra Яшнабад)', 'point ' || coalesce(p->>'point', 'null') || ', extra ' || coalesce((select string_agg(e->>'point', ',') from jsonb_array_elements(p->'extra') e), '-')
  from k, jsonb_array_elements(data->'peers') p where p->>'sid' = 's1';
-- продавец без связки
select set_config('request.jwt.claims', '{"email":"kpi-test-stranger@example.invalid","role":"authenticated"}', true);
insert into r select 'stranger_me (норма: null)', coalesce(data->>'me', 'null') from k;
-- без права sales_view, выключенный, админ (у админа role_docs пуст — документ он читает напрямую по RLS)
select set_config('request.jwt.claims', '{"email":"kpi-test-nosv@example.invalid","role":"authenticated"}', true);
insert into r select 'nosv_kpi (норма: 0)', count(*)::text from k;
select set_config('request.jwt.claims', '{"email":"kpi-test-off@example.invalid","role":"authenticated"}', true);
insert into r select 'inactive_rows (норма: 0)', count(*)::text from public.role_docs();
select set_config('request.jwt.claims', '{"email":"kpi-test-adm@example.invalid","role":"authenticated"}', true);
insert into r select 'admin_role_docs (норма: 0)', count(*)::text from public.role_docs();
-- прямое чтение документа ролью запрещено RLS
select set_config('request.jwt.claims', '{"email":"kpi-test-c1@example.invalid","role":"authenticated"}', true);
do $$ begin
  begin insert into r select 'c1_direct_docs (норма: 0 или отказ)', count(*)::text from public.docs where col = 'settings' and id = 'kpi';
  exception when others then insert into r values ('c1_direct_docs (норма: 0 или отказ)', sqlerrm); end;
  begin perform public.role_docs_all(); insert into r values ('c1_role_docs_all (норма: ok)', 'ok');
  exception when others then insert into r values ('c1_role_docs_all (норма: ok)', sqlerrm); end;
end $$;
reset role;
select * from r;
rollback;

-- ===== Блок 2. Битый документ: не объект, поля не того типа, дубль почты, огромный список — без ошибок =====
begin;
insert into public.members(email, role, point) values ('kpi-test-c1@example.invalid', 'seller', 'C1');
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
create temp table bad(n int, j jsonb) on commit drop;
insert into bad values
  (1, '"строка вместо объекта"'), (2, '[1,2,3]'), (3, 'null'), (4, '{}'),
  (5, '{"scale":{"a":1},"points":5,"shifts":[1],"sellers":"x","planBonus":"много"}'),
  (6, '{"points":{"C1":"shared"},"sellers":[1,"a",null,{"sid":"z","email":"kpi-test-c1@example.invalid","extra":"bad"},{"email":"kpi-test-c1@example.invalid","sid":"z2"}]}'),
  (7, '{"points":{"C1":"shared"},"sellers":[{"sid":"y","email":null,"point":"C1","extra":[null,1,{"point":"C1"}]}]}');
do $$
declare b record; v text;
begin
  for b in select * from bad order by n loop
    insert into public.docs(col, id, data) values ('settings', 'kpi', b.j) on conflict (col, id) do update set data = excluded.data;
    perform set_config('request.jwt.claims', '{"email":"kpi-test-c1@example.invalid","role":"authenticated"}', true);
    set local role authenticated;
    begin
      select coalesce(x.data::text, 'нет строки') into v from public.role_docs() x where x.col = 'settings' and x.id = 'kpi';
      insert into r values ('bad_' || b.n || ' (норма: без ошибки)', coalesce(v, 'нет строки'));
    exception when others then insert into r values ('bad_' || b.n || ' (норма: без ошибки)', 'ОШИБКА: ' || sqlerrm); end;
    reset role;
  end loop;
end $$;
-- ожидается: bad_1…bad_5 — me null, пустые поля; bad_6 — me.sid = z (первая связка по почте), extra [], peers без строк-мусора;
-- bad_7 — me null, peers: y с extra [{point C1}]
-- огромный документ: 20 000 продавцов на C1 (~3 МБ) — функция отвечает
insert into public.docs(col, id, data)
  select 'settings', 'kpi', jsonb_build_object('points', '{"C1":"shared"}'::jsonb, 'sellers',
    jsonb_agg(jsonb_build_object('sid', 's' || g, 'email', 'kpi-test-' || g || '@example.invalid', 'pay', 'pay_' || g, 'point', 'C1', 'from', '2026-12-01', 'note', repeat('x', 100))))
  from generate_series(1, 20000) g
  on conflict (col, id) do update set data = excluded.data;
set local role authenticated;
do $$ declare t0 timestamptz := clock_timestamp(); n int; b int;
begin
  select jsonb_array_length(x.data->'peers'), length(x.data::text) into n, b from public.role_docs() x where x.col = 'settings' and x.id = 'kpi';
  insert into r values ('huge (норма: peers 20000, ms < 2000)', 'peers ' || n || ', bytes ' || b || ', ms ' || round(extract(epoch from clock_timestamp() - t0) * 1000));
end $$;
reset role;
select * from r;
rollback;
