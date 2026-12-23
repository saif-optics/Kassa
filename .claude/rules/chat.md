---
paths:
  - "web/src/features/chat/**"
---

## Чат — вкладка «Чат», с 15.12.2026
- Беседы: `all` (общая, одна), `point` (по точке; пишет только основная точка, точки просмотра — чтение), `dm` (личная: сотрудник ↔ владелец или админ;
  владелец видит все личные, пишет только в свои; админ — только свои; сотрудник ↔ сотрудник нельзя). Нет права `chat` — вкладки нет.
- База (миграция `supabase/migrations/20261215_01_chat.sql`): `chat_threads`, `chat_messages`, `chat_reads`, `chat_files_trash`; прямой доступ — только `is_admin()`.
  Сотрудники — через RPC `chat_threads`, `chat_poll`, `chat_messages`, `chat_send`, `chat_open_dm`, `chat_edit` (15 минут), `chat_delete`, `chat_pin` (admin),
  `chat_read`, `chat_unread`, `chat_people` (admin), `chat_trash_list`/`chat_trash_done`/`chat_orphans` (owner). Контракт и ошибки — в самой миграции; клиентские вызовы — один файл `web/src/features/chat/api.ts`.
  Почты сотрудникам не отдаются. Стресс-тест базы — `supabase/tests/stress_chat.sql`.
- Фото: bucket `chat-files` (private, до 1,5 МБ, jpeg/png/webp), путь `chat/<беседа>/<метка>.jpg`, клиент сжимает через canvas (EXIF убирается); ссылки — signed URL, кэш 8 минут.
  Чистка: через 90 дней `chat_prune` переносит путь в корзину; файлы из хранилища удаляет владелец кнопкой «Очистить старые фото» (она же чистит неотправленные загрузки).
- Обновление — опрос `chat_poll` без Realtime: беседа раз в 10 с, список 20 с, бейдж на другой вкладке 30 с; скрытая вкладка и нет связи — пауза. Число непрочитанных — на пункте меню и в заголовке страницы.
- Упоминания «@Имя» (с 16.12.2026, миграция `supabase/migrations/20261216_02_chat_mentions.sql`): в поле ввода «@» или кнопка «@» открывает список
  участников беседы (`all` — все активные с правом chat, `point` — сотрудники точки и точек просмотра + owner/admin, `dm` — собеседник;
  «Все» — только owner/admin, не в dm; почты никому не отдаются, ключ участника — md5 от соли `app_config.chat_mention_salt`, почты и беседы).
  RPC `chat_members(p_thread)` → [{key,label}] (только тем, кто может писать в беседу); `chat_send(..., p_mentions text[])` — до 20 ключей,
  упоминание засчитывается только если «@Подпись» есть в тексте, автор и чужие отбрасываются; одинаковые подписи получают « 2», « 3».
  В `chat_messages` — снимок `mentions` [{key,label}] (подсветка по нему), `mention_emails`, `mention_all`; у сообщения `mentions`/`mentions_me`,
  у беседы `mentions_unread`/`first_mention_id`, `chat_poll.mentions`, `chat_unread()` → {total, mentions}; счётчик — `chat_mentions_total`
  (условия как у непрочитанных). Значок «@N» на беседе ведёт к первому непрочитанному упоминанию и отмечает прочитанным до него.
  Выкладка: миграция → сайт (`users-admin` не меняется); сайт раньше базы — «@» скрыт, `p_mentions` не передаётся.
- «Сделать заданием» (owner/admin): заготовка в sessionStorage + переход `#tasks?new=chat`, форма задания открывается с текстом и точкой беседы.
- Код: `web/src/features/chat/` (`ChatPage.tsx`, `api.ts`, `useChat.ts`, `unread.ts`, `logic.ts`, `demo.ts` — `?demo`, `?demo&role=seller&point=Премиум`, `&off=chat` убирает право).
- **Порядок выкладки:** 1) миграция в базу; 2) `users-admin` (ключ `chat` в списке прав и `ROLE_ON`) через `dev\deploy-fn.ps1 users-admin`; 3) сайт (push в `main`). Сайт раньше базы покажет «Чат появится после обновления базы».
