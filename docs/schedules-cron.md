# Розклад повторюваних замовлень (Supabase Cron)

Графіки «Повторювати щотижня» (рішення D292) тримають замовлення створеними на місяць наперед. Увімкнення повтору, зміна днів і відновлення після паузи створюють їх одразу; нічний розклад лише додає наступні дати. Без нього горизонт не зсувається.

Вмикаємо так само, як інші розклади ([intake-cron.md](intake-cron.md)): із секретом `cron_secret` у Vault і `CRON_SECRET` у Vercel, після того як міграцію `0042` застосовано й нова версія задеплоєна.

## Увімкнути (SQL Editor у Supabase)

```sql
-- Щоночі о 00:15 UTC (02:15 або 03:15 за Києвом).
select cron.schedule(
  'order-schedules',
  '15 0 * * *',
  $$
  select net.http_post(
    url := 'https://icelab-crm.vercel.app/api/cron/schedules',
    headers := jsonb_build_object(
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 60000
  );
  $$
);
```

Відповідь адреси: `{"schedules": …, "created": …, "failed": …}`. `failed` означає, що якомусь графіку замовлення не створилися (наприклад, немає ціни на дату чи клієнта видалено): причина в журналі помилок. Решта графіків при цьому працює. Повторний виклик нічого не дублює.

Вимкнути: `select cron.unschedule('order-schedules');`
