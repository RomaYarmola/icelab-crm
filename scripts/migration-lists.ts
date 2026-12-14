import "./_load-env";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { closeSql, getDb } from "@/db/client";
import { projectRefFromDatabaseUrl } from "@/db/project-ref";
import { getEnv } from "@/env";
import { readBooks, readRehearsalRecord } from "@/migration/files";
import { parseManagerDifferences, reconciliationSheets } from "@/migration/lists";
import { buildPlan } from "@/migration/plan";
import { readSnapshot } from "@/migration/snapshot";
import { readSources } from "@/migration/sources";
import { buildWorkbook } from "@/server/export-xlsx";
import { todayIso } from "@/utils/isoDate";

// Списки на звірку після репетиції переносу (B7, крок 4.3). Базу лише читає.
//   ENV_FILE=.env.staging.local npm run migrate:lists
// Результат: data/migration/zvirka-<середовище>-<дата>.xlsx (з назвами клієнтів, у git не
// потрапляє). У термінал ідуть лише кількості.

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: "string", default: "data/migration" },
      year: { type: "string", default: "2026" },
    },
  });
  const record = readRehearsalRecord(values.dir);
  if (!record) throw new Error("Немає запису про репетицію: спершу migrate:sheets --rehearsal.");
  const { books, checksums } = await readBooks(values.dir, true);
  const changed = Object.keys(checksums).filter(
    (name) => checksums[name] !== record.checksums[name],
  );
  if (changed.length > 0) {
    throw new Error(
      `Файли змінилися після переносу (${changed.join(", ")}): списки не зійдуться з CRM.`,
    );
  }

  // Той самий місяць, що під час переносу: від нього залежить блок цін у «розрахунках».
  const data = readSources(books, Number(values.year), Number(record.finishedAt.slice(5, 7)));
  const plan = buildPlan(data, { since: record.since ?? undefined });

  const differencesPath = join(values.dir, "managers-differences.csv");
  const differences = existsSync(differencesPath)
    ? parseManagerDifferences(readFileSync(differencesPath, "utf8"))
    : [];

  const env = getEnv();
  const crm = await readSnapshot(getDb());
  const sheets = reconciliationSheets(data, plan, crm, differences);
  const path = join(values.dir, `zvirka-${env.APP_ENV}-${todayIso()}.xlsx`);
  writeFileSync(path, await buildWorkbook(sheets));

  console.log(`База: проєкт ${projectRefFromDatabaseUrl(env.DATABASE_URL) ?? "невідомий"}.`);
  for (const sheet of sheets.slice(1)) console.log(`  ${sheet.name}: ${sheet.rows.length}`);
  console.log(`\nФайл: ${path}`);
}

main()
  .catch((error: unknown) => {
    console.error("Помилка:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeSql());
