-- Расходы дня точек Сергели и C1 с даты перехода приходят из Billz (функция billz-collect, часть expenses),
-- поэтому ручной ввод таких расходов ограниченными ролями (seller, cashier) закрыт. Владелец и админ не ограничены.
-- Настройки в app_config: billz_exp_from (дата перехода, задаёт владелец; пока ключа нет — запрета нет),
-- billz_exp_points (точки через запятую, по умолчанию 'Сергели,C1').
-- Записи из Billz имеют id вида bzx_*; ограниченные роли не могут их менять (удалять они не могут и так).
-- Откат: в конце файла.

create or replace function public.billz_exp_locked(p_branch text, p_date date)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare pts text; f text;
begin
  select value into f from public.app_config where key = 'billz_exp_from';
  if f is null or btrim(f) = '' or p_date is null or p_branch is null then return false; end if;
  select value into pts from public.app_config where key = 'billz_exp_points';
  pts := coalesce(pts, 'Сергели,C1');
  return p_branch = any (array(select btrim(x) from unnest(string_to_array(pts, ',')) x))
     and p_date >= f::date;
end $$;
revoke all on function public.billz_exp_locked(text, date) from public, anon;

insert into public.app_config(key, value) values ('billz_exp_points', 'Сергели,C1') on conflict (key) do nothing;

create or replace function public.seller_add_expense(p_name text, p_amount numeric, p_date date default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare c record; nm text; d date; nid text; n int;
begin
  c := public.limited_ctx();
  if not public.perm_on(c.o_perms, 'exp_add') or c.o_point is null then
    raise exception 'Нет права добавлять расход' using errcode = '42501';
  end if;
  d := coalesce(p_date, c.o_today);
  if public.billz_exp_locked(c.o_point, d) then
    raise exception 'Расходы этой точки вносятся в Billz (Финансы → Расход), в Кассу они приходят сами' using errcode = '42501';
  end if;
  nm := btrim(coalesce(p_name, ''));
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Название расхода: от 2 до 80 знаков'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> floor(p_amount) then raise exception 'Сумма: целое число больше нуля'; end if;
  if p_amount > 3000000 then raise exception 'Расход больше 3 000 000 вносит владелец'; end if;
  if d > c.o_today or d < c.o_today - 2 then raise exception 'Дата: сегодня или два прошлых дня'; end if;
  select count(*) into n from public.docs x where x.col = 'entries' and x.data->>'branch' = c.o_point
    and x.data->>'source' = 'day' and x.data->>'date' = to_char(d, 'YYYY-MM-DD');
  if n >= 30 then raise exception 'За день уже 30 расходов, дальше вносит владелец'; end if;
  nid := 'e' || to_char(d, 'MMDD') || 's' || substr(md5(random()::text || clock_timestamp()::text), 1, 8);
  insert into public.docs (col, id, data) values ('entries', nid, jsonb_build_object(
    'type', 'exp', 'cat', 'op', 'branch', c.o_point,
    'name', c.o_point || ' за ' || lower(left(nm, 1)) || substr(nm, 2),
    'amount', p_amount, 'date', to_char(d, 'YYYY-MM-DD'),
    'source', 'day', 'by', c.o_email,
    'createdAt', (extract(epoch from now()) * 1000)::bigint));
  return nid;
end $$;

create or replace function public.cashier_put_entry(p_id text, p_data jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c record; d date; old jsonb; nd jsonb; amt numeric; k text;
begin
  c := public.limited_ctx();
  if not public.perm_on(c.o_perms, 'exp_edit') or c.o_point is null then
    raise exception 'Нет права вносить расходы через форму' using errcode = '42501';
  end if;
  if p_id is null or length(p_id) < 3 or length(p_id) > 40 then raise exception 'Неверный номер расхода'; end if;
  if p_id like 'bzx\_%' then
    raise exception 'Запись пришла из Billz, править её нужно в Billz' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'Неверные данные расхода'; end if;
  if not public.doc_size_ok(p_data, 2000) then raise exception 'Слишком длинная запись расхода'; end if;
  if p_data->>'branch' is distinct from c.o_point then raise exception 'Можно вносить расходы только своей точки (%)', c.o_point; end if;
  if p_data->>'type' is distinct from 'exp' or p_data->>'cat' is distinct from 'op' then raise exception 'Можно вносить только операционные расходы'; end if;
  begin d := (p_data->>'date')::date; exception when others then raise exception 'Неверная дата расхода'; end;
  if public.billz_exp_locked(p_data->>'branch', d) then
    raise exception 'Расходы этой точки вносятся в Billz (Финансы → Расход), в Кассу они приходят сами' using errcode = '42501';
  end if;
  if d > c.o_today or d < c.o_today - 1 then raise exception 'Расход можно вносить только за сегодня или вчера'; end if;
  begin amt := (p_data->>'amount')::numeric; exception when others then raise exception 'Неверная сумма'; end;
  if amt is null or amt <= 0 or amt > 50000000 then raise exception 'Сумма: от 1 до 50 000 000'; end if;
  if length(btrim(coalesce(p_data->>'name', ''))) < 2 then raise exception 'Впишите статью расхода'; end if;
  select x.data into old from public.docs x where x.col = 'entries' and x.id = p_id;
  if old is not null then
    if old->>'branch' is distinct from c.o_point or old->>'type' is distinct from 'exp' or old->>'source' is distinct from 'day' then
      raise exception 'Эту запись менять нельзя';
    end if;
    if coalesce((old->>'date')::date, c.o_today - 2) < c.o_today - 1 then raise exception 'Старые расходы менять нельзя'; end if;
    if public.billz_exp_locked(old->>'branch', (old->>'date')::date) then
      raise exception 'Расходы этой точки вносятся в Billz (Финансы → Расход), в Кассу они приходят сами' using errcode = '42501';
    end if;
  end if;
  nd := '{}'::jsonb;
  foreach k in array array['type','cat','name','amount','date','branch','note'] loop
    if p_data ? k then nd := nd || jsonb_build_object(k, p_data->k); end if;
  end loop;
  nd := nd || jsonb_build_object('source', 'day', 'by', c.o_email,
          'createdAt', coalesce(old->'createdAt', to_jsonb((extract(epoch from now()) * 1000)::bigint)));
  insert into public.docs (col, id, data) values ('entries', p_id, nd)
    on conflict (col, id) do update set data = excluded.data, updated_at = now();
end $$;

-- cashier_del_entry (20261130_15) и так отказывает всем ограниченным ролям: записи bzx_* через неё не удалить.

-- Откат: вернуть seller_add_expense из 20261117_08_roles_perms_fixes.sql и cashier_put_entry из 20261117_10_roles_size_caps.sql, затем
--   drop function public.billz_exp_locked(text, date);
--   delete from public.app_config where key = 'billz_exp_points';
