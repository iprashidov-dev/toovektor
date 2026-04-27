# Worker Bot

Простой Telegram-бот для учета объемов фасадных работ.

## Запуск

1. Установить зависимости:

```bash
npm install
```

2. Указать токен:

```bash
export TELEGRAM_BOT_TOKEN="ВАШ_ТОКЕН"
```

3. Запустить:

```bash
npm start
```

## Команды

- `/add` - добавить запись (выбор сотрудников, вид работ, квадратура)
- `/day` - отчет за сегодня
- `/month` - отчет за текущий месяц
- `/list` - показать ФИО и виды работ

## Где сохраняются данные

- Все записи: `data.json`
- Отчеты CSV:
  - `reports/YYYY-MM-DD.csv` (за день)
  - `reports/YYYY-MM.csv` (за месяц)

## Google Sheets (опционально)

Бот может дублировать записи в Google-таблицу.

Нужно задать 3 переменные:

```bash
export GOOGLE_SERVICE_ACCOUNT_EMAIL="service-account@project.iam.gserviceaccount.com"
export GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
export GOOGLE_SHEET_ID="ID_ТАБЛИЦЫ_ИЗ_URL"
```

Дополнительно:
- Создай сервисный аккаунт в Google Cloud
- Включи Google Sheets API
- Дай сервисному аккаунту доступ на редактирование таблицы (Share)
- В таблице используй лист `Лист1` (или поменяй в коде range)

## Деплой на Render (автономно 24/7)

Важно: для Telegram-бота нужен тип сервиса `Background Worker`, а не Web Service.

1. Залей проект в GitHub.
2. На Render выбери **New + -> Blueprint** и укажи репозиторий.
3. Render прочитает `render.yaml` и создаст воркер `worker-bot`.
4. В Render задай переменные окружения:
   - `TELEGRAM_BOT_TOKEN` (обязательно)
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` (если нужна таблица)
   - `GOOGLE_PRIVATE_KEY` (если нужна таблица)
   - `GOOGLE_SHEET_ID` (если нужна таблица)
5. Запусти Deploy.

После успешного деплоя бот работает независимо от вашего компьютера (даже когда ноутбук выключен или спит).
