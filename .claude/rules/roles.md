---
paths:
  - "web/src/lib/access.ts"
  - "web/src/lib/source.ts"
  - "web/src/features/users/**"
  - "supabase/migrations/**"
  - "supabase/functions/users-admin/**"
  - "supabase/tests/**"
---

## Роли доступа (с 16.11.2026, права-переключатели с 17.11.2026)
Таблица `public.members(email lower, role, point, label, phone, "position", note, perms jsonb, active)`.
- Вход — Supabase Auth; строка в `members` даёт статус, точку и права (RPC `my_access` → role, point, perms, label). `active=false` снимает доступ.
  Пользователей заводит владелец (или админ) на сайте во вкладке «Пользователи» через серверную функцию `users-admin`
  (service role только внутри Supabase). Пароли в репозиторий, чат-итоги и память не писать.
- Статусы: **owner** (владелец, одна запись — его почта; триггер `members_guard` не даёт удалить, выключить или понизить) →
  **admin** (всё, кроме владельца и других админов) → **cashier**, **seller**, **marketer** («Гость»). Владелец и админ читают таблицы
  напрямую по RLS (`is_admin()`), точка у них может быть «Все точки» (null). У остальных ровно одна точка.
- Права (ключи `perms`): `sales_view, sales_write, sales_edit, exp_view, exp_add, exp_edit, cash_view, debts_view, att_view, analytics, export, tasks, chat, fin`
  (`fin` — «Финансы», с 18.12.2026: группа показателей 60–68 в Аналитике (P&L, движение денег, экономика чека, выход в ноль, кассовый разрыв,
  зарплаты в выручке, долги покупателей, наши долги, срок окупаемости; расчёт `analytics/fin.ts`, проверка `npm run fin-check`); видит владелец всегда и админ
  только с `perms.fin` (переключатель у владельца в строке админа; users-admin хранит админу только этот ключ); ограниченным ролям не выдаётся; прячет
  группу на сайте, данные платежей админу доступны по RLS и так; `chat` — «Чат», с 15.12.2026, по умолчанию у cashier, seller и marketer; `tasks` — «Задания своей точки», с 23.11.2026; `plan_view` — «План своей точки», с 30.11.2026: оба по умолчанию у cashier и seller).
  Расходы дня: добавлять могут все с exp_add/exp_edit, удалять — только owner/admin (RPC `cashier_del_entry` для ролей всегда отказывает).
  План для ограниченной роли приходит урезанным: settings/plan с total = план своей точки и долей 100, без продавцов.
  Набор по умолчанию задаёт статус (`role_perms(role)`): cashier — всё кроме analytics/export; seller — sales_view, exp_view, exp_add, att_view, chat;
  marketer — sales_view, analytics, chat. `members.perms` — переопределения владельца (итог = по умолчанию || perms). Вкладки и кнопки на сайте
  идут по правам: «Продажи» (sales_view), «Аналитика» (analytics), «Приход» (att_view).
- Ограниченные роли читают данные одним вызовом `role_docs_all()` (продажи без `cost/costEst/costSrc/photo`, `settings/sales` без плана,
  расходы только `source=day`; точка фильтруется, если задана) и пишут только через RPC: `cashier_put_sale`/`cashier_del_sale`
  (sales_write/sales_edit: своя точка, сегодня/вчера, белый список полей, продажа до 500 000 000, Billz не трогает, себестоимость
  старой строки сервер сохраняет), `cashier_put_entry`/`cashier_del_entry` (exp_add/exp_edit: `cat=op`, до 50 000 000, только `source=day`),
  `seller_add_expense` (exp_add без exp_edit: шаблоны `settings/sellerTpl`, до 3 000 000, до 30 в день, дата не старше позавчера),
  `att_my_load` (att_view, журнал прихода своей точки без кодов и фото). Realtime для них не подписывается.
  Не видят никогда: себестоимость, прибыль, план, р/с, платежи, фискальные модули, Billz, склад, настройки, чужие точки.
- Подразделы «Фейс-контроль по точкам» и «Активные сессии» во вкладке «Пользователи» делались 23.11.2026 и по решению владельца
  убраны с сайта в тот же день (вкладка — одна таблица пользователей). В базе остались RPC `admin_sessions`, `admin_end_session`,
  `admin_kill_sessions` (только owner/admin) и гашение сессий в users-admin при выключении доступа — пригодятся, если вернуть.
- Пароли сотрудников для владельца (с 30.11.2026): users-admin при создании и «Новый пароль» кладёт пароль в `member_secrets`
  (шифрование pgp, ключ в Supabase Vault `member_secrets_key`; пароль владельца не сохраняется); читает только владелец —
  RPC `owner_passwords()`, на сайте «глазок» в строке пользователя (30 секунд, «Скопировать»). Пароли, выданные до 30.11, не восстановить:
  нажать «Новый пароль». Смена пароля вне панели (Dashboard Supabase) в хранилище не попадает. Тест — `supabase/tests/stress_secrets.sql`.
- Функции Billz (`billz-sync`, `billz-collect`) вручную запускает только активный owner/admin.
- SQL — `supabase/migrations/2026111*_roles*.sql` (по порядку номеров), сервер — `supabase/functions/users-admin`,
  клиент — `web/src/lib/access.ts` (права и вкладки), `web/src/lib/source.ts` (чтение и запись ограниченных ролей),
  `web/src/features/users/` (панель пользователей), стресс-тест базы — `supabase/tests/stress_roles.sql`.
  Демо ограниченной роли: `?demo&role=seller&point=Премиум`.
