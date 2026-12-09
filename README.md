# Марк — Telegram-бот (бесплатный вариант Cloudflare)

Этот вариант работает через Cloudflare Workers и Telegram webhook, без постоянно работающего сервера.

## Что потребуется

- Бесплатный аккаунт Cloudflare.
- Telegram bot token от @BotFather.
- OpenRouter API key. Для модели используется автоматический выбор бесплатной модели OpenRouter (`openrouter/free`).

**Ограничения:** бесплатные модели OpenRouter ограничены примерно 50 запросами в день (лимит зависит от аккаунта и может меняться). Бесплатный тариф Cloudflare Workers включает до 100 000 запросов в день. Это не безлимитный ИИ и доступность бесплатных моделей не гарантируется. В коде также включена пауза 5 минут между запросами к ИИ, чтобы экономить бесплатный лимит. Не добавляйте платёжные данные и не покупайте кредиты ради этого проекта.

## Файлы

- `worker.js` — код Cloudflare Worker.
- `bot.py` — прежняя версия для Python-хостинга; для Cloudflare она не нужна.

## Настройка Cloudflare

1. Создайте Worker и вставьте содержимое `worker.js`.
2. В Worker → Settings → Variables and Secrets добавьте секреты:
   - `TELEGRAM_BOT_TOKEN` — новый токен от @BotFather.
   - `TELEGRAM_WEBHOOK_SECRET` — случайная строка из латинских букв и цифр (1–64 символа).
   - `SETUP_SECRET` — другая случайная длинная строка.
   - `OPENROUTER_API_KEY` — ключ OpenRouter.
   - `ALLOWED_TELEGRAM_USER_ID` — ваш числовой Telegram ID.
3. Создайте KV namespace, например `MARK_MEMORY`, и привяжите его к Worker с переменной `MARK_MEMORY`.
4. Deploy.
5. Один раз отправьте POST-запрос на `https://АДРЕС-ВАШЕГО-WORKER/setup` с заголовком `Authorization: Bearer ВАШ_SETUP_SECRET`. Это установит webhook Telegram. Не публикуйте URL с секретами и сам секрет.
6. Откройте бота в Telegram и отправьте `/start`.

## Команды

- `/start` — начать общение.
- `/forget` — очистить сохранённую историю.

История сохраняется в Cloudflare KV. Бот отвечает только Telegram-пользователю с указанным `ALLOWED_TELEGRAM_USER_ID`.

## Безопасность

Никогда не публикуйте токены и API-ключи в GitHub, скриншотах или чатах. Старый Telegram-токен, который ранее попал в переписку, нужно отозвать через @BotFather и использовать только новый токен в секретах Cloudflare.
