/**
 * Ідентифікатор проєкту Supabase (Project ID) з адрес, які ми зберігаємо у змінних.
 * Потрібен, щоб не переплутати бази: dev, staging і prod це різні проєкти з різними ідентифікаторами.
 */

const REF = "[a-z0-9]+";

/**
 * З рядка підключення до Postgres: користувач `postgres.<ref>` (Session і Transaction pooler)
 * або адреса `db.<ref>.supabase.co` (прямий доступ). Для будь-якого іншого рядка (наприклад,
 * локальний Postgres) повертає `undefined`.
 */
export function projectRefFromDatabaseUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const byUser = new RegExp(`^postgres\\.(${REF})$`).exec(decodeURIComponent(parsed.username));
  if (byUser) return byUser[1];
  const byHost = new RegExp(`^db\\.(${REF})\\.supabase\\.co$`).exec(parsed.hostname);
  return byHost?.[1];
}

/** З адреси проєкту `https://<ref>.supabase.co` (змінна NEXT_PUBLIC_SUPABASE_URL). */
export function projectRefFromSupabaseUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  return new RegExp(`^(${REF})\\.supabase\\.co$`).exec(parsed.hostname)?.[1];
}

/**
 * Чи вказують рядок підключення до бази і адреса Supabase на різні проєкти. Так буває, коли в одній
 * команді змішано значення двох середовищ: тоді вхід (Auth) створюється в одному проєкті, а профіль
 * у базі іншого. Якщо хоч одну адресу не вдалося прочитати, вважаємо, що розбіжності немає.
 */
export function projectRefsMismatch(env: {
  DATABASE_URL?: string | undefined;
  NEXT_PUBLIC_SUPABASE_URL?: string | undefined;
}): boolean {
  const fromDb = projectRefFromDatabaseUrl(env.DATABASE_URL);
  const fromApi = projectRefFromSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  return fromDb !== undefined && fromApi !== undefined && fromDb !== fromApi;
}
