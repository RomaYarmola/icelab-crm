import "./_load-env";
import { parseArgs } from "node:util";
import { closeSql, getDb } from "@/db/client";
import { projectRefFromDatabaseUrl } from "@/db/project-ref";
import {
  countTables,
  STAGING_KEEP_TABLES,
  STAGING_WIPE_TABLES,
  wipeBusinessData,
  type TableCounts,
} from "@/db/wipe";
import { getEnv } from "@/env";

// Очищає бізнес-дані тестової бази staging перед новим імпортом з таблиць: клієнтів, замовлення,
// платежі, готівку, бокси, повідомлення бота, журнал. Акаунти, налаштування й довідники лишає.
// Працює лише при APP_ENV=staging і лише з --project=<ідентифікатор проєкту з DATABASE_URL>.
// Без --yes нічого не змінює, а показує, що буде очищено.
//   ENV_FILE=.env.staging.local npm run staging:wipe -- --project=<ref> [--yes]
async function main() {
  const { values } = parseArgs({
    options: {
      project: { type: "string" },
      yes: { type: "boolean", default: false },
    },
  });

  const env = getEnv();
  if (env.APP_ENV !== "staging") {
    throw new Error(
      `Очищення дозволене лише для APP_ENV=staging, зараз: ${env.APP_ENV}. На dev є db:reset, на prod очищення заблоковане.`,
    );
  }

  const ref = projectRefFromDatabaseUrl(env.DATABASE_URL);
  if (!ref) {
    throw new Error(
      "Не вдалося прочитати ідентифікатор проєкту з DATABASE_URL: потрібен рядок Session pooler із Supabase.",
    );
  }
  if (values.project !== ref) {
    throw new Error(
      "Вкажіть ідентифікатор проєкту, який очищаємо: --project=<Project ID> (Supabase, Project Settings, General). Він має збігатися з тим, що в DATABASE_URL, і це має бути staging.",
    );
  }

  const db = getDb();
  console.log(`Проєкт ${ref}, APP_ENV=staging.`);

  if (!values.yes) {
    const [wipe, keep] = [
      await countTables(db, STAGING_WIPE_TABLES),
      await countTables(db, STAGING_KEEP_TABLES),
    ];
    print("Буде очищено", wipe);
    print("Лишиться", keep);
    console.log("\nНічого не змінено. Щоб очистити, додайте --yes.");
    return;
  }

  console.log("Очищаю бізнес-дані...");
  const { wiped, kept } = await wipeBusinessData(db);
  print("Очищено", wiped);
  print("Лишилося", kept);
  console.log(
    "\nГотово. Номери замовлень почнуться заново. Далі: імпорт з таблиць (npm run migrate:sheets).",
  );
}

/** Друкує лише таблиці, у яких є рядки, щоб звіт був коротким. */
function print(title: string, counts: TableCounts) {
  const filled = Object.entries(counts).filter(([, count]) => count > 0);
  console.log(`\n${title}: ${filled.length === 0 ? "порожньо" : ""}`);
  for (const [table, count] of filled) console.log(`  ${table}: ${count}`);
}

main()
  .catch((error: unknown) => {
    console.error("Помилка:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeSql());
