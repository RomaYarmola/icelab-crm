import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { NpError } from "@/server/np/client";
import { loadScanSheetForPrint } from "@/server/np/scan-sheets";
import { fetchScanSheetPdf } from "@/server/np/sticker";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * Реєстр відправлень PDF (D366): сервер сам завантажує його з кабінету Нової Пошти й віддає браузеру,
 * тож адреса з ключем нікуди не потрапляє. Без входу веде на `/login`, без права 403, нема реєстру 404.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await requireUser();
  try {
    const db = getDb();
    const sheet = await loadScanSheetForPrint(db, user, id);
    const pdf = await fetchScanSheetPdf(db, sheet.npRef);
    return new Response(Buffer.from(pdf), {
      headers: {
        ...noStore,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="reiestr-${sheet.number}.pdf"`,
        "Content-Length": String(pdf.length),
      },
    });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return new Response(error.message, { status: 403, headers: noStore });
    }
    if (error instanceof ValidationError) {
      return new Response(error.message, { status: 404, headers: noStore });
    }
    if (error instanceof NpError) {
      return new Response(error.message, { status: 502, headers: noStore });
    }
    throw error;
  }
}
