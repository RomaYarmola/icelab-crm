import { lt } from "drizzle-orm";
import { INTEGRATION_LOG_RETENTION_DAYS } from "@/constants/np";
import { integrationLogs } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";

/**
 * Очищення журналу зовнішніх викликів (ТЗ 8.7, D245): видаляє записи, старші за 90 днів. Викликається
 * разом із розкладом нагадувань (кожні 30 хвилин), тож окремого розкладу не потрібно; ТЗ просить
 * «щотижня», ми робимо частіше, результат той самий. Повертає, скільки записів видалено.
 */
export async function pruneIntegrationLogs(
  db: AnyPgDatabase,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - INTEGRATION_LOG_RETENTION_DAYS * 86_400_000);
  const removed = await db
    .delete(integrationLogs)
    .where(lt(integrationLogs.createdAt, cutoff))
    .returning({ id: integrationLogs.id });
  return removed.length;
}
