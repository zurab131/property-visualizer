# Развёртывание в облаке (с нуля)

Версия для спринта 0. Документ дополняется на каждом спринте, когда появляется новый сервис (база, хранилище, почта, ИИ, банк).

Локальная среда не нужна: код живёт на GitHub, проверки идут в GitHub Actions, сайт собирается и публикуется на Vercel.

## Как устроен процесс

1. Каждое изменение — отдельная ветка и pull request (PR).
2. На каждый PR GitHub Actions запускает проверки: линтер, типы, форматирование, юнит-тесты, сборку, e2e-тесты в браузере. Статус виден прямо в PR (зелёная галочка или красный крестик).
3. На каждый PR Vercel публикует **превью-ссылку** — можно открыть изменения с телефона до слияния.
4. После слияния PR в `main` Vercel автоматически обновляет **staging** — постоянную ссылку для проверки.
5. Production появится к коммерческому запуску (отдельный проект или домен на Vercel Pro).

## Шаг 1. Vercel (хостинг) — один раз, ~5 минут

1. Откройте https://vercel.com/signup и выберите **Continue with GitHub** (войти через ваш аккаунт GitHub `zurab131`).
2. Тариф — **Hobby** (бесплатный). Он подходит на время разработки; к коммерческому запуску перейдём на Pro (20 $/мес).
3. На главной странице Vercel нажмите **Add New… → Project**.
4. В списке репозиториев найдите `property-visualizer` и нажмите **Import**. Если репозитория нет в списке — нажмите **Adjust GitHub App Permissions** и дайте Vercel доступ к нему.
5. Настройки оставьте по умолчанию: Vercel сам определит Next.js и pnpm. Переменные окружения — см. шаг 3 (с спринта 1 нужна база данных).
6. Нажмите **Deploy**. Через 1–2 минуты появится ссылка вида `https://property-visualizer-xxxx.vercel.app` — это и есть staging.
7. Пришлите мне эту ссылку — я впишу её в README.

Регион серверных функций — Франкфурт (`fra1`), задан в `vercel.json`.

Дальше Vercel работает сам: превью на каждый PR, обновление staging после слияния в `main`.

## Шаг 2. Что проверить на staging (спринт 0, дизайн Ma)

- `/` — автоматически открывается на языке браузера (ka / ru / en, для остальных языков — английский).
- `/ru` — главная: лендинг в стиле Ma, кнопка «Попробовать бесплатно» ведёт на регистрацию.
- Переключатель языка вверху справа меняет язык и остаётся на той же странице.
- Слайдер «до / после» тянется пальцем на телефоне.
- `/api/health` отвечает `{"status":"ok"}`.

## Шаг 3. База данных Neon (спринт 1) — ~10 минут, бесплатно

С спринта 1 приложению нужна база данных. Без неё staging соберётся с ошибкой.

1. Откройте https://neon.tech и войдите через GitHub.
2. **Create project**: имя `property-visualizer`, Postgres 16 или новее, регион **AWS Europe Central 1 (Frankfurt)**. Тариф Free.
3. На странице проекта нажмите **Connect**, включите **Pooled connection** и скопируйте строку вида `postgresql://…@…-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`. Строку никому не пересылайте — только в Vercel.
4. В Vercel: проект → **Settings → Environment Variables**. Добавьте (для Production и Preview):

| Переменная | Значение |
|---|---|
| `DATABASE_URL` | строка из Neon |
| `BETTER_AUTH_SECRET` | случайная строка: https://generate-secret.vercel.app/32 или `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | ссылка staging, например `https://property-visualizer-xxxx.vercel.app` |
| `MAIL_PROVIDER` | `outbox` (пока нет домена) |
| `ALLOW_MAIL_OUTBOX_VIEW` | `1` (только для staging, пока нет домена) |
| `DEPLOYMENT_REGION` | `global` |

5. **Deployments → … → Redeploy.** Таблицы в базе создадутся сами при сборке (`prisma migrate deploy`).

**Почта до покупки домена.** Письма (подтверждение email, сброс пароля, приглашения) не уходят на почту, а сохраняются в базе. Чтобы открыть письмо на staging: `https://<staging>/api/dev/mail?to=ваш@email` — в ответе будет ссылка. Это временно: после подключения домена переключим на Resend (`MAIL_PROVIDER=resend`, `RESEND_API_KEY`, `MAIL_FROM`) и уберём `ALLOW_MAIL_OUTBOX_VIEW`.

**Вход через Google (по желанию).** https://console.cloud.google.com → APIs & Services → Credentials → Create OAuth client ID → Web application. Authorized redirect URI: `https://<staging>/api/auth/callback/google`. Полученные Client ID и Secret — в Vercel как `GOOGLE_CLIENT_ID` и `GOOGLE_CLIENT_SECRET`. Без них кнопка Google просто не показывается.

## Шаг 4. Что проверить на staging (спринт 1)

- `/ru/sign-up` — регистрация (без галочки согласия не пускает), письмо через `/api/dev/mail?to=…`, ссылка подтверждает почту и открывает кабинет.
- Кабинет `/ru/app`: создать организацию → добавить проект.
- «Команда»: пригласить второй email с ролью «Наблюдатель»; открыть ссылку приглашения в другом браузере, зарегистрироваться, принять — проект виден, кнопки «Добавить проект» нет.
- «Аккаунт»: скачать свои данные (JSON), удалить аккаунт.
- `/ru/legal/subprocessors` — список субпроцессоров.

## Шаг 5. Хранилище файлов Cloudflare R2 (спринт 2) — ~15 минут

Без этого шага на staging не будет работать загрузка фото (у Vercel нет постоянного диска).
В пределах бесплатного объёма (10 ГБ, миллионы операций) платить не нужно, но Cloudflare может попросить привязать карту, чтобы включить R2. Если попросит — напишите мне, прежде чем привязывать.

1. Зарегистрируйтесь на https://dash.cloudflare.com/sign-up (бесплатный тариф).
2. В меню слева: **R2 Object Storage → Create bucket**. Имя: `property-visualizer-staging`. Location: **Automatic**, подсказка расположения (location hint) — **Western Europe (WEUR)** или **EU jurisdiction**.
3. В бакете: **Settings → CORS policy → Add CORS policy**, вставьте (вместо адреса — ваша ссылка staging):
   ```json
   [{"AllowedOrigins":["https://property-visualizer-xxxx.vercel.app"],"AllowedMethods":["PUT","GET"],"AllowedHeaders":["Content-Type"],"MaxAgeSeconds":3600}]
   ```
4. **R2 → Manage API tokens → Create API token**: права **Object Read & Write**, только этот бакет. Сохраните Access Key ID и Secret Access Key — они показываются один раз. Никому их не пересылайте.
5. В Vercel → Settings → Environment Variables добавьте:

| Переменная | Значение |
|---|---|
| `STORAGE_PROVIDER` | `s3` |
| `S3_ENDPOINT` | `https://<Account ID>.r2.cloudflarestorage.com` (Account ID — на главной странице R2) |
| `S3_BUCKET` | `property-visualizer-staging` |
| `S3_ACCESS_KEY_ID` | из шага 4 |
| `S3_SECRET_ACCESS_KEY` | из шага 4 |

6. **Redeploy.**

## Шаг 6. Что проверить на staging (спринт 2)

- Кабинет → создать проект «Жилой комплекс» → добавить корпус, этажи (например, 1–9), квартиры на этаже.
- Открыть квартиру → добавить комнаты → загрузить 3–4 фото и план (перетащить или «Выбрать фото»). Через несколько секунд появятся превью.
- С телефона: кнопка «Сфотографировать» открывает камеру; фото с iPhone (HEIC) превращаются в обычные JPEG.
- Фото с геолокацией: под снимком надпись «Геолокация удалена из копий для показа».
- Файл, переименованный в `.jpg`, но не являющийся фото, — отклоняется.
- Проект «Одна квартира» открывается сразу в рабочем пространстве.

## Шаг 7. Кредиты и генерация (спринт 3) — настроек не требует

В Vercel → Settings → Environment Variables можно (не обязательно) добавить:
- `ADMIN_EMAIL` — ваша почта: сюда придёт письмо, если суточный лимит расходов на ИИ исчерпан;
- `AI_DAILY_LIMIT_USD` — лимит в долларах в сутки (по умолчанию 5);
- `WELCOME_CREDITS` — сколько кредитов получает новая организация (по умолчанию 30).

Что проверить: в шапке виден баланс «30 кр.» → открыть квартиру → выбрать фото → «Варианты дизайна» → выбрать стиль и число вариантов (цена на кнопке меняется) → «Создать». Через пару секунд появятся варианты (пока имитация с подписью PREVIEW), баланс уменьшится. Страница «Кредиты» показывает баланс, цены и историю операций.

## Шаг 8. Воркер на Railway (по желанию, бесплатно в пределах $5 в месяц)

Без воркера всё работает (режим `inline`). Воркер нужен для повторов, расписаний и тяжёлых задач в следующих спринтах.
1. railway.com → войти через GitHub → New Project → Deploy from GitHub repo → `property-visualizer`, регион — EU West (Amsterdam).
2. Settings → Start Command: `pnpm worker`.
3. Variables: `DATABASE_URL` (та же строка Neon, что в Vercel), `BETTER_AUTH_SECRET` (тот же), `STORAGE_PROVIDER=s3` и все `S3_*` (те же, что в Vercel), `JOB_RUNNER=queue`, `ADMIN_EMAIL`.
4. В Vercel добавить `JOB_RUNNER=queue` и сделать Redeploy.

## Будущие сервисы (появятся в своих спринтах)

| Спринт | Сервис | Что сделать владельцу |
|---|---|---|
| 1 | Домен | купить домен, инструкция по подключению к Vercel и почте |
| 1 | Resend (почта) | после покупки домена: аккаунт, подтверждение домена (DNS-записи), ключ в Vercel |
| 3 | Railway (воркер) | по желанию: бесплатный план ($5 использования в месяц), см. шаг 8 |
| 4 | fal.ai / Google AI | ключи ИИ — только после согласования бюджета |
| 8 | Paddle (международная оплата) | sandbox-аккаунт (бесплатно, можно заранее); боевой аккаунт — на ИП/юрлицо, проверка сайта (цены, условия, политика возвратов) |
| 8 | Bank of Georgia | мерчант-аккаунт на ИП/юрлицо, тестовые ключи |

Ключи и пароли никогда не пишутся в код и в чат: только в настройках Vercel / Railway (Environment Variables). Полный список переменных — в `.env.example`.

## Для разработчика

```bash
pnpm install
pnpm dev            # http://localhost:3000
cp .env.example .env   # DATABASE_URL, BETTER_AUTH_SECRET
pnpm db:migrate        # apply migrations to the local database
pnpm check          # lint + typecheck + format + unit tests (+ integration with TEST_DATABASE_URL)
pnpm build && pnpm test:e2e
```

Требования: Node.js 22+, pnpm 10.
