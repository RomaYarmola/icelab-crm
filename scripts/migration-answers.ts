import "./_load-env";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { and, asc, eq } from "drizzle-orm";
import { closeSql, getDb } from "@/db/client";
import { projectRefFromDatabaseUrl } from "@/db/project-ref";
import { clients, profiles } from "@/db/schema";
import { getEnv } from "@/env";
import {
  answerCodes,
  answersSchema,
  applyAnswers,
  splitCards,
  type AnswersReport,
} from "@/migration/answers";
import { readBooks, readRehearsalRecord } from "@/migration/files";
import { readSources } from "@/migration/sources";
import { todayIso } from "@/utils/isoDate";

// Накладає відповіді Романа на перенесену базу (B7, крок 4.3; D286).
//   ENV_FILE=.env.staging.local npm run migrate:answers                  # перевірка з відкатом
//   ENV_FILE=.env.staging.local npm run migrate:answers -- --apply       # запис
//   ... -- --remember-names   # дописати у файл назви карток, щоб на запуску не сплутати
// Відповіді лежать локально в data/migration/answers.json. У термінал ідуть кількості й коди.

class Rollback extends Error {}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: "string", default: "data/migration" },
      year: { type: "string", default: "2026" },
      apply: { type: "boolean", default: false },
      "remember-names": { type: "boolean", default: false },
    },
  });
  const path = join(values.dir, "answers.json");
  const answers = answersSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  const env = getEnv();
  const db = getDb();
  console.log(`База: проєкт ${projectRefFromDatabaseUrl(env.DATABASE_URL) ?? "невідомий"}.`);

  if (values["remember-names"]) {
    const codes = new Set(answerCodes(answers));
    const rows = await db.select({ code: clients.code, name: clients.name }).from(clients);
    const names = Object.fromEntries(
      rows.filter((row) => codes.has(row.code)).map((row) => [row.code, row.name]),
    );
    writeFileSync(path, `${JSON.stringify({ ...answers, names }, null, 2)}\n`);
    console.log(`Назви ${Object.keys(names).length} карток записано у ${path}.`);
    return;
  }

  let splits: ReturnType<typeof splitCards> = new Map();
  if (answers.split.length > 0) {
    const record = readRehearsalRecord(values.dir);
    if (!record) throw new Error("Немає запису про перенос: спершу migrate:sheets.");
    const { books } = await readBooks(values.dir, true);
    const month = Number(record.finishedAt.slice(5, 7));
    splits = splitCards(readSources(books, Number(values.year), month), answers.split);
  }

  // Дії записуються від найдавнішого власника, як і заявки з сайту.
  const [owner] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.role, "owner"), eq(profiles.isActive, true)))
    .orderBy(asc(profiles.createdAt))
    .limit(1);
  if (!owner) throw new Error("Немає жодного власника.");
  const actor = {
    id: owner.id,
    email: null,
    fullName: owner.fullName,
    role: owner.role,
    locationId: null,
    locationName: null,
  };

  let report: AnswersReport | undefined;
  try {
    await db.transaction(async (tx) => {
      report = await applyAnswers(tx, actor, answers, splits, todayIso());
      if (!values.apply || report.errors.length > 0) throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  const { skipped, errors, ...counts } = report!;
  console.log(`Розділено ${counts.split}, зведено ${counts.merged}, прибрано ${counts.hidden}.`);
  console.log(`Цін змінено ${counts.prices}, менеджерів ${counts.managers}.`);
  console.log(`Боксів боргу закрито ${counts.boxes}. Без змін: ${counts.unchanged}.`);
  for (const line of skipped) console.log(`  пропущено: ${line}`);
  for (const line of errors) console.log(`  помилка: ${line}`);
  if (errors.length > 0) {
    console.log("\nНічого не записано: спершу виправте помилки.");
    process.exitCode = 1;
  } else {
    console.log(values.apply ? "\nЗаписано." : "\nЦе перевірка, все відкочено. Запис: --apply.");
  }
}

main()
  .catch((error: unknown) => {
    console.error("Помилка:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeSql());
