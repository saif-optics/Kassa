-- Стресс-тест хранилища паролей для владельца (30.11.2026). Запуск: Supabase MCP execute_sql одним блоком,
-- транзакция с rollback. Ожидание: все строки — отказ, кроме двух с пометкой «норма». Любое «ПРОШЛО!» — дыра.
-- Реальных данных нет: тестовые участники *.invalid, пароль вымышленный; почта владельца берётся из базы в GUC и не печатается.
begin;
insert into public.members(email, role, point) values ('stress-adm@example.invalid','admin',null), ('stress-sel@example.invalid','seller','C1');
select set_config('st.owner', (select email from public.members where role='owner'), true);
create temp table r(t text, v text) on commit drop; grant all on r to authenticated, service_role;
-- service_role (users-admin) пишет; пароль владельца не сохраняется
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.secret_set('stress-sel@example.invalid', 'Pw-test-123456');
select public.secret_set(current_setting('st.owner'), 'must-not-store');
insert into r select 'owner_secret_stored (норма: 0)', count(*)::text from public.member_secrets s join public.members m on m.email=s.email where m.role='owner';
-- продавец: ни записи, ни чтения, ни таблицы, ни ключа
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stress-sel@example.invalid","role":"authenticated"}', true);
do $$ begin
  begin perform public.secret_set('x@example.invalid','p'); insert into r values('seller_secret_set','ПРОШЛО!'); exception when others then insert into r values('seller_secret_set', sqlerrm); end;
  begin perform count(*) from public.owner_passwords(); insert into r values('seller_owner_passwords','ПРОШЛО!'); exception when others then insert into r values('seller_owner_passwords', sqlerrm); end;
  begin perform count(*) from public.member_secrets; insert into r values('seller_table','ПРОШЛО!'); exception when others then insert into r values('seller_table', sqlerrm); end;
  begin perform public.member_secrets_key(); insert into r values('seller_key','ПРОШЛО!'); exception when others then insert into r values('seller_key', sqlerrm); end;
end $$;
-- админ: чтения нет
select set_config('request.jwt.claims', '{"email":"stress-adm@example.invalid","role":"authenticated"}', true);
do $$ begin
  begin perform count(*) from public.owner_passwords(); insert into r values('admin_owner_passwords','ПРОШЛО!'); exception when others then insert into r values('admin_owner_passwords', sqlerrm); end;
end $$;
-- владелец читает (норма)
select set_config('request.jwt.claims', json_build_object('email', current_setting('st.owner'), 'role', 'authenticated')::text, true);
insert into r select 'owner_reads (норма: stress-sel…=Pw-test-123456)', string_agg(email||'='||password, ';') from public.owner_passwords() where email like 'stress-%';
select * from r;
rollback;
