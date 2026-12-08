-- Проблемы с точки (08.12.2026): у проблемы в работе обязательны срок устранения и ответственный.
-- НЕ ПРИМЕНЯТЬ без проверки: применяет главная сессия, после выкладки сайта. Откат — закомментирован в конце файла.
--
-- Что внутри:
--  1. RPC tasks_problem_take — владелец/админ берёт проблему в работу: срок (не раньше сегодня по Ташкенту, не дальше +400 дней)
--     и ответственный (активный; владелец/админ или человек с правом tasks и основной точкой = точке проблемы).
--     Повторный вызов — перенос срока или смена ответственного. Тот же ответственный и новый срок — строка «назначено»
--     с текстом «срок перенесён на …» (смену ответственного и первое назначение пишет триггер tasks_notify).
--  2. tasks_verify — новая версия (была в 20261208_01): проблему без срока закрыть можно только с причиной (от 3 знаков);
--     проблему со сроком — из «Ждёт проверки» как задание, из «В работе» — только с комментарием (от 3 знаков).
--     Возврат закрытой проблемы без срока (или без ответственного) — в «Новое», а не в «В работе».
--  3. Ограничение tasks_problem_work_chk: у проблемы ответственный только вместе со сроком, в работе и на проверке —
--     обязательно оба. Проблемы new/closed без срока и ответственного законны (старые строки не ломаются).
--  4. tasks_visible — новая версия: «кто создал» у проблемы для не-админа — «Вы» или «Сотрудник точки»
--     (не «Владелец»); админу дополнительно почта автора (created_by).
-- «Сегодня» везде — по Ташкенту.

-- ===== 1. Взять проблему в работу: срок и ответственный =====
create or replace function public.tasks_problem_take(p_task uuid, p_due date, p_due_time time, p_assignee_email text, p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; t record; today date := (now() at time zone 'Asia/Tashkent')::date;
        em text := lower(nullif(btrim(coalesce(p_assignee_email, '')), '')); b text := btrim(coalesce(p_body, ''));
        ok boolean; m_label text; m_pos text; lbl text;
begin
  c := public.tasks_ctx();
  if not c.o_admin then raise exception 'Взять проблему в работу может только владелец или админ' using errcode = '42501'; end if;
  select x.id, x.status, x.source, x.point, x.title, x.due, x.due_time, x.assignee_email into t
    from public.tasks x where x.id = p_task for update;
  if not found then raise exception 'Проблема не найдена' using errcode = '42501'; end if;
  if t.source is distinct from 'seller' then raise exception 'Это не проблема с точки'; end if;
  if t.status not in ('new', 'work') then raise exception 'Проблема уже сдана или закрыта'; end if;
  if p_due is null then raise exception 'Укажите срок устранения'; end if;
  if p_due < today then raise exception 'Срок не может быть в прошлом'; end if;
  if p_due > today + 400 then raise exception 'Срок — не дальше чем через 400 дней'; end if;
  if em is null then raise exception 'Укажите, кто устраняет'; end if;
  if length(b) > 2000 then raise exception 'Комментарий: не больше 2000 знаков'; end if;
  -- ответственный: активный; владелец/админ — любой точки, остальные — с правом tasks и основной точкой = точке проблемы
  -- (точки просмотра не считаются — как в tasks_create_batch)
  select (mm.role in ('owner', 'admin')
           or (public.perm_on(public.role_perms(mm.role) || jsonb_strip_nulls(coalesce(mm.perms, '{}'::jsonb)), 'tasks')
               and mm.point is not distinct from t.point)), mm.label, mm."position"
    into ok, m_label, m_pos from public.members mm where lower(mm.email) = em and mm.active;
  if ok is not true then
    raise exception 'Ответственный не из точки % или без доступа к заданиям', coalesce(t.point, '—');
  end if;
  -- подпись: имя, иначе должность, иначе «Сотрудник точки» (почту не раскрываем)
  lbl := left(coalesce(nullif(btrim(coalesce(m_label, '')), ''), nullif(btrim(coalesce(m_pos, '')), ''), 'Сотрудник точки'), 80);
  if length(b) > 0 then
    insert into public.task_comments (task_id, author_email, author_label, kind, body) values (p_task, c.o_email, 'Владелец', 'comment', b);
  end if;
  -- триггер tasks_notify пишет «назначено» новому ответственному (первое назначение и смена; себе — нет)
  update public.tasks set due = p_due, due_time = p_due_time, assignee = lbl, assignee_email = em, status = 'work' where id = p_task;
  -- тот же ответственный, срок изменился — триггер молчит, пишем «срок перенесён» сами (себе — нет)
  if t.assignee_email is not distinct from em and (t.due is distinct from p_due or t.due_time is distinct from p_due_time)
     and em <> c.o_email then
    insert into public.notify_queue (to_email, kind, task_id, title, body)
      values (em, 'assigned', p_task, left(t.title, 300),
              concat_ws(' · ', 'срок перенесён на ' || to_char(p_due, 'DD.MM') || coalesce(' ' || to_char(p_due_time, 'HH24:MI'), ''), t.point));
  end if;
  return 'work';
end $$;

-- ===== 2. Принять (closed) или вернуть: только владелец/админ =====
-- Задание владельца — принять только из «Сделано» (вернуть — ещё из «Принято»).
-- Проблема с точки: без срока (в работу не брали) — закрыть только с причиной от 3 знаков; со сроком — из «Ждёт проверки»
-- как задание, из «В работе» (владелец починил сам) — только с комментарием от 3 знаков. Без файлов.
-- Возврат: проблема без срока или без ответственного — в «Новое» (её снова берут в работу), остальное — в «В работе».
create or replace function public.tasks_verify(p_task uuid, p_ok boolean, p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; t record; b text := btrim(coalesce(p_body, '')); st text;
begin
  c := public.tasks_ctx();
  if not c.o_admin then raise exception 'Принять или вернуть может только владелец или админ' using errcode = '42501'; end if;
  select x.id, x.status, x.source, x.due, x.assignee_email into t from public.tasks x where x.id = p_task for update;
  if not found then raise exception 'Задание не найдено' using errcode = '42501'; end if;
  if length(b) > 2000 then raise exception 'Комментарий: не больше 2000 знаков'; end if;
  if coalesce(p_ok, false) then
    if t.status = 'closed' then return 'closed'; end if;
    if t.source = 'owner' and t.status <> 'done' then raise exception 'Принять можно только сданное задание'; end if;
    if t.source = 'seller' then
      if t.due is null then
        if length(b) < 3 then
          raise exception 'Возьмите проблему в работу (срок и ответственный) или напишите, почему закрываете без устранения';
        end if;
      elsif t.status <> 'done' and length(b) < 3 then
        raise exception 'Напишите, что сделано или почему закрываете (от 3 знаков)';
      end if;
    end if;
    if length(b) > 0 then
      insert into public.task_comments (task_id, author_email, author_label, kind, body) values (p_task, c.o_email, 'Владелец', 'comment', b);
    end if;
    update public.tasks set status = 'closed', verified_by = c.o_email, verified_at = now() where id = p_task;
    return 'closed';
  end if;
  if length(b) < 1 then raise exception 'Напишите, что доделать'; end if;
  if t.status not in ('done', 'closed') then raise exception 'Вернуть можно только сданное или принятое задание'; end if;
  st := case when t.source = 'seller' and (t.due is null or t.assignee_email is null) then 'new' else 'work' end;
  insert into public.task_comments (task_id, author_email, author_label, kind, body) values (p_task, c.o_email, 'Владелец', 'return', b);
  update public.tasks set status = st where id = p_task;
  return st;
end $$;

-- ===== 3. Ограничение: у проблемы ответственный только со сроком; в работе и на проверке — оба =====
-- Защита от прямой правки админом (RLS даёт ему писать в tasks): нельзя поставить «В работе» без срока
-- и нельзя назначить ответственного без срока (лазейка «ответственный есть — срока нет»).
alter table public.tasks drop constraint if exists tasks_problem_work_chk;
alter table public.tasks add constraint tasks_problem_work_chk check (
  source <> 'seller'
  or (assignee_email is null and status not in ('work', 'done'))
  or (due is not null and assignee_email is not null)) not valid;
-- нарушителей нет — проверяем сразу и все строки; есть — ограничение действует только на новые вставки и правки
do $$
declare n int;
begin
  select count(*) into n from public.tasks
    where not (source <> 'seller' or (assignee_email is null and status not in ('work', 'done')) or (due is not null and assignee_email is not null));
  if n = 0 then
    alter table public.tasks validate constraint tasks_problem_work_chk;
  else
    raise notice 'tasks_problem_work_chk: % строк(и) нарушают правило — ограничение оставлено not valid, разобрать вручную', n;
  end if;
end $$;

-- ===== 4. Выдача заданий читателю (версия 20261208_01 + автор проблемы) =====
-- Открытые и «ждут проверки» — все видимые; принятые — 14 дней после приёмки или со сроком в окне [p_from, p_to].
-- Не-админу почты не отдаются: mine — он ли ответственный, assignee — имя ответственного (подпись);
-- автор: «Вы», у проблемы с точки — «Сотрудник точки», у задания владельца — «Владелец». Админу — ещё created_by (почта).
create or replace function public.tasks_visible(p_from date default null, p_to date default null)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c record; res json; pts text[];
begin
  c := public.tasks_ctx();
  pts := coalesce(public.limited_points(), '{}'::text[]);
  if p_from is not null and p_to is not null and p_to > p_from + 400 then raise exception 'Окно не больше 400 дней'; end if;
  with v as (
    select t.* from public.tasks t
    where public.task_vis(t.scope, t.point, t.assignee_email, c.o_email, pts, c.o_admin)
      and (t.status <> 'closed'
        or t.verified_at > now() - interval '14 days'
        or (p_from is not null and p_to is not null and t.due between p_from and p_to))
  ), tk as (
    select coalesce(json_agg(json_build_object(
      'id', t.id, 'scope', t.scope, 'point', t.point, 'title', t.title, 'body', t.body, 'priority', t.priority,
      'due', t.due, 'due_time', to_char(t.due_time, 'HH24:MI'), 'assignee', t.assignee,
      'assignee_email', case when c.o_admin then t.assignee_email else null end,
      'mine', t.assignee_email is not null and t.assignee_email = c.o_email,
      'status', t.status, 'source', t.source, 'ptype', t.ptype, 'urgent', t.urgent,
      'verified_at', t.verified_at, 'verified_by', case when c.o_admin then t.verified_by else null end,
      'created_by', case when c.o_admin then t.created_by else null end,
      'created_label', case when lower(coalesce(t.created_by, '')) = c.o_email then 'Вы'
                            when t.source = 'seller' then 'Сотрудник точки' else 'Владелец' end,
      'created_at', t.created_at, 'updated_at', t.updated_at, 'done_at', t.done_at
    ) order by t.created_at desc), '[]'::json) as j from v t
  ), cm as (
    select coalesce(json_agg(json_build_object(
      'id', k.id, 'task_id', k.task_id, 'author_label', k.author_label, 'kind', k.kind,
      'body', k.body, 'created_at', k.created_at
    ) order by k.created_at), '[]'::json) as j from public.task_comments k where k.task_id in (select id from v)
  ), fl as (
    select coalesce(json_agg(json_build_object(
      'id', f.id, 'task_id', f.task_id, 'comment_id', f.comment_id, 'path', f.path, 'name', f.name,
      'size', f.size, 'mime', f.mime, 'created_at', f.created_at
    ) order by f.created_at), '[]'::json) as j from public.task_files f where f.task_id in (select id from v)
  )
  select json_build_object('tasks', tk.j, 'comments', cm.j, 'files', fl.j) into res from tk, cm, fl;
  return res;
end $$;

-- ===== 5. Права на функции =====
revoke all on function public.tasks_problem_take(uuid, date, time, text, text) from public, anon;
revoke all on function public.tasks_verify(uuid, boolean, text) from public, anon;
revoke all on function public.tasks_visible(date, date) from public, anon;
grant execute on function public.tasks_problem_take(uuid, date, time, text, text), public.tasks_verify(uuid, boolean, text),
  public.tasks_visible(date, date) to authenticated;

notify pgrst, 'reload schema';

-- ===== ОТКАТ (выполнять вручную, по порядку) =====
-- 1) drop function if exists public.tasks_problem_take(uuid, date, time, text, text);
-- 2) alter table public.tasks drop constraint if exists tasks_problem_work_chk;
-- 3) вернуть прежние версии tasks_verify и tasks_visible: create or replace из 20261208_01_tasks_v2.sql (разделы 8 и 9),
--    затем права, как в разделе 12 того файла (revoke … from public, anon; grant execute … to authenticated).
--    Проблемы, возвращённые в «Новое» этой версией, остаются в «Новое» — прежняя версия принимает их из любого статуса.
-- 4) notify pgrst, 'reload schema';
