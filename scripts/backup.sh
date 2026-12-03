#!/usr/bin/env bash
# Резервна копія бази (B7a, D250–D253). Запускає GitHub Actions (.github/workflows/backup.yml)
# щоночі й вручну. Лише дані: структура таблиць лежить у drizzle/ і відновлюється міграціями.
#
# Дамп одним знімком: усі таблиці public (крім даних довідників Нової Пошти й журналу викликів:
# їх розклад наповнює заново) і auth.users, auth.identities (входи працівників після відновлення).
# Далі gzip і шифрування age публічним ключем: приватного ключа тут немає.
# Файл кладемо в daily/, а 1-го числа ще й у monthly/; старі видаляють правила бакета.
#
# Потрібні змінні: BACKUP_DATABASE_URL, BACKUP_AGE_PUBLIC_KEY, B2_WRITE_KEY_ID, B2_WRITE_KEY,
# B2_BUCKET, B2_ENDPOINT (наприклад https://s3.eu-central-003.backblazeb2.com).
set -euo pipefail

for name in BACKUP_DATABASE_URL BACKUP_AGE_PUBLIC_KEY B2_WRITE_KEY_ID B2_WRITE_KEY B2_BUCKET B2_ENDPOINT; do
  if [ -z "${!name:-}" ]; then
    echo "Не задано змінну $name (секрети GitHub Actions)." >&2
    exit 1
  fi
done

PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
# Менший файл означає, що дамп майже порожній: краще впасти й отримати лист від GitHub.
MIN_BYTES="${BACKUP_MIN_BYTES:-10000}"

stamp="$(date -u +%Y-%m-%dT%H%MZ)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
file="icelab-${stamp}.sql.gz.age"

"$PG_BIN/pg_dump" "$BACKUP_DATABASE_URL" \
  --data-only --no-owner --no-privileges \
  --table='public.*' --table=auth.users --table=auth.identities \
  --exclude-table-data=public.np_cities \
  --exclude-table-data=public.np_warehouses \
  --exclude-table-data=public.integration_logs \
  | gzip -9 \
  | age --encrypt --recipient "$BACKUP_AGE_PUBLIC_KEY" > "$work/$file"

size="$(wc -c < "$work/$file" | tr -d ' ')"
echo "Копія $file: $size байт."
if [ "$size" -lt "$MIN_BYTES" ]; then
  echo "Копія менша за $MIN_BYTES байт: дамп, імовірно, порожній. Перевірте підключення до бази." >&2
  exit 1
fi

# Backblaze B2 через S3-сумісний API. Регіон береться з адреси (s3.<регіон>.backblazeb2.com).
# Нові версії AWS CLI додають контрольні суми, яких B2 не приймає: вмикаємо їх лише за потреби.
export AWS_ACCESS_KEY_ID="$B2_WRITE_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$B2_WRITE_KEY"
export AWS_DEFAULT_REGION="$(echo "$B2_ENDPOINT" | sed -E 's#^https?://s3\.([^.]+)\..*#\1#')"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

upload() {
  aws s3 cp "$work/$file" "s3://$B2_BUCKET/$1/$file" --endpoint-url "$B2_ENDPOINT" --only-show-errors
  echo "Завантажено: $1/$file"
}
upload daily
if [ "$(date -u +%d)" = "01" ]; then
  upload monthly
fi
