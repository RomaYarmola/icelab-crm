import { and, asc, desc, inArray, isNotNull } from "drizzle-orm";
import { clientContacts } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";

export type ClientPhone = { name: string | null; phone: string | null };

/** Контакт із телефоном для кожного клієнта (спершу основний): коли в замовленні телефону немає (D395). */
export async function loadClientPhones(
  db: AnyPgDatabase,
  clientIds: string[],
): Promise<Map<string, ClientPhone>> {
  const result = new Map<string, ClientPhone>();
  if (clientIds.length === 0) return result;
  const contacts = await db
    .select({
      clientId: clientContacts.clientId,
      name: clientContacts.name,
      phone: clientContacts.phone,
    })
    .from(clientContacts)
    .where(and(inArray(clientContacts.clientId, clientIds), isNotNull(clientContacts.phone)))
    .orderBy(desc(clientContacts.isPrimary), asc(clientContacts.createdAt));
  for (const { clientId, name, phone } of contacts) {
    if (!result.has(clientId)) result.set(clientId, { name, phone });
  }
  return result;
}
