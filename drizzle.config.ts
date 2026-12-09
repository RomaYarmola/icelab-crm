import { defineConfig } from "drizzle-kit";
import { loadScriptEnv } from "./scripts/_env-file";

// drizzle-kit сам змінні з файлу не читає, тому підвантажуємо їх так само, як скрипти:
// .env.local або файл із ENV_FILE (наприклад, ENV_FILE=.env.staging.local npm run db:migrate).
loadScriptEnv();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
