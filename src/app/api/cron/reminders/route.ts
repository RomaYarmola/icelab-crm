import { getDb } from "@/db/client";
import { runBackupCheck } from "@/server/backup-freshness";
import { isCronRequest } from "@/server/cron-auth";
import { reportError } from "@/server/error-log";
import { pruneIntegrationLogs } from "@/server/integration-log-cleanup";
import { runReminders } from "@/server/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const noStore = { "Cache-Control": "no-store" };

/**
 * Розклад: ранкові нагадування (B14, ТЗ 7.7, 8.7). Адресу викликають кожні 30 хвилин, а складання й
 * надсилання відбувається один раз на київський день і не раніше 09:00 (`report.reminders_time`).
 * Тим самим викликом чистимо журнал зовнішніх викликів старший за 90 днів (D245); збій чистки
 * нагадувань не зупиняє. Так само раз на день перевіряємо свіжість резервних копій (B7a, D255):
 * якщо копії немає понад 36 годин, власникам іде повідомлення в Telegram, а в журнал помилок запис.
 * Без правильного секрету в заголовку `x-cron-secret` це 401.
 */
async function handle(request: Request): Promise<Response> {
  if (!isCronRequest(request)) {
    return Response.json({ error: "Немає доступу." }, { status: 401, headers: noStore });
  }
  try {
    const db = getDb();
    const result = await runReminders(db);
    const prunedLogs = await pruneIntegrationLogs(db).catch(async (error: unknown) => {
      await reportError({ source: "route", error, path: "/api/cron/reminders" });
      return null;
    });
    const backups = await runBackupCheck(db)
      .then(async (check) => {
        if (check.ran && !check.ok) {
          await reportError({
            source: "route",
            error: new Error(check.text),
            path: "/api/cron/reminders",
          });
        }
        return check;
      })
      .catch(async (error: unknown) => {
        await reportError({ source: "route", error, path: "/api/cron/reminders" });
        return null;
      });
    return Response.json({ ...result, prunedLogs, backups }, { headers: noStore });
  } catch (error) {
    await reportError({ source: "route", error, path: "/api/cron/reminders" });
    return Response.json({ error: "Помилка сервера." }, { status: 500, headers: noStore });
  }
}

export const GET = handle;
export const POST = handle;
