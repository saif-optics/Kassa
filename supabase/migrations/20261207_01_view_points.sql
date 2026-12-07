-- Точки для просмотра и статус «Маркетолог» (07.12.2026, решение владельца).
-- 1) members.view_points — дополнительные точки, которые ограниченная роль видит (продажи, план, задания, события).
--    Запись (продажи, расходы) — по-прежнему только по основной точке: cashier_put_sale, cashier_del_sale,
--    cashier_put_entry, seller_add_expense не меняются и проверяют o_point из limited_ctx.
-- 2) role_perms('marketer'): sales_view, analytics, plan_view, tasks (без расходов, кассы, долгов, прихода, экспорта).
-- 3) role_docs: продажи и расходы по всем точкам роли (у чужих точек без поля by), расходы только при exp_view;
--    записи Billz (bzx_*) — только основной точки (касса C1/Сергели их учитывает), по точкам просмотра — нет;
--    шаблоны расходов — только основная точка; план — суммой по точкам роли с долями.
-- 4) Задания и события точек просмотра видны (tasks_visible, cal_events_visible) и комментируются (tasks_comment).
-- 5) my_access и access_list отдают view_points; отдельно my_view_points().
-- Откат: в конце файла.

-- ===== 1. Столбец и ограничения =====
alter table public.members add column if not exists view_points text[] not null default '{}';
alter table public.members drop constraint if exists members_view_points_chk;
alter table public.members add constraint members_view_points_chk check (point is null or not (point = any(view_points)));

-- Страж строки members (версия 20261117_08) + точки просмотра: у owner/admin пусто, без пустых и повторов.
-- Основную точку в view_points триггер не убирает — такую запись отклоняет members_view_points_chk.
create or replace function public.members_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' then raise exception 'Владельца удалить нельзя'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.role = 'owner' and exists (select 1 from public.members m where m.role = 'owner') then
    raise exception 'Владелец уже есть';
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and (new.role <> 'owner' or not new.active or lower(new.email) <> lower(old.email)) then
    raise exception 'Владельца изменить нельзя';
  end if;
  if tg_op = 'UPDATE' and old.role <> 'owner' and new.role = 'owner' then
    raise exception 'Владелец уже есть';
  end if;
  new.email := lower(new.email);
  if new.role in ('owner', 'admin') then
    new.view_points := '{}';
  else
    new.view_points := coalesce(array(
      select v from (select btrim(x) v, min(i) i from unnest(coalesce(new.view_points, '{}')) with ordinality u(x, i)
                     where x is not null and btrim(x) <> '' group by btrim(x)) s
      order by s.i), '{}');
  end if;
  return new;
end $$;
drop trigger if exists members_guard_tg on public.members;
create trigger members_guard_tg before insert or update or delete on public.members
  for each row execute function public.members_guard();

-- ===== 2. Точки роли =====
-- Внутренняя: основная точка + точки просмотра активной ограниченной роли; у owner/admin — пусто (они читают по RLS).
create or replace function public.limited_points() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when m.role in ('owner', 'admin') or m.point is null then '{}'::text[]
    else array[m.point] || coalesce(array(select v from unnest(m.view_points) v where v is distinct from m.point), '{}'::text[]) end
  from public.members m
  where lower(m.email) = lower(coalesce(auth.jwt()->>'email', '')) and m.active
$$;

-- Для сайта: точки просмотра вошедшего (без основной).
create or replace function public.my_view_points() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when m.role in ('owner', 'admin') then '{}'::text[] else coalesce(m.view_points, '{}'::text[]) end
  from public.members m
  where lower(m.email) = lower(coalesce(auth.jwt()->>'email', '')) and m.active
$$;

-- my_access: действующая версия (20261117_08, вторая: владельцу role = 'admin' и is_owner) + view_points;
-- смена набора столбцов — только через drop/create
drop function if exists public.my_access();
create function public.my_access()
returns table(role text, point text, perms jsonb, label text, is_owner boolean, view_points text[])
language sql stable security definer set search_path = '' as $$
  select case when m.role = 'owner' then 'admin' else m.role end, m.point,
         public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)), m.label, m.role = 'owner',
         case when m.role in ('owner', 'admin') then '{}'::text[] else coalesce(m.view_points, '{}'::text[]) end
  from public.members m
  where lower(m.email) = lower(coalesce(auth.jwt()->>'email','')) and m.active
$$;

-- access_list: + view_points в конце
drop function if exists public.access_list();
create function public.access_list()
returns table(email text, role text, point text, label text, phone text, "position" text, note text,
              perms jsonb, perms_own jsonb, active boolean, created_at timestamptz, last_sign_in_at timestamptz, view_points text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Только для владельца' using errcode = '42501';
  end if;
  return query
    select m.email, m.role, m.point, m.label, m.phone, m."position", m.note,
           public.role_perms(m.role) || jsonb_strip_nulls(coalesce(m.perms, '{}'::jsonb)), coalesce(m.perms, '{}'::jsonb),
           m.active, m.created_at, u.last_sign_in_at, coalesce(m.view_points, '{}'::text[])
    from public.members m
    left join auth.users u on lower(u.email) = lower(m.email)
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.point nulls first, m.email;
end $$;

-- ===== 3. Права маркетолога по умолчанию =====
create or replace function public.role_perms(p_role text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":true,"export":true,"tasks":true,"plan_view":true}'::jsonb
    when 'admin' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":true,"export":true,"tasks":true,"plan_view":true}'::jsonb
    when 'cashier' then '{"sales_view":true,"sales_write":true,"sales_edit":true,"exp_view":true,"exp_add":true,"exp_edit":true,"cash_view":true,"debts_view":true,"att_view":true,"analytics":false,"export":false,"tasks":true,"plan_view":true}'::jsonb
    when 'seller' then '{"sales_view":true,"sales_write":false,"sales_edit":false,"exp_view":true,"exp_add":true,"exp_edit":false,"cash_view":false,"debts_view":false,"att_view":true,"analytics":false,"export":false,"tasks":true,"plan_view":true}'::jsonb
    when 'marketer' then '{"sales_view":true,"sales_write":false,"sales_edit":false,"exp_view":false,"exp_add":false,"exp_edit":false,"cash_view":false,"debts_view":false,"att_view":false,"analytics":true,"export":false,"tasks":true,"plan_view":true}'::jsonb
    else '{}'::jsonb end
$$;

-- ===== 4. Документы ограниченной роли =====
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
end $$;

-- ===== 5. Задания и события точек просмотра =====
create or replace function public.tasks_visible(p_from date default null, p_to date default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; res json; pts text[];
begin
  c := public.tasks_ctx();
  pts := coalesce(public.limited_points(), '{}'::text[]);
  if p_from is not null and p_to is not null and p_to > p_from + 400 then raise exception 'Окно не больше 400 дней'; end if;
  with v as (
    select t.* from public.tasks t
    where (c.o_admin
        or t.scope = 'all'
        or (t.scope = 'point' and t.point is not null and t.point = any(pts))
        or (t.scope = 'person' and t.assignee_email = c.o_email))
      and (t.status <> 'done'
        or t.done_at > now() - interval '14 days'
        or (p_from is not null and p_to is not null and t.due between p_from and p_to))
  ), tk as (
    select coalesce(json_agg(json_build_object(
      'id', t.id, 'scope', t.scope, 'point', t.point, 'title', t.title, 'body', t.body, 'priority', t.priority,
      'due', t.due, 'due_time', to_char(t.due_time, 'HH24:MI'), 'assignee', t.assignee,
      'assignee_email', case when c.o_admin then t.assignee_email else null end,
      'status', t.status, 'source', t.source,
      'created_label', case when lower(coalesce(t.created_by, '')) = c.o_email then 'Вы' else 'Владелец' end,
      'created_at', t.created_at, 'updated_at', t.updated_at, 'done_at', t.done_at
    ) order by t.created_at desc), '[]'::json) as j from v t
  ), cm as (
    select coalesce(json_agg(json_build_object(
      'id', k.id, 'task_id', k.task_id, 'author_label', k.author_label, 'kind', k.kind,
      'body', k.body, 'created_at', k.created_at
    ) order by k.created_at), '[]'::json) as j from public.task_comments k where k.task_id in (select id from v)
  )
  select json_build_object('tasks', tk.j, 'comments', cm.j) into res from tk, cm;
  return res;
end $$;

create or replace function public.cal_events_visible(p_from date, p_to date)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; r json; pts text[];
begin
  c := public.tasks_ctx();
  pts := coalesce(public.limited_points(), '{}'::text[]);
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Укажите окно дат'; end if;
  if p_to > p_from + 400 then raise exception 'Окно не больше 400 дней'; end if;
  select coalesce(json_agg(json_build_object(
      'id', e.id, 'title', e.title, 'body', e.body, 'starts_on', e.starts_on,
      'start_time', to_char(e.start_time, 'HH24:MI'), 'ends_on', e.ends_on, 'end_time', to_char(e.end_time, 'HH24:MI'),
      'all_day', e.all_day, 'scope', e.scope, 'point', e.point,
      'assignee_email', case when c.o_admin then e.assignee_email else null end,
      'kind', e.kind, 'color', e.color, 'created_at', e.created_at
    ) order by e.starts_on, e.start_time nulls first), '[]'::json) into r
    from public.cal_events e
    where e.starts_on <= p_to and coalesce(e.ends_on, e.starts_on) >= p_from
      and (c.o_admin
        or e.scope = 'all'
        or (e.scope = 'point' and e.point is not null and e.point = any(pts))
        or (e.scope = 'person' and e.assignee_email = c.o_email));
  return r;
end $$;

-- Комментарий — к любому видимому заданию: та же проверка, что в tasks_visible (версия 20261128_15 сверяла
-- только основную точку — задания точек просмотра были бы видны, но не комментировались).
create or replace function public.tasks_comment(p_task uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare c record; b text; ok boolean; n int; pts text[];
begin
  c := public.limited_ctx();
  if not public.perm_on(c.o_perms, 'tasks') then
    raise exception 'Нет доступа к заданиям' using errcode = '42501';
  end if;
  pts := coalesce(public.limited_points(), '{}'::text[]);
  b := btrim(coalesce(p_body, ''));
  if length(b) < 1 or length(b) > 2000 then raise exception 'Комментарий: от 1 до 2000 знаков'; end if;
  select (t.scope = 'all'
       or (t.scope = 'point' and t.point is not null and t.point = any(pts))
       or (t.scope = 'person' and t.assignee_email = c.o_email)) into ok
    from public.tasks t where t.id = p_task;
  if ok is not true then
    raise exception 'Задание не найдено' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(c.o_email));
  select (select count(*) from public.tasks t where t.created_by = c.o_email and t.source = 'seller' and t.created_at > now() - interval '1 day')
       + (select count(*) from public.task_comments k where k.author_email = c.o_email and k.created_at > now() - interval '1 day')
    into n;
  if n >= 20 then raise exception 'Сегодня уже 20 записей, остальное напишите владельцу'; end if;
  insert into public.task_comments (task_id, author_email, author_label, kind, body)
    values (p_task, c.o_email, 'Сотрудник точки', 'comment', b);
end $$;

-- ===== 6. Права на функции =====
revoke all on function public.members_guard() from public, anon, authenticated;
revoke all on function public.limited_points() from public, anon, authenticated;
revoke all on function public.my_view_points() from public, anon;
revoke all on function public.my_access() from public, anon, authenticated;
revoke all on function public.access_list() from public, anon, authenticated;
revoke all on function public.role_perms(text) from public, anon;
revoke all on function public.role_docs() from public, anon;
revoke all on function public.tasks_visible(date, date) from public, anon;
revoke all on function public.cal_events_visible(date, date) from public, anon;
revoke all on function public.tasks_comment(uuid, text) from public, anon;
grant execute on function public.my_view_points(), public.my_access(), public.access_list(), public.role_perms(text) to authenticated;
grant execute on function public.role_docs() to authenticated;
grant execute on function public.tasks_visible(date, date), public.cal_events_visible(date, date), public.tasks_comment(uuid, text) to authenticated;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 1) вернуть функции прежних версий (create or replace из файлов):
--    role_docs, role_perms — 20261130_15_plan_view_no_delete.sql;
--    tasks_visible, cal_events_visible, tasks_comment — 20261128_15_tasks_scope_events.sql;
--    members_guard (и триггер) — 20261117_08_roles_perms_fixes.sql.
-- 2) drop function if exists public.my_access();  затем create my_access из 20261117_08_roles_perms_fixes.sql —
--    ВТОРАЯ версия (блок «Совместимость со старым клиентом», с is_owner), не первая;
--    (revoke all … from public, anon; grant execute … to authenticated);
--    drop function if exists public.access_list(); затем create access_list из 20261117_07_roles_perms.sql
--    (revoke all … from public, anon; grant execute … to authenticated).
-- 3) drop function if exists public.my_view_points(); drop function if exists public.limited_points();
-- 4) alter table public.members drop constraint if exists members_view_points_chk;
--    alter table public.members drop column if exists view_points;
-- 5) notify pgrst, 'reload schema';
