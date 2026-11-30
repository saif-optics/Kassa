-- 30.11.2026, решение владельца: сотрудники видят план своей точки (право plan_view), расход дня добавляют,
-- но удалять расходы могут только владелец и админ.

-- 1) Право plan_view: по умолчанию у кассира и продавца; у гостя нет.
create or replace function public.role_perms(p_role text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":true,"export":true,"tasks":true,"plan_view":true}'::jsonb
    when 'admin' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":true,"export":true,"tasks":true,"plan_view":true}'::jsonb
    when 'cashier' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":false,"export":false,"tasks":true,"plan_view":true}'::jsonb
    when 'seller' then '{"sales_view":true,"sales_write":false,"sales_edit":false,"exp_view":true,"exp_add":true,"exp_edit":false,"cash_view":false,"debts_view":false,"att_view":true,"analytics":false,"export":false,"tasks":true,"plan_view":true}'::jsonb
    when 'marketer' then '{"sales_view":true,"sales_write":false,"sales_edit":false,"exp_view":false,"exp_add":false,"exp_edit":false,"cash_view":false,"debts_view":false,"att_view":false,"analytics":true,"export":false,"tasks":false,"plan_view":false}'::jsonb
    else '{}'::jsonb end
$$;

-- 2) role_docs: план своей точки — settings/plan в прежней форме, но только своя точка (total = план точки, доля 100),
--    без продавцов и бонусов; только при plan_view и заданной точке.
create or replace function public.role_docs()
returns table(col text, id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  begin c := public.limited_ctx(); exception when insufficient_privilege then return; end;
  return query select d.col, d.id, d.data - 'plan' from public.docs d where d.col = 'settings' and d.id = 'sales';
  if public.perm_on(c.o_perms, 'sales_view') then
    return query select d.col, d.id, d.data - 'cost' - 'costEst' - 'costSrc' - 'photo'
      from public.docs d where d.col = 'sales' and (c.o_point is null or d.data->>'point' = c.o_point);
  end if;
  if public.perm_on(c.o_perms, 'exp_view') then
    return query select d.col, d.id, d.data from public.docs d
      where d.col = 'entries' and (c.o_point is null or d.data->>'branch' = c.o_point)
        and d.data->>'type' = 'exp' and d.data->>'source' = 'day';
  end if;
  if public.perm_on(c.o_perms, 'exp_add') then
    return query select d.col, d.id,
        case when c.o_point is null then d.data else jsonb_build_object(c.o_point, coalesce(d.data->c.o_point, '[]'::jsonb)) end
      from public.docs d where d.col = 'settings' and d.id = 'sellerTpl';
  end if;
  if public.perm_on(c.o_perms, 'plan_view') and c.o_point is not null then
    return query
      select d.col, d.id, jsonb_build_object(
        'off', coalesce(d.data->'off', '[]'::jsonb),
        'months', coalesce((
          select jsonb_object_agg(m.key, jsonb_build_object(
            'total', round(coalesce((m.value->>'total')::numeric, 0) * coalesce((m.value->'shares'->>c.o_point)::numeric, 0) / 100),
            'shares', jsonb_build_object(c.o_point, 100)))
          from jsonb_each(coalesce(d.data->'months', '{}'::jsonb)) m), '{}'::jsonb))
      from public.docs d where d.col = 'settings' and d.id = 'plan';
  end if;
end $$;

-- 3) Удалять расходы дня могут только владелец и админ (они идут напрямую по RLS); ограниченным ролям — отказ.
create or replace function public.cashier_del_entry(p_id text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.limited_ctx();
  raise exception 'Удалять расходы может только владелец' using errcode = '42501';
end $$;
