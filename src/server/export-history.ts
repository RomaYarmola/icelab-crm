import { desc, eq } from "drizzle-orm";
import type { AnyPgDatabase } from "@/db/types";
import { dataExports } from "@/db/schema/exports";
import { profiles } from "@/db/schema/reference";
import { EXPORT_KIND_LABELS } from "./audit-labels";
import { type AppUser, requirePermission } from "./guards";

export type ExportHistoryItem = {
  id: string;
  /** Що вивантажено: «Усі дані», «Замовлення». */
  kindLabel: string;
  rowCount: number;
  authorName: string;
  createdAt: string;
};

/**
 * Останні вивантаження в Excel для екрана «Експорт даних» (D322, «Хто й коли вивантажував» у
 * прототипі): з журналу експортів (ТЗ 4.9, D95). Бачать ті, кому відкритий журнал змін.
 */
export async function listRecentExports(
  db: AnyPgDatabase,
  actor: AppUser,
  limit = 5,
): Promise<ExportHistoryItem[]> {
  requirePermission(actor, "audit_log", "read");
  const rows = await db
    .select({
      id: dataExports.id,
      kind: dataExports.kind,
      rowCount: dataExports.rowCount,
      authorName: profiles.fullName,
      createdAt: dataExports.createdAt,
    })
    .from(dataExports)
    .innerJoin(profiles, eq(profiles.id, dataExports.createdBy))
    .orderBy(desc(dataExports.createdAt))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    kindLabel: EXPORT_KIND_LABELS[row.kind],
    rowCount: row.rowCount,
    authorName: row.authorName,
    createdAt: row.createdAt.toISOString(),
  }));
}
