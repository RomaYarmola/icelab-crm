import { and, eq, inArray, isNull } from "drizzle-orm";
import { clients } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { normalizeClientCode, parseClientCode } from "@/utils/clientCode";
import type { ParseResult } from "./schema";

/**
 * Код клієнта, написаний у тексті заявки (ТЗ 13, етап 3; D270). Код з літерами області однозначний,
 * тому визначає клієнта незалежно від впевненості моделі. Коди з самих цифр не шукаємо: їх не
 * відрізнити від кілограмів чи номера відділення.
 */

/** «АА16», «аа16», «АА-16»; з пробілом лише великими літерами, щоб не зачепити «на 5». */
const WRITTEN = /(?<![\p{L}\p{N}])(?:\p{L}{2}-?\d+|\p{Lu}{2} \d+)(?![\p{L}\p{N}])/gu;

/** Клієнт із розбору, виправлений за кодом із тексту, коли в тексті рівно один наявний код. */
export async function clientFromText(
  db: AnyPgDatabase,
  text: string,
  client: ParseResult["client"],
): Promise<ParseResult["client"]> {
  const codes = (text.match(WRITTEN) ?? [])
    .map(normalizeClientCode)
    .filter((code) => parseClientCode(code)?.prefix);
  if (codes.length === 0) return client;
  const found = await db
    .select({ code: clients.code })
    .from(clients)
    .where(
      and(
        inArray(clients.code, codes),
        isNull(clients.deletedAt),
        eq(clients.isPlaceholder, false),
      ),
    );
  return found.length === 1 ? { ...client, code: found[0]!.code, confidence: 1 } : client;
}
