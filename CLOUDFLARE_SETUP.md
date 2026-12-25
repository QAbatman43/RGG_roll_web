# Cloudflare: RGG Roll API

Записано 2026-12-24. Здесь только адреса и идентификаторы; секреты Twitch и API-ключи в репозитории не хранить.

- Worker: `rgg-roll-api`
- Публичный адрес Worker: `https://rgg-roll-api.golikovbatman43.workers.dev/`
- Панель Worker: `https://dash.cloudflare.com/002dd684fa4afbc2363401150b2b8c01/workers/services/view/rgg-roll-api/production`
- D1: `rgg-roll-db`
- ID D1: `899c50ae-b445-475e-9e61-3d9535dd19a9`
- Панель D1: `https://dash.cloudflare.com/002dd684fa4afbc2363401150b2b8c01/workers/d1/databases/899c50ae-b445-475e-9e61-3d9535dd19a9/metrics`
- Привязка D1 к Worker в Production: `DB` → `rgg-roll-db` (подтверждена в панели Cloudflare).
- `TWITCH_CLIENT_ID` добавлен как переменная, `TWITCH_CLIENT_SECRET` — как зашифрованный Secret. Значения в репозитории не хранятся.
- `SITE_ORIGIN` и `TWITCH_REDIRECT_URI` добавлены в Production Worker.
- Прогресс колёс: отдельный для каждого Twitch-пользователя.
- Схема `server/migrations/0001_initial.sql` применена вручную в консоли D1 2026-12-24: 12 таблиц приложения. Справочник ролей обновлён по `server/migrations/0002_roles.sql`: `participant` заменён на `player`, добавлены описания. `server/migrations/0003_numeric_ids.sql` применена в D1 Studio транзакцией: числовой `id` стал первичным ключом каждой таблицы, все внешние ключи теперь числовые. Проверка `PRAGMA foreign_key_check` вернула 0 ошибок.
- Код `server/worker.js` развёрнут в Production Worker, активная версия `036b4a72` (предыдущая `6053c263`). Проверено: `/auth/start` переводит на Twitch. Полный OAuth-вход с аккаунтом после обновления схемы ещё не проверен.

Точка отката текущего сайта на GitHub перед настройкой сервера: `bfc8d21b972421705497c5dc80291c78697384c9` («Хотфикс для Карпа»).

## Вход через Twitch

Код Worker находится в `server/worker.js`; конфигурация D1 и публичные адреса — в `server/wrangler.toml`. Серверная часть развёрнута. Веб-кнопка пока есть только в локальных файлах: для появления на сайте нужна отдельная публикация статических файлов по команде владельца.

1. Twitch-приложение зарегистрировано с OAuth Redirect URL `https://rgg-roll-api.golikovbatman43.workers.dev/auth/callback`. Тип приложения — **Confidential** (есть серверный Worker). Регистрация бесплатная.
2. Client ID и Client Secret сохранены в Cloudflare Worker. Ключ хранится как **Secret**, его значение не выводится после сохранения. При необходимости перевыпустить ключ в [Twitch Developer Console](https://dev.twitch.tv/console/apps) и обновить Secret в Cloudflare.
3. Схема D1 и Worker развёрнуты. Миграции выполнены вручную и не записаны в историю Wrangler. Не запускайте `wrangler d1 migrations apply --remote` на этой базе до синхронизации истории: `0003_numeric_ids.sql` нельзя применять повторно.
4. Опубликовать обновлённые статические файлы сайта по отдельной команде владельца. **Godot пересобирать не нужно.** Скрипт `update-web-export.ps1` сохраняет кнопку при следующих экспортах.

После входа создаётся пользователь с ролью `viewer`. Повторный вход обновляет ник, но не роль. Паролей, email и Twitch-токенов в D1 нет. Сайт хранит собственный токен сессии только в памяти вкладки, а в D1 — его SHA-256-хеш на 12 часов. После перезагрузки страницы понадобится снова нажать вход. Это позволяет не помещать токен в `localStorage` или cookie стороннего домена.

Роли и перенос прогресса колёс на сервер ещё не подключены к интерфейсу. Текущий прогресс по-прежнему хранится в браузере.
