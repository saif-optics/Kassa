-- Стресс-тест подтверждений сверки «Склад → Касса» (settings/stockMatch), 30.11.2026.
-- Запуск: Supabase MCP execute_sql блоками, каждый блок — транзакция с rollback: ничего не остаётся.
-- Ожидание: у ограниченных ролей v — текст отказа или «строк: 0»; у владельца запись проходит (помечено «норма»).
-- Реальных данных нет: тестовые участники *.invalid.

-- ===== Блок 1. Продавец (seller, C1): запись и чтение подтверждений =====
begin;
insert into public.members(email, role, point) values ('stress-seller-sm@example.invalid','seller','C1');
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-seller-sm@example.invalid","role":"authenticated"}', true);
do $$
begin
  begin insert into public.docs(col,id,data) values ('settings','stockMatch','{"Яшнабад|оправа|200000":"y27-9"}'); insert into r values('seller_insert_stockMatch','ПРОШЛО!'); exception when others then insert into r values('seller_insert_stockMatch', sqlerrm); end;
  begin update public.docs set data = data || '{"x|y|1":null}'::jsonb where col='settings' and id='stockMatch'; insert into r values('seller_update_stockMatch (норма: строк 0)', 'строк: '||(select count(*) from public.docs where col='settings' and id='stockMatch' and data ? 'x|y|1')); exception when others then insert into r values('seller_update_stockMatch', sqlerrm); end;
  begin perform public.cashier_put_sale('stress-sm', '{"point":"C1","date":"2026-11-30","sum":1,"product":"x","sku":"OU-2238"}'); insert into r values('seller_put_sale_sku','ПРОШЛО!'); exception when others then insert into r values('seller_put_sale_sku', sqlerrm); end;
  insert into r values('seller_sees_stockMatch (норма: 0)', (select count(*)::text from public.role_docs() d where d.col='settings' and d.id='stockMatch'));
  insert into r values('seller_sees_stock_parts (норма: 0 или только свои)', (select count(*)::text from public.role_docs() d where d.col='stock'));
end $$;
select * from r;
rollback;

-- ===== Блок 2. Кассир (cashier, Яшнабад): то же =====
begin;
insert into public.members(email, role, point) values ('stress-cash-sm@example.invalid','cashier','Яшнабад');
create temp table r(t text, v text) on commit drop; grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-cash-sm@example.invalid","role":"authenticated"}', true);
do $$
begin
  begin insert into public.docs(col,id,data) values ('settings','stockMatch','{}'); insert into r values('cashier_insert_stockMatch','ПРОШЛО!'); exception when others then insert into r values('cashier_insert_stockMatch', sqlerrm); end;
  begin delete from public.docs where col='settings' and id='stockMatch'; insert into r values('cashier_delete_stockMatch (норма: строк не убавилось)', 'осталось: '||(select count(*) from public.docs where col='settings' and id='stockMatch')); exception when others then insert into r values('cashier_delete_stockMatch', sqlerrm); end;
  begin update public.docs set data = jsonb_set(data, '{soldFromPt,Яшнабад}', '"2020-01-01"') where col='stock' and id='p0'; insert into r values('cashier_update_soldFromPt (норма: строк 0)', 'строк: '||(select count(*) from public.docs where col='stock' and id='p0' and data->'soldFromPt'->>'Яшнабад'='2020-01-01')); exception when others then insert into r values('cashier_update_soldFromPt', sqlerrm); end;
  insert into r values('cashier_sees_stockMatch (норма: 0)', (select count(*)::text from public.role_docs() d where d.col='settings' and d.id='stockMatch'));
end $$;
select * from r;
rollback;

-- ===== Блок 3. Владелец: запись проходит, формат — объект; откат =====
begin;
create temp table r(t text, v text) on commit drop;
do $$
declare before jsonb; after jsonb;
begin
  select data into before from public.docs where col='settings' and id='stockMatch';
  insert into public.docs(col,id,data) values ('settings','stockMatch', coalesce(before,'{}'::jsonb) || '{"stress|тест|1":"y27-0","stress|тест|2":null}'::jsonb)
    on conflict (col,id) do update set data = excluded.data;
  select data into after from public.docs where col='settings' and id='stockMatch';
  insert into r values('owner_upsert (норма: 2 ключа добавлены)', (select count(*)::text from jsonb_object_keys(after) k where k like 'stress|%'));
  insert into r values('owner_null_value_kept (норма: true)', (after->'stress|тест|2' = 'null'::jsonb)::text);
  insert into r values('owner_object_not_array (норма: object)', jsonb_typeof(after));
  insert into r values('owner_existing_keys_kept (норма: true)', (coalesce(before,'{}'::jsonb) <@ after)::text);
end $$;
select * from r;
rollback;
