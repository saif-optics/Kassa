-- Код с бирки у продажи (08.12.2026): поле sku в записи продажи кассира/продавца.
-- НЕ ПРИМЕНЯТЬ без проверки: применяет главная сессия. Порядок выкладки — СНАЧАЛА эта миграция (обратно совместима:
-- прежний сайт sku не шлёт), ПОТОМ сайт с полем «Код с бирки». Откат — закомментирован в конце файла.
--
-- Что внутри: cashier_put_sale — новая версия (прежняя в 20261117_10_roles_size_caps.sql), всё как было, плюс:
--  · sku в белом списке полей; строка одной строкой (без переносов и табуляции), после обрезки пробелов ≤ 40 знаков;
--  · пустой sku не пишется; не строка — отказ «Неверный код с бирки»;
--  · нет sku в запросе — в записи его не будет (правка с пустым полем убирает код, как на сайте у владельца).

create or replace function public.cashier_put_sale(p_id text, p_data jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c record; d date; old jsonb; nd jsonb; k text; v_sku text;
begin
  c := public.limited_ctx();
  if c.o_point is null then raise exception 'Запись продаж доступна только пользователю одной точки' using errcode = '42501'; end if;
  if p_id is null or length(p_id) < 3 or length(p_id) > 40 or p_id like 'bz%' then raise exception 'Неверный номер продажи'; end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'Неверные данные продажи'; end if;
  if not public.doc_size_ok(p_data, 4000) then raise exception 'Слишком длинная запись продажи'; end if;
  if p_data->>'point' is distinct from c.o_point then raise exception 'Можно вносить продажи только своей точки (%)', c.o_point; end if;
  begin d := (p_data->>'date')::date; exception when others then raise exception 'Неверная дата продажи'; end;
  if d > c.o_today or d < c.o_today - 1 then raise exception 'Продажу можно вносить только за сегодня или вчера'; end if;
  if coalesce((p_data->>'sum')::numeric, 0) < 0 or coalesce((p_data->>'sum')::numeric, 0) > 500000000 then raise exception 'Неверная сумма'; end if;
  -- код с бирки
  if p_data ? 'sku' and jsonb_typeof(p_data->'sku') <> 'null' then
    if jsonb_typeof(p_data->'sku') <> 'string' then raise exception 'Неверный код с бирки'; end if;
    v_sku := p_data->>'sku';
    if v_sku ~ '[\r\n\t]' then raise exception 'Код с бирки — одной строкой'; end if;
    v_sku := btrim(v_sku);
    if length(v_sku) > 40 then raise exception 'Код с бирки — не длиннее 40 знаков'; end if;
  end if;
  select x.data into old from public.docs x where x.col = 'sales' and x.id = p_id;
  if old is null then
    if not public.perm_on(c.o_perms, 'sales_write') then raise exception 'Нет права вносить продажи' using errcode = '42501'; end if;
  else
    if not public.perm_on(c.o_perms, 'sales_edit') then raise exception 'Нет права править продажи' using errcode = '42501'; end if;
    if old->>'point' is distinct from c.o_point or old ? 'billz' then raise exception 'Это продажа другой точки или из Billz'; end if;
    if coalesce((old->>'date')::date, c.o_today - 2) < c.o_today - 1 then raise exception 'Старые продажи менять нельзя'; end if;
  end if;
  nd := '{}'::jsonb;
  foreach k in array array['point','date','check','cat','product','qty','price','sum','pay','pays','note','debt'] loop
    if p_data ? k then nd := nd || jsonb_build_object(k, p_data->k); end if;
  end loop;
  if coalesce(v_sku, '') <> '' then nd := nd || jsonb_build_object('sku', v_sku); end if;
  nd := nd || coalesce(jsonb_strip_nulls(jsonb_build_object('cost', old->'cost', 'costEst', old->'costEst', 'costSrc', old->'costSrc',
             'photo', old->'photo', 'billz', old->'billz', 'src', old->'src')), '{}'::jsonb)
        || jsonb_build_object('by', c.o_email,
             'createdAt', coalesce(old->'createdAt', to_jsonb((extract(epoch from now()) * 1000)::bigint)));
  insert into public.docs (col, id, data) values ('sales', p_id, nd)
    on conflict (col, id) do update set data = excluded.data, updated_at = now();
end $$;

-- права те же, что у прежней версии (create or replace их сохраняет; повторяем на случай ручного пересоздания)
revoke all on function public.cashier_put_sale(text, jsonb) from public, anon;
grant execute on function public.cashier_put_sale(text, jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 1) вернуть прежнюю версию: create or replace function public.cashier_put_sale … из 20261117_10_roles_size_caps.sql
--    (строки 15–47, без sku), затем права: revoke all … from public, anon; grant execute … to authenticated.
--    Коды, уже записанные кассирами, остаются в записях; прежняя версия при следующей правке такой продажи их уберёт.
-- 2) notify pgrst, 'reload schema';
