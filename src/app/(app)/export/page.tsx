import type { Metadata } from "next";
import ExportAllContent from "@/components/exportPage/ExportAllContent";
import { getDb } from "@/db/client";
import { listRecentExports } from "@/server/export-history";
import { can } from "@/server/permissions";
import { requirePageUser } from "@/server/page-access";

export const metadata: Metadata = { title: "Експорт даних" };

/**
 * «Експорт усього»: уся база одним файлом Excel. Лише власник. Сам файл готує адреса
 * `/api/export/all`, права на нього перевіряє `exportEverything`. Layout і сторінка рендеряться
 * паралельно, тому сторінка теж перевіряє розділ.
 */
export default async function ExportPage() {
  const user = await requirePageUser("export");
  const canSeeJournal = can(user, "audit_log", "read");
  return (
    <ExportAllContent
      canSeeJournal={canSeeJournal}
      history={canSeeJournal ? await listRecentExports(getDb(), user) : undefined}
    />
  );
}
