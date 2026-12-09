import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { projectRefsMismatch } from "../src/db/project-ref";

/** Файл за замовчуванням: локальна розробка (`icelab-dev`). */
export const DEFAULT_ENV_FILE = ".env.local";

/**
 * Змінні, які визначають, з якою базою і яким Auth працюємо. Коли файл задано явно (`ENV_FILE`),
 * їхні значення з оболонки відкидаються: інакше забута змінна з іншого середовища тихо
 * підмінила б значення з файлу.
 */
const OWN_KEYS = [
  "APP_ENV",
  "DATABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
] as const;

type Env = Record<string, string | undefined>;

/**
 * Підвантажує змінні для скриптів і drizzle-kit (вони самі `.env.local` не читають).
 * Повертає ім'я файлу, якщо його задано через `ENV_FILE`, інакше `undefined`.
 *
 * - `ENV_FILE` не задано: читаємо `.env.local`; файла немає, то нічого (CI, Vercel);
 *   змінні з оболонки мають пріоритет над файлом.
 * - `ENV_FILE=.env.staging.local`: файл обов'язковий, його значення перекривають оболонку, а п'ять
 *   змінних вище, яких у файлі немає, лишаються порожніми. Файл мусить задавати `APP_ENV`: без нього
 *   діяло б значення за замовчуванням `dev`, і захисні скрипти `db:reset` та `*:seed-dev` вважали б
 *   чужу базу тестовою.
 *
 * Якщо рядок підключення й адреса Supabase вказують на різні проєкти, кидає помилку. У тексті
 * помилок немає значень змінних.
 */
export function loadScriptEnv(options: { env?: Env; cwd?: string } = {}): string | undefined {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const explicit = env.ENV_FILE?.trim();

  if (explicit) {
    const path = resolve(cwd, explicit);
    if (!existsSync(path)) {
      throw new Error(
        `ENV_FILE=${explicit}: файл не знайдено. Створіть його за зразком .env.example.`,
      );
    }
    for (const key of OWN_KEYS) delete env[key];
    Object.assign(env, parseEnv(readFileSync(path, "utf8")));
    if (!env.APP_ENV) {
      throw new Error(`У ${explicit} не задано APP_ENV (dev, staging або prod).`);
    }
  } else {
    const path = resolve(cwd, DEFAULT_ENV_FILE);
    if (existsSync(path)) {
      for (const [key, value] of Object.entries(parseEnv(readFileSync(path, "utf8")))) {
        if (env[key] === undefined) env[key] = value;
      }
    }
  }

  if (projectRefsMismatch(env)) {
    const source = explicit ?? DEFAULT_ENV_FILE;
    throw new Error(
      `${source}: DATABASE_URL і NEXT_PUBLIC_SUPABASE_URL вказують на різні проєкти Supabase. Схоже, змішано значення двох середовищ.`,
    );
  }
  return explicit || undefined;
}
