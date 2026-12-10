import "./_load-env";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { and, asc, eq } from "drizzle-orm";
import { closeSql, getDb } from "@/db/client";
import { projectRefFromDatabaseUrl } from "@/db/project-ref";
import { profiles } from "@/db/schema";
import { getEnv } from "@/env";
import { applyMigration, assertEmptyDatabase } from "@/migration/apply";
import { buildPlan } from "@/migration/plan";
import { problemsCsv, summaryLines } from "@/migration/report";
import {
  assertEnvironment,
  assertRehearsed,
  nextNumberFor,
  resolveRun,
  type Checksums,
  type RehearsalRecord,
} from "@/migration/run";
import { readSources, type Books } from "@/migration/sources";
import { readWorkbook, type SheetData } from "@/migration/workbook";
import { todayIso } from "@/utils/isoDate";

// Переносить дані з таблиць у CRM (B7). Файли лежать лише локально в data/migration/ (у git не
// потрапляють): kyiv.xlsx, lviv.xlsx і rozrahunky.xlsx.
//   npm run migrate:sheets -- --check [--since=2026-12-01]      нічого не пише, базу не чіпає
//   ENV_FILE=.env.staging.local npm run migrate:sheets -- --rehearsal [--since=2026-12-01]
//   ENV_FILE=.env.prod.local npm run migrate:sheets -- --production
// У термінал ідуть лише кількості; проблемні рядки в data/migration/report-<режим>.csv.

const FILES = { kyiv: "kyiv.xlsx", lviv: "lviv.xlsx", prices: "rozrahunky.xlsx" } as const;
const REHEARSAL_FILE = "last-rehearsal.json";

async function main() {
  const { values } = parseArgs({
    options: {
      check: { type: "boolean" },
      rehearsal: { type: "boolean" },
      production: { type: "boolean" },
      since: { type: "string" },
      year: { type: "string", default: "2026" },
      dir: { type: "string", default: "data/migration" },
    },
  });
  const { mode, since } = resolveRun(values);
  // Не те середовище відхиляємо одразу, ще до читання файлів.
  if (mode !== "check") assertEnvironment(mode, getEnv().APP_ENV);
  const year = Number(values.year);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new Error("--year має бути роком, наприклад 2026.");
  }

  const { books, checksums } = await readBooks(values.dir, mode !== "check");
  const data = readSources(books, year, Number(todayIso().slice(5, 7)));
  const plan = buildPlan(data, { since });

  console.log(summaryLines(plan, data.sheets).join("\n"));
  const reportPath = join(values.dir, `report-${mode}.csv`);
  writeFileSync(reportPath, problemsCsv(plan.problems), "utf8");
  console.log(`\nПроблемні рядки: ${reportPath}`);

  const broken = data.sheets.filter((sheet) => sheet.missing.length > 0);
  if (mode === "check") {
    console.log("\nРежим --check: у базу нічого не записано.");
    return;
  }
  if (broken.length > 0) {
    throw new Error(
      `Не знайдено аркушів чи колонок (${broken.map((s) => s.sheet).join("; ")}). Спершу --check.`,
    );
  }

  const env = getEnv();
  const ref = projectRefFromDatabaseUrl(env.DATABASE_URL);
  const recordPath = join(values.dir, REHEARSAL_FILE);
  if (mode === "production") assertRehearsed(readRecord(recordPath), checksums);

  const db = getDb();
  await assertEmptyDatabase(db);
  const [owner] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.role, "owner"), eq(profiles.isActive, true)))
    .orderBy(asc(profiles.createdAt))
    .limit(1);
  if (!owner) throw new Error("У базі немає власника: спершу npm run user:create.");

  if (mode === "production") await confirmProduction(ref);

  console.log(`\nЗаписую в базу (проєкт ${ref ?? "невідомий"}, APP_ENV=${env.APP_ENV})...`);
  const result = await applyMigration(db, plan, {
    source: mode,
    actorId: owner.id,
    runDate: todayIso(),
    nextNumber: nextNumberFor(mode, since),
    checksums,
  });
  console.log(`Готово. Прогін ${result.runId}:`);
  for (const [name, count] of Object.entries(result.counts)) console.log(`  ${name}: ${count}`);

  if (mode === "rehearsal") {
    const record: RehearsalRecord = {
      checksums,
      since: since ?? null,
      finishedAt: new Date().toISOString(),
    };
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  }
}

async function readBooks(dir: string, needPrices: boolean) {
  const checksums: Checksums = {};
  const read = async (name: string, required: boolean): Promise<SheetData[] | null> => {
    const path = join(dir, name);
    if (!existsSync(path)) {
      if (!required) {
        console.log(`Файлу ${path} немає: ціни з «розрахунків» не враховано.\n`);
        return null;
      }
      throw new Error(`Немає файлу ${path}. Вивантажте таблицю як Microsoft Excel під цим іменем.`);
    }
    const buffer = readFileSync(path);
    checksums[name] = createHash("sha256").update(buffer).digest("hex");
    return readWorkbook(buffer);
  };
  const books: Books = {
    kyiv: (await read(FILES.kyiv, true))!,
    lviv: (await read(FILES.lviv, true))!,
    prices: await read(FILES.prices, needPrices),
  };
  return { books, checksums };
}

function readRecord(path: string): RehearsalRecord | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RehearsalRecord) : null;
}

/** Бойова база: людина має сама ввести ідентифікатор проєкту. */
async function confirmProduction(ref: string | undefined): Promise<void> {
  if (!ref) throw new Error("Не вдалося прочитати ідентифікатор проєкту з DATABASE_URL.");
  if (!process.stdin.isTTY) throw new Error("Бойовий прогін лише з термінала з підтвердженням.");
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(
    "\nЗапис у БОЙОВУ базу. Введіть Project ID (Supabase, Project Settings, General): ",
  );
  terminal.close();
  if (answer.trim() !== ref) throw new Error("Project ID не збігається: нічого не записано.");
}

main()
  .catch((error: unknown) => {
    console.error("Помилка:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeSql());
