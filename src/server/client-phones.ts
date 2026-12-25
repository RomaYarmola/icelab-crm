import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { clientContacts, clients } from "@/db/schema";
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

/**
 * Хто отримує замовлення, коли отримувача не вказали: найчастіше сам клієнт. Контакт із телефоном,
 * серед них основний; ім'я без контакту з назви клієнта.
 */
export async function loadClientContact(
  db: AnyPgDatabase,
  clientId: string,
): Promise<{ name: string; phone: string | null } | null> {
  const [client] = await db
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client) return null;
  const [contact] = await db
    .select({ name: clientContacts.name, phone: clientContacts.phone })
    .from(clientContacts)
    .where(eq(clientContacts.clientId, clientId))
    .orderBy(
      sql`${clientContacts.phone} is null`,
      desc(clientContacts.isPrimary),
      asc(clientContacts.createdAt),
    )
    .limit(1);
  return { name: contact?.name || client.name, phone: contact?.phone ?? null };
}
