# Як створити `icelab-staging`: покроково

Детальна інструкція до етапів 2 і 4 [плану запуску](prod-setup.md). Біля кожного кроку сказано, хто його робить: **Ти**, **Я** (Claude) чи **Роман**.

Паролі, ключі й токени нікуди не надсилай: ні в чат, ні в документи, ні скриншотом. Вони живуть лише в менеджері паролів і там, куди їх вписано за цією інструкцією.

## Що вийде

- Нова база `icelab-staging` з грудневими даними з таблиць.
- Адреса `https://icelab-crm.vercel.app` працює з цією базою, і Роман тестує на ній.
- Локальна розробка й прев'ю PR лишаються на `icelab-dev`.
- Нічні копії лишаються на dev: на staging дані завжди можна завантажити з таблиць заново.

## Порядок

| Крок | Хто | Що |
|---|---|---|
| 1 | Ти | Проєкт Supabase |
| 2 | Ти | Файл `.env.staging.local` |
| 3 | Я, після твого «так» | Таблиці бази й довідники |
| 4 | Ти | Вхід: Google Cloud і Supabase Auth |
| 5 | Ти | Акаунти власників |
| 6 | Я, після твого «так» | Імпорт грудневих даних |
| 7 | Ти | Перемкнути Vercel Production на staging |
| 8 | Я | Перевірка |
| 9 | Ти й Роман, окремим днем | Telegram-бот |

У плані перемикання Vercel стоїть раніше за імпорт. Імпорт іде з твого Mac прямо в базу й від Vercel не залежить, тому спершу наповнюємо базу, а тоді перемикаємо: сайт не стоятиме порожнім.

## Що куди кладемо

| Місце | Що там | Для чого |
|---|---|---|
| Менеджер паролів | Усі паролі, ключі, токени | Єдина копія «на пам'ять» |
| `.env.staging.local` на Mac | 5 змінних | Мої скрипти: міграції, довідники, імпорт, акаунти |
| Vercel, Environment Variables, **Production** | Змінні сайту | Сам сайт |
| Supabase staging, Authentication | Google Client ID і Client Secret, адреси повернення | Вхід через Google |
| Supabase staging, Vault | `cron_secret` | Розклад бота (крок 9) |

GitHub (секрети резервних копій) не чіпаємо.

## Усі змінні

| Змінна | Що це | Де взяти | `.env.staging.local` | Vercel Production |
|---|---|---|---|---|
| `APP_ENV` | Назва середовища | Слово `staging` | так | `staging` |
| `DATABASE_URL` | Підключення до бази, з паролем | Supabase staging, **Connect**, Connection Method | **Session pooler**, порт 5432 | **Transaction pooler**, порт 6543 |
| `NEXT_PUBLIC_SUPABASE_URL` | Адреса проєкту | `https://<Project ID>.supabase.co`; Project ID: Project Settings, General | так | так |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Публічний ключ, `sb_publishable_…` | Project Settings, API Keys | так | так |
| `SUPABASE_SECRET_KEY` | Секретний ключ, `sb_secret_…` | Там само | так | так, Sensitive |
| `CRON_SECRET` | Пароль для запитів за розкладом | Згенерувати (команда нижче) | ні | новий, Sensitive |
| `TELEGRAM_BOT_TOKEN` | Токен бота | BotFather | ні | крок 9, Sensitive |
| `TELEGRAM_WEBHOOK_SECRET` | Підпис запитів від Telegram | Згенерувати | ні | крок 9, Sensitive |
| `ANTHROPIC_API_KEY` | Ключ Claude для розбору заявок, `sk-ant-…` | Акаунт Романа в Anthropic | ні | крок 9, Sensitive |
| `NOVA_POSHTA_API_KEY` | Накладні Нової Пошти | не потрібен | ні | **не має бути** |
| `MONOPAY_API_KEY` | Виписка monobank | не потрібен | ні | **не має бути** |
| `IBANOPLATA_API_KEY` | Посилання на оплату | не потрібен | ні | **не має бути** |
| `LEAD_SITE_SECRET` | Заявки з сайту | не потрібен | ні | **не має бути** |
| `B2_READ_KEY_ID`, `B2_READ_KEY` | Перевірка свіжості копій | Backblaze | ні | не чіпати: без розкладу нагадувань не використовуються |

`NODE_ENV` і `NEXT_RUNTIME` ставить сам Next.js. `ENV_FILE` не пишуть у файли: це приставка перед командою, яка каже, звідки брати змінні.

Випадковий рядок для `CRON_SECRET` і `TELEGRAM_WEBHOOK_SECRET` (запусти двічі: це два різні значення, обидва одразу в менеджер паролів):

```bash
openssl rand -hex 32
```

## Крок 1. Проєкт Supabase (Ти)

1. Зайди на supabase.com, відкрий організацію Романа.
2. Перевір, що тимчасовий проєкт `icelab-restore-test` видалено: безкоштовний план дає лише два активні проєкти, а `icelab-dev` уже займає один.
3. **New project**.
4. Name: `icelab-staging`.
5. Database Password: згенеруй **лише з літер і цифр** (спецсимволи в `DATABASE_URL` довелося б кодувати). Одразу збережи в менеджер паролів.
6. Region: **Central EU (Frankfurt)**. План: **Free**.
7. **Create new project** і зачекай 1–2 хвилини.

## Крок 2. Файл `.env.staging.local` (Ти)

Створи порожній файл у папці проєкту:

```bash
touch .env.staging.local
```

Відкрий його у своєму редакторі й встав:

```
APP_ENV=staging
DATABASE_URL=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
```

Заповни після знака `=`, без лапок і пробілів:

1. `DATABASE_URL`: угорі проєкту кнопка **Connect**, Connection Method **Session pooler**, скопіюй рядок. Він виглядає як `postgresql://postgres.<Project ID>:[YOUR-PASSWORD]@…pooler.supabase.com:5432/postgres`. Заміни `[YOUR-PASSWORD]` разом із дужками на пароль із кроку 1.
2. `NEXT_PUBLIC_SUPABASE_URL`: Project Settings, General, скопіюй **Project ID** і підстав у `https://<Project ID>.supabase.co`.
3. Два ключі: Project Settings, **API Keys**. Publishable key і Secret key (щоб побачити secret, натисни Reveal). Не переплутай їх місцями.

Перевір. Команда не показує значень, її вивід можна переслати:

```bash
ENV_FILE=.env.staging.local npm run env:check
```

Має бути чотири `✓` і «Усе гаразд». У тексті помилки скрипт пише `.env.local`, хоча перевіряє файл із `ENV_FILE`.

Файл не потрапляє в git. Я його не відкриваю: команди читають його самі.

## Крок 3. Таблиці бази й довідники (Я, після твого «так»)

```bash
ENV_FILE=.env.staging.local npm run db:migrate
```

```bash
ENV_FILE=.env.staging.local npm run db:seed
```

```bash
ENV_FILE=.env.staging.local npm run db:smoke
```

Запускати з гілки `feat/migrate-sheets-import` або з `main` після злиття PR 2: там міграція `0040`.

## Крок 4. Вхід через Google (Ти)

Потрібні дві вкладки: Supabase і Google Cloud. Назви кнопок можуть трохи відрізнятися.

### 4.1 Supabase: скопіювати адресу повернення

1. Відкрий https://supabase.com/dashboard/project/_/auth/providers?provider=Google і обери проєкт `icelab-staging`. Те саме з меню проєкту: **Authentication**, **Sign In / Providers**, **Google**.
2. У панелі Google скопіюй **Callback URL**: `https://<Project ID>.supabase.co/auth/v1/callback`. Вкладку не закривай.

### 4.2 Google Cloud: створити клієнта

1. Відкрий https://console.cloud.google.com/auth/clients.
2. Угорі зліва перевір проєкт Google Cloud: у списку Clients має бути клієнт CRM, що вже працює з dev. Якщо його немає, обраний не той проєкт чи акаунт.
3. **Create client**.
4. **Application type:** Web application. **Name:** `IceLab CRM staging`.
5. **Authorized JavaScript origins**, Add URI: `https://icelab-crm.vercel.app` (без `/` в кінці).
6. **Authorized redirect URIs**, Add URI: адреса з 4.1.
7. **Create**.
8. У вікні, що відкриється, одразу скопіюй **Client ID** і **Client secret** у менеджер паролів. Пізніше секрет можуть уже не показати, тоді в клієнті створюють новий.

Розділи Branding, Audience і Data Access не чіпай: вони спільні з dev. Лише якщо в **Audience** стоїть статус Testing, перевір, що Gmail Романа і твоя є в **Test users**.

### 4.3 Supabase: увімкнути Google

У вкладці з 4.1:

1. Увімкни **Enable Sign in with Google**.
2. **Client IDs:** Client ID з 4.2.
3. **Client Secret:** секрет з 4.2.
4. Інші перемикачі не чіпай, натисни **Save**.

### 4.4 Supabase: вимкнути самореєстрацію

1. **Authentication**, **Sign In / Providers**, блок **User Signups**.
2. Вимкни **Allow new users to sign up**, **Save changes**.

### 4.5 Supabase: адреси сайту

1. **Authentication**, **URL Configuration**.
2. **Site URL:** `https://icelab-crm.vercel.app` замість `http://localhost:3000`, збережи.
3. **Redirect URLs**, **Add URL**: `https://icelab-crm.vercel.app/**`, збережи. Інших адрес не додавай.

Перевірити вхід можна лише після кроку 7: до того сайт працює з dev. Rate Limits не змінюй.

## Крок 5. Акаунти власників (Ти, після кроку 3)

Роман, та сама Gmail, з якою він входить на dev (підстав замість `<Gmail Романа>`, без кутових дужок):

```bash
ENV_FILE=.env.staging.local npm run user:create -- --email=<Gmail Романа> --name="Роман Ярмола" --role=owner --no-password --yes
```

Твій власний акаунт власника, щоб перевіряти екрани (підстав свою Gmail):

```bash
ENV_FILE=.env.staging.local npm run user:create -- --email=<твоя Gmail> --name="Ольга" --role=owner --no-password --yes
```

Паролів немає: вхід лише через Google. Інші ролі створюємо тільки на прохання Романа.

## Крок 6. Імпорт грудневих даних (Я, після твого «так»)

Я заново вивантажую таблиці, запускаю перевірку без запису й показую кількості. Після твого «так»:

```bash
ENV_FILE=.env.staging.local npm run migrate:sheets -- --rehearsal --since=2026-12-01
```

## Крок 7. Перемкнути Vercel (Ти)

Перед цим попередь усіх, хто тестує на `https://icelab-crm.vercel.app`: їхні дані лишаються на dev, тут їх не буде.

Заходь у Vercel акаунтом, який бачить команду Романа. Далі проєкт **icelab-crm**, **Settings**, **Environment Variables**.

### 7.1 Як змінити змінну тільки для Production

Preview і Development мають лишитися на dev.

- **Змінна вже є і позначена лише Production:** `⋯`, Edit, нове значення, Save.
- **Змінна спільна (Production і Preview):** `⋯`, Edit, зніми позначку Production, Save. Потім **Add**: та сама назва, значення staging, позначено **лише Production**, Save.
- **Змінної немає:** **Add**, позначено лише Production.

Для секретів увімкни **Sensitive**.

### 7.2 Що зробити

| Змінна | Дія в Production |
|---|---|
| `APP_ENV` | `staging` |
| `DATABASE_URL` | Supabase staging, Connect, **Transaction pooler** (6543), з паролем |
| `NEXT_PUBLIC_SUPABASE_URL` | Як у `.env.staging.local` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Як у `.env.staging.local` |
| `SUPABASE_SECRET_KEY` | Як у `.env.staging.local`, Sensitive |
| `CRON_SECRET` | Новий випадковий рядок, Sensitive. Тоді розклади, якщо такі є в базі dev, не зможуть запускати щось на staging |
| `NOVA_POSHTA_API_KEY`, `MONOPAY_API_KEY`, `IBANOPLATA_API_KEY`, `LEAD_SITE_SECRET` | Якщо є, зняти позначку Production. Інакше під час тесту можна створити справжню накладну чи платіж |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Якщо є, зняти позначку Production: це бот dev. Значення нового бота додамо в кроці 9 |

### 7.3 Redeploy

Vercel не застосовує нові змінні до вже зібраного сайту. **Deployments**, найновіший з позначкою Production, `⋯`, **Redeploy**, зніми **Use existing Build Cache**, Redeploy. Дочекайся Ready.

## Крок 8. Перевірка (Я)

- `https://icelab-crm.vercel.app/api/health` показує `"status":"ok"` і `"env":"staging"`.
- Прев'ю PR показує `"env":"dev"`.
- Власник входить через Google, дані з імпорту на місці.
- Сторонній Gmail не потрапляє в систему.

## Крок 9. Telegram-бот (після імпорту: бот шукає клієнта за кодом)

### 9.1 Новий бот (Ти)

1. У Telegram напиши `@BotFather` команду `/newbot`, дай назву й ім'я, що закінчується на `bot`.
2. Токен збережи в менеджер паролів.
3. `/setprivacy`, обери бота, **Disable**. Зроби це **до** того, як бота додадуть у групу, інакше він не бачитиме повідомлень (тоді його треба прибрати й додати знову).

### 9.2 Змінні (Роман, потім Ти)

1. Роман дає ключ Claude зі свого акаунта (передати захищено, не в загальний чат).
2. Vercel, лише Production, Sensitive: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (новий випадковий рядок), `ANTHROPIC_API_KEY`.
3. Redeploy, як у 7.3.

### 9.3 Підключення в CRM (власник)

Екран **Прийом заявок** (`https://icelab-crm.vercel.app/intake`):

1. **Перевірити з'єднання**: має назвати бота.
2. **Підключити бота до цієї адреси**. Команду `setWebhook` вручну виконувати не треба.
3. Роман додає бота в групу «Замовлення».
4. У блоці «Підключення користувачів» біля свого імені **Створити код**, надіслати боту в особисті `/start КОД`.
5. У блоці «Група й топіки» **Визначити топік** для «Київ» і написати будь-що в цьому топіку. Те саме для «Львів».

### 9.4 Менеджери (Ти)

Для кожного, хто пише заявки в групі:

```bash
ENV_FILE=.env.staging.local npm run user:create -- --email=<Gmail менеджера> --name="<Ім'я>" --role=manager --no-password --yes
```

Потім **Створити код** біля кожного, менеджер надсилає боту `/start КОД`. Скажи їм: це перевірка, таблиці ведуть як завжди.

### 9.5 Запасний розклад (Ти)

Якщо розбір заявки не встиг, розклад добирає її щохвилини.

1. Supabase staging, **Database**, **Extensions**: увімкни `pg_cron` і `pg_net`.
2. **SQL Editor**: поклади в Vault той самий рядок, що в `CRON_SECRET` у Vercel (заміни `ЗНАЧЕННЯ`):

```sql
select vault.create_secret('ЗНАЧЕННЯ', 'cron_secret');
```

3. Там само виконай перший запит з [intake-cron.md](intake-cron.md) (`intake-retry`).

**Розклад `daily-report` не вмикай:** він надсилає в топік «Київ» справжньої групи список замовлень на завтра. Розклади Нової Пошти, monobank і нагадувань теж не вмикаємо.

## Якщо щось пішло не так

| Що бачиш | Причина і що робити |
|---|---|
| `env:check` показує `✗` | Порожнє значення або переплутані ключі |
| «вказують на різні проєкти Supabase» | `DATABASE_URL` і `NEXT_PUBLIC_SUPABASE_URL` з різних проєктів |
| `password authentication failed` | Не той пароль, лишилися дужки `[ ]` або в паролі спецсимволи. Пароль можна скинути кнопкою Reset database password у налаштуваннях бази |
| `/api/health` показує `"status":"error"` | Не та `DATABASE_URL` у Vercel. Імена проблемних змінних видно в Vercel, Logs |
| `/api/health` показує `"env":"dev"` | `APP_ENV` не задано для Production або не було Redeploy |
| Google: `redirect_uri_mismatch` | Адреса в Google Cloud (4.1) не збігається з Project ID staging |
| Після Google знову сторінка входу без повідомлення | Немає `https://icelab-crm.vercel.app/**` у Redirect URLs |
| Google пускає, а CRM ні | Для цієї Gmail не створено акаунт на staging (крок 5) |
| Розклад бота отримує 401 | `cron_secret` у Vault не збігається з `CRON_SECRET` у Vercel |

## Як повернути сайт на dev

У Vercel для Production знову постав значення `icelab-dev`: `APP_ENV=dev`, `DATABASE_URL` (Supabase `icelab-dev`, Connect, Transaction pooler), адресу й обидва ключі (є в `.env.local`). Зроби Redeploy. База staging при цьому не змінюється.
