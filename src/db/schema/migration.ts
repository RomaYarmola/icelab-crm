import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { pk } from "./_common";
import { migrationRowResult } from "./enums";

// Журнал перенесення з таблиць (ТЗ §4.9, B7). Записує лише скрипт `migrate:sheets`, у застосунку
// ці таблиці не читаються. Повідомлення не містять імен, телефонів і адрес (ТЗ §12).

export const migrationRuns = pgTable("migration_runs", {
  id: pk(),
  /** Режим прогону: `rehearsal` або `production`. */
  source: text("source").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  /** Лічильники й контрольні суми файлів. */
  stats: jsonb("stats").notNull().default({}),
  reportUrl: text("report_url"),
}).enableRLS();

export const migrationRows = pgTable(
  "migration_rows",
  {
    id: pk(),
    runId: uuid("run_id")
      .notNull()
      .references(() => migrationRuns.id, { onDelete: "cascade" }),
    /** Книга й аркуш, наприклад «Київ / грудень». */
    sheet: text("sheet").notNull(),
    /** Номер рядка на аркуші, з 1; 0 для підсумкових записів без конкретного рядка. */
    rowNumber: integer("row_number").notNull(),
    result: migrationRowResult("result").notNull(),
    targetTable: text("target_table"),
    targetId: uuid("target_id"),
    message: text("message"),
  },
  (t) => [index("migration_rows_run_id_idx").on(t.runId, t.result)],
).enableRLS();
