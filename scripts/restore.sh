#!/usr/bin/env bash
# Відновлення бази з резервної копії (B7a, D254). Запускає GitHub Actions
# (.github/workflows/restore.yml) лише вручну. Порядок дій і що робити до й після: docs/backups.md.
#
# Цільова база має бути НОВИМ проєктом Supabase зі структурою з міграцій (workflow застосовує їх
# перед цим скриптом). Скрипт:
#   1. звіряє назву проєкту з підтвердженням і відмовляється писати в базу, з якої робимо копії;
#   2. відмовляється, якщо в цільовій базі вже є входи (auth.users) чи замовлення;
#   3. завантажує копію з Backblaze B2 (обрану або найновішу в daily/) і розшифровує її;
#   4. в одній транзакції з вимкненими тригерами (журнал змін не задвоюється, кругові зовнішні
#      ключі clients і orders не заважають) очищає таблиці public, які заповнили міграції,
#      і заливає дані; при будь-якій помилці база лишається як була;
#   5. друкує кількість рядків для звірки з джерелом.
#
# Потрібні змінні: RESTORE_DATABASE_URL, RESTORE_CONFIRM (ідентифікатор цільового проєкту
# Supabase), BACKUP_AGE_PRIVATE_KEY, B2_READ_KEY_ID, B2_READ_KEY, B2_BUCKET, B2_ENDPOINT.
# Необов'язкові: RESTORE_FILE (наприклад daily/icelab-2026-12-03T1001Z.sql.gz.age; порожньо —
# найновіша щоденна копія), BACKUP_DATABASE_URL (лише щоб не відновити поверх джерела).
#
# З прапорцем --check лише звіряє цільову базу (кроки 1–2) і виходить: workflow робить це до
# міграцій, щоб не застосувати їх до чужої бази.
set -euo pipefail

check_only=false
if [ "${1:-}" = "--check" ]; then
  check_only=true
  required="RESTORE_DATABASE_URL RESTORE_CONFIRM"
else
  required="RESTORE_DATABASE_URL RESTORE_CONFIRM BACKUP_AGE_PRIVATE_KEY B2_READ_KEY_ID B2_READ_KEY B2_BUCKET B2_ENDPOINT"
fi

for name in $required; do
  if [ -z "${!name:-}" ]; then
    echo "Не задано $name (секрети GitHub Actions або поле запуску)." >&2
    exit 1
  fi
done

PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
# Дані цих таблиць у копію не потрапляють (D252): довідники НП тягне розклад, журнал службовий.
SKIPPED_TABLES="'np_cities','np_warehouses','integration_logs'"

# Ідентифікатор проєкту Supabase з рядка підключення: користувач postgres.<ref> (pooler)
# або адреса db.<ref>.supabase.co (прямий доступ).
project_ref() {
  local url="$1" ref
  ref="$(printf '%s' "$url" | sed -nE 's#^postgres(ql)?://postgres\.([a-z0-9]+)[:@].*#\2#p')"
  if [ -z "$ref" ]; then
    ref="$(printf '%s' "$url" | sed -nE 's#.*@db\.([a-z0-9]+)\.supabase\.co.*#\1#p')"
  fi
  printf '%s' "$ref"
}

target_ref="$(project_ref "$RESTORE_DATABASE_URL")"
if [ -z "$target_ref" ]; then
  echo "Не вдалося прочитати ідентифікатор проєкту з RESTORE_DATABASE_URL: потрібен рядок Session pooler із Supabase." >&2
  exit 1
fi
if [ "$RESTORE_CONFIRM" != "$target_ref" ]; then
  echo "Підтвердження не збігається з проєктом у RESTORE_DATABASE_URL. Впишіть ідентифікатор проєкту, у який відновлюємо (Project Settings → General → Project ID)." >&2
  exit 1
fi
if [ -n "${BACKUP_DATABASE_URL:-}" ] && [ "$(project_ref "$BACKUP_DATABASE_URL")" = "$target_ref" ]; then
  echo "Цільова база збігається з тією, з якої робимо копії. Відновлюємо лише в новий проєкт." >&2
  exit 1
fi

psql_target() {
  "$PG_BIN/psql" "$RESTORE_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"
}

# До міграцій таблиці orders ще немає: рахуємо її лише якщо вона є.
busy="$(psql_target -A -t -c "SELECT (SELECT count(*) FROM auth.users)
  + CASE WHEN to_regclass('public.orders') IS NULL THEN 0
         ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.orders', false, true, '')))[1]::text::bigint END")"
if [ "$busy" != "0" ]; then
  echo "У цільовій базі вже є входи чи замовлення ($busy рядків). Відновлюємо лише в порожній новий проєкт." >&2
  exit 1
fi
echo "Цільовий проєкт $target_ref порожній, підтвердження збігається."
if [ "$check_only" = true ]; then
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
umask 077

# Backblaze B2 через S3-сумісний API, ключ лише на читання.
export AWS_ACCESS_KEY_ID="$B2_READ_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$B2_READ_KEY"
export AWS_DEFAULT_REGION="$(echo "$B2_ENDPOINT" | sed -E 's#^https?://s3\.([^.]+)\..*#\1#')"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

file="${RESTORE_FILE:-}"
if [ -z "$file" ]; then
  # Помилку доступу (неправильний ключ) показуємо як є, а не як «немає копій».
  listing="$(aws s3 ls "s3://$B2_BUCKET/daily/" --endpoint-url "$B2_ENDPOINT")"
  latest="$(printf '%s\n' "$listing" | awk '{print $4}' | grep -E '^icelab-.*\.sql\.gz\.age$' | sort | tail -n 1 || true)"
  if [ -z "$latest" ]; then
    echo "У daily/ немає жодної копії." >&2
    exit 1
  fi
  file="daily/$latest"
fi
echo "Копія: $file"
aws s3 cp "s3://$B2_BUCKET/$file" "$work/backup.age" --endpoint-url "$B2_ENDPOINT" --only-show-errors

printf '%s\n' "$BACKUP_AGE_PRIVATE_KEY" > "$work/key.txt"
age --decrypt --identity "$work/key.txt" "$work/backup.age" | gunzip > "$work/dump.sql"
rm -f "$work/key.txt" "$work/backup.age"
echo "Розшифровано: $(wc -c < "$work/dump.sql" | tr -d ' ') байт SQL."

cat > "$work/restore.sql" <<SQL
SET session_replication_role = replica;
DO \$\$
DECLARE
  tables text;
BEGIN
  SELECT string_agg(format('public.%I', tablename), ', ')
    INTO tables
    FROM pg_tables
   WHERE schemaname = 'public' AND tablename NOT IN ($SKIPPED_TABLES);
  EXECUTE 'TRUNCATE ' || tables || ' CASCADE';
END
\$\$;
\i $work/dump.sql
SQL

started="$(date +%s)"
psql_target --single-transaction -f "$work/restore.sql"
echo "Дані залито за $(( $(date +%s) - started )) с."

echo "Звірка (порівняйте з базою-джерелом):"
psql_target -c "
SELECT 'auth.users' AS таблиця, count(*) AS рядків FROM auth.users
UNION ALL SELECT 'auth.identities', count(*) FROM auth.identities
UNION ALL SELECT 'profiles', count(*) FROM public.profiles
UNION ALL SELECT 'clients', count(*) FROM public.clients
UNION ALL SELECT 'orders', count(*) FROM public.orders
UNION ALL SELECT 'payments', count(*) FROM public.payments
UNION ALL SELECT 'audit_log', count(*) FROM public.audit_log
UNION ALL SELECT 'max orders.number', coalesce(max(number), 0) FROM public.orders;"
