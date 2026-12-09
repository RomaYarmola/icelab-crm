import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadScriptEnv } from "../../scripts/_env-file";

const DB_A =
  "postgresql://postgres.aaaaaaaa:pw-a@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";
const DB_B =
  "postgresql://postgres.bbbbbbbb:pw-b@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";

describe("завантаження файлу змінних для скриптів (ENV_FILE)", () => {
  let cwd: string;
  const write = (name: string, text: string) => writeFileSync(join(cwd, name), text);

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "icelab-env-"));
  });
  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it("без ENV_FILE і без .env.local нічого не змінює", () => {
    const env: Record<string, string | undefined> = { DATABASE_URL: DB_A };
    expect(loadScriptEnv({ env, cwd })).toBeUndefined();
    expect(env).toEqual({ DATABASE_URL: DB_A });
  });

  it("без ENV_FILE читає .env.local, але змінні з оболонки мають пріоритет", () => {
    write(".env.local", `APP_ENV=dev\nDATABASE_URL=${DB_B}\n`);
    const env: Record<string, string | undefined> = { DATABASE_URL: DB_A };
    expect(loadScriptEnv({ env, cwd })).toBeUndefined();
    expect(env.APP_ENV).toBe("dev");
    expect(env.DATABASE_URL).toBe(DB_A);
  });

  it("з ENV_FILE бере значення з цього файлу, а не з оболонки, і повертає ім'я файлу", () => {
    write(".env.staging.local", `APP_ENV=staging\nDATABASE_URL=${DB_B}\n`);
    const env: Record<string, string | undefined> = {
      ENV_FILE: ".env.staging.local",
      APP_ENV: "dev",
      DATABASE_URL: DB_A,
    };
    expect(loadScriptEnv({ env, cwd })).toBe(".env.staging.local");
    expect(env.APP_ENV).toBe("staging");
    expect(env.DATABASE_URL).toBe(DB_B);
  });

  it("з ENV_FILE забуває п'ять змінних середовища, яких у файлі немає", () => {
    write(".env.staging.local", `APP_ENV=staging\nDATABASE_URL=${DB_B}\n`);
    const env: Record<string, string | undefined> = {
      ENV_FILE: ".env.staging.local",
      SUPABASE_SECRET_KEY: "sb_secret_dev",
      NEXT_PUBLIC_SUPABASE_URL: "https://aaaaaaaa.supabase.co",
    };
    loadScriptEnv({ env, cwd });
    expect(env.SUPABASE_SECRET_KEY).toBeUndefined();
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();
  });

  it("з ENV_FILE залишає змінні, що не про вибір середовища (наприклад, ключ Claude)", () => {
    write(".env.staging.local", `APP_ENV=staging\nDATABASE_URL=${DB_B}\n`);
    const env: Record<string, string | undefined> = {
      ENV_FILE: ".env.staging.local",
      PATH: "/usr/bin",
    };
    loadScriptEnv({ env, cwd });
    expect(env.PATH).toBe("/usr/bin");
  });

  it("відмовляє, коли файл із ENV_FILE не знайдено", () => {
    const env = { ENV_FILE: ".env.nope.local" };
    expect(() => loadScriptEnv({ env, cwd })).toThrow(/не знайдено/);
  });

  it("відмовляє, коли у файлі з ENV_FILE немає APP_ENV, навіть якщо в оболонці він є", () => {
    write(".env.staging.local", `DATABASE_URL=${DB_B}\n`);
    const env = { ENV_FILE: ".env.staging.local", APP_ENV: "staging" };
    expect(() => loadScriptEnv({ env, cwd })).toThrow(/APP_ENV/);
  });

  it("відмовляє, коли база й адреса Supabase з різних проєктів, і не показує значень", () => {
    write(
      ".env.staging.local",
      `APP_ENV=staging\nDATABASE_URL=${DB_B}\nNEXT_PUBLIC_SUPABASE_URL=https://aaaaaaaa.supabase.co\n`,
    );
    const env = { ENV_FILE: ".env.staging.local" };
    let message = "";
    try {
      loadScriptEnv({ env, cwd });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/різні проєкти/);
    expect(message).not.toContain("pw-b");
    expect(message).not.toContain("bbbbbbbb");
  });

  it("розбіжність проєктів ловить і без ENV_FILE", () => {
    write(
      ".env.local",
      `APP_ENV=dev\nDATABASE_URL=${DB_A}\nNEXT_PUBLIC_SUPABASE_URL=https://bbbbbbbb.supabase.co\n`,
    );
    expect(() => loadScriptEnv({ env: {}, cwd })).toThrow(/різні проєкти/);
  });
});
