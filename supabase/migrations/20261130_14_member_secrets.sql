-- Пароли сотрудников для владельца (30.11.2026, решение владельца): users-admin сохраняет пароль при создании
-- и смене в зашифрованном виде (pgp_sym_encrypt, ключ — в Supabase Vault под именем member_secrets_key, в репозитории его нет),
-- читает их только владелец через owner_passwords(). Пароль владельца не сохраняется никогда.

create table if not exists public.member_secrets (
  email text primary key,
  pw_enc bytea not null,
  updated_at timestamptz not null default now()
);
alter table public.member_secrets enable row level security;
revoke all on public.member_secrets from public, anon, authenticated, service_role; -- доступ только через функции

-- Ключ шифрования: создаётся один раз случайным, хранится в Vault.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'member_secrets_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'member_secrets_key', 'ключ паролей сотрудников для владельца');
  end if;
end $$;

create or replace function public.member_secrets_key() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'member_secrets_key' limit 1
$$;
revoke all on function public.member_secrets_key() from public, anon, authenticated, service_role;

-- Запись пароля: только service_role (серверная функция users-admin). Владельцу — никогда.
create or replace function public.secret_set(p_email text, p_pw text) returns void
language plpgsql security definer set search_path = '' as $$
declare em text := lower(btrim(coalesce(p_email,''))); r text;
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') <> 'service_role' then
    raise exception 'Нет доступа' using errcode = '42501';
  end if;
  if em = '' or coalesce(p_pw, '') = '' then raise exception 'Пустой логин или пароль'; end if;
  select m.role into r from public.members m where lower(m.email) = em;
  if r = 'owner' then return; end if;
  insert into public.member_secrets (email, pw_enc, updated_at)
    values (em, extensions.pgp_sym_encrypt(p_pw, public.member_secrets_key()), now())
    on conflict (email) do update set pw_enc = excluded.pw_enc, updated_at = now();
end $$;

create or replace function public.secret_del(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') <> 'service_role' then
    raise exception 'Нет доступа' using errcode = '42501';
  end if;
  delete from public.member_secrets s where s.email = lower(btrim(coalesce(p_email,'')));
end $$;

-- Чтение: только владелец. Пароли всех, кроме владельца.
create or replace function public.owner_passwords()
returns table(email text, password text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.caller_role() is distinct from 'owner' then
    raise exception 'Только для владельца' using errcode = '42501';
  end if;
  return query
    select s.email, extensions.pgp_sym_decrypt(s.pw_enc, public.member_secrets_key()), s.updated_at
    from public.member_secrets s
    join public.members m on lower(m.email) = s.email
    where m.role <> 'owner'
    order by s.email;
end $$;

revoke all on function public.secret_set(text, text) from public, anon, authenticated;
revoke all on function public.secret_del(text) from public, anon, authenticated;
revoke all on function public.owner_passwords() from public, anon;
grant execute on function public.secret_set(text, text), public.secret_del(text) to service_role;
grant execute on function public.owner_passwords() to authenticated;
