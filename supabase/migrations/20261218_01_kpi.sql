-- KPI продавцов (18.12.2026): ограниченная роль с правом sales_view получает урезанный docs settings/kpi через role_docs().
-- Документ settings/kpi пишет и целиком читает только owner/admin (RLS docs, как остальные настройки) — новых RPC нет.
-- Связка продавца со входом: settings/kpi.sellers[].email (lower) сравнивается на сервере с почтой входа (limited_ctx().o_email);
-- почта, строка зарплаты (pay) и сотрудник Face ID (emp) роли не отдаются. Расчёт — на сайте (web/src/features/pay/kpiLogic.ts),
-- демо-версия той же урезки — web/src/lib/source.ts kpiForPoints. Стресс-тест — supabase/tests/stress_kpi.sql.
-- Порядок выкладки: эта миграция → сайт. Сайт раньше базы: продавец не видит плитку KPI (документа нет — «KPI не настроен»).

-- role_docs: версия 20261208_01_tasks_v2 (без изменений в прежних ветках) + settings/kpi для роли с правом sales_view
create or replace function public.role_docs()
returns table(col text, id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare c record; pts text[];
begin
  begin c := public.limited_ctx(); exception when insufficient_privilege then return; end;
  pts := coalesce(public.limited_points(), '{}'::text[]);
  return query select d.col, d.id, d.data - 'plan' from public.docs d where d.col = 'settings' and d.id = 'sales';
  -- продажи всех точек роли без себестоимости и фото; у точек просмотра ещё без автора (by — почта)
  if public.perm_on(c.o_perms, 'sales_view') then
    return query select d.col, d.id,
        case when d.data->>'point' = c.o_point then d.data - 'cost' - 'costEst' - 'costSrc' - 'photo'
             else d.data - 'cost' - 'costEst' - 'costSrc' - 'photo' - 'by' end
      from public.docs d where d.col = 'sales' and d.data->>'point' = any(pts);
  end if;
  -- расходы дня точек роли; записи Billz (bzx_*) — только основной точки (касса её учитывает), по точкам просмотра — нет
  if public.perm_on(c.o_perms, 'exp_view') then
    return query select d.col, d.id, case when d.data->>'branch' = c.o_point then d.data else d.data - 'by' end
      from public.docs d
      where d.col = 'entries' and d.data->>'branch' = any(pts)
        and d.data->>'type' = 'exp' and d.data->>'source' = 'day'
        and not (d.id like 'bzx%' and d.data->>'branch' is distinct from c.o_point);
  end if;
  -- шаблоны расхода — только основная точка (вносить можно только туда)
  if public.perm_on(c.o_perms, 'exp_add') and c.o_point is not null then
    return query select d.col, d.id, jsonb_build_object(c.o_point, coalesce(d.data->c.o_point, '[]'::jsonb))
      from public.docs d where d.col = 'settings' and d.id = 'sellerTpl';
  end if;
  -- план: по точкам роли; план точки = total × доля / 100, округлён до сума (как в lib/source.ts planForPoints);
  -- total = сумма планов точек, доли = план точки / сумма × 100 (numeric, без округления),
  -- каждая точка роли в shares (и с нулём); сумма 0 — все доли 0. Безубыточность, продавцы и бонусы не отдаются.
  if public.perm_on(c.o_perms, 'plan_view') and cardinality(pts) > 0 then
    return query
      -- выходные дни недели (off) — как в документе; нет поля — не отдаём, сайт берёт своё «по умолчанию», как у владельца
      select d.col, d.id, case when d.data ? 'off' then jsonb_build_object('off', d.data->'off') else '{}'::jsonb end || jsonb_build_object(
        'months', coalesce((
          select jsonb_object_agg(m.key, (
            select jsonb_build_object(
              'total', s.t,
              'shares', (select jsonb_object_agg(q.p, case when s.t = 0 then 0 else q.v / s.t * 100 end) from (
                  select p, round(coalesce((m.value->>'total')::numeric, 0) * coalesce((m.value->'shares'->>p)::numeric, 0) / 100) v
                  from unnest(pts) p) q))
            from (select coalesce(sum(round(coalesce((m.value->>'total')::numeric, 0) * coalesce((m.value->'shares'->>p)::numeric, 0) / 100)), 0) t
                  from unnest(pts) p) s))
          from jsonb_each(coalesce(d.data->'months', '{}'::jsonb)) m
          where jsonb_typeof(m.value) = 'object'), '{}'::jsonb))
      from public.docs d where d.col = 'settings' and d.id = 'plan';
  end if;
  -- памятка «Что делать» по типам проблем (читают все с правом «Задания»; правит только админ — RLS docs)
  if public.perm_on(c.o_perms, 'tasks') then
    return query select d.col, d.id, d.data from public.docs d where d.col = 'settings' and d.id = 'problem_types';
  end if;
  -- KPI продавцов (20261218_01): урезанный settings/kpi для роли с правом sales_view. Документ целиком (почты, строки
  -- зарплаты) читают только owner/admin по RLS. Роли: шкала, надбавка, режимы и графики смен только её точек;
  -- me — своя связка по почте входа (sid и периоды, без email/pay/emp), peers — коллеги на её точках (sid и периоды
  -- только на этих точках). Битый документ (не объект, поля не того типа) — пустые поля, без ошибки.
  if public.perm_on(c.o_perms, 'sales_view') and cardinality(pts) > 0 then
    return query
      with k as (
        select case when jsonb_typeof(d.data) = 'object' then d.data else '{}'::jsonb end j
        from public.docs d where d.col = 'settings' and d.id = 'kpi'
      ), s as (
        select x.v, x.n from k, jsonb_array_elements(case when jsonb_typeof(k.j->'sellers') = 'array' then k.j->'sellers' else '[]'::jsonb end) with ordinality x(v, n)
        where jsonb_typeof(x.v) = 'object'
      ), m as (
        select s.v, s.n from s where c.o_email <> '' and lower(btrim(coalesce(s.v->>'email', ''))) = c.o_email order by s.n limit 1
      )
      select 'settings'::text, 'kpi'::text, jsonb_build_object(
        'scale', case when jsonb_typeof(k.j->'scale') = 'array' then k.j->'scale' else '[]'::jsonb end,
        'planBonus', k.j->'planBonus',
        'points', coalesce((select jsonb_object_agg(p.key, p.value) from jsonb_each(case when jsonb_typeof(k.j->'points') = 'object' then k.j->'points' else '{}'::jsonb end) p
                            where p.key = any(pts)), '{}'::jsonb),
        'shifts', coalesce((select jsonb_object_agg(p.key, p.value) from jsonb_each(case when jsonb_typeof(k.j->'shifts') = 'object' then k.j->'shifts' else '{}'::jsonb end) p
                            where p.key = any(pts)), '{}'::jsonb),
        'me', (select jsonb_build_object('sid', m.v->'sid', 'point', m.v->'point', 'from', m.v->'from', 'to', m.v->'to',
                 'extra', coalesce((select jsonb_agg(jsonb_build_object('point', e->'point', 'from', e->'from', 'to', e->'to'))
                   from jsonb_array_elements(case when jsonb_typeof(m.v->'extra') = 'array' then m.v->'extra' else '[]'::jsonb end) e
                   where jsonb_typeof(e) = 'object'), '[]'::jsonb))
               from m),
        'peers', coalesce((select jsonb_agg(q.o order by q.n) from (
            select s.n, jsonb_build_object('sid', s.v->'sid',
              'point', case when s.v->>'point' = any(pts) then s.v->'point' end,
              'from', case when s.v->>'point' = any(pts) then s.v->'from' end,
              'to', case when s.v->>'point' = any(pts) then s.v->'to' end,
              'extra', coalesce((select jsonb_agg(jsonb_build_object('point', e->'point', 'from', e->'from', 'to', e->'to'))
                from jsonb_array_elements(case when jsonb_typeof(s.v->'extra') = 'array' then s.v->'extra' else '[]'::jsonb end) e
                where jsonb_typeof(e) = 'object' and e->>'point' = any(pts)), '[]'::jsonb)) o
            from s
            where not exists (select 1 from m where m.n = s.n)
              and (s.v->>'point' = any(pts) or exists (
                select 1 from jsonb_array_elements(case when jsonb_typeof(s.v->'extra') = 'array' then s.v->'extra' else '[]'::jsonb end) e
                where jsonb_typeof(e) = 'object' and e->>'point' = any(pts)))) q), '[]'::jsonb),
        'updatedAt', k.j->'updatedAt')
      from k;
  end if;
end $$;

revoke all on function public.role_docs() from public, anon;
grant execute on function public.role_docs() to authenticated;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (вручную) =====
-- 1) вернуть role_docs из 20261208_01_tasks_v2.sql (create or replace, раздел 11) — ветка settings/kpi пропадёт;
-- 2) документ settings/kpi можно оставить (его читают только owner/admin) или удалить: delete from public.docs where col = 'settings' and id = 'kpi';
