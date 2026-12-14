import { and, asc, count, eq, gt, isNull, sql } from "drizzle-orm";
import { boxDebtsLegacy, boxTypes, clients, locations, orders, profiles } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";

/** Те, що зараз лежить у CRM і потрібне для списків на звірку. Лише читання. */

export type SnapshotClient = {
  code: string;
  name: string;
  manager: string | null;
  orders: number;
};

export type SnapshotDebt = {
  code: string;
  name: string;
  manager: string | null;
  boxType: string;
  count: number;
  sinceDate: string | null;
  sourceRow: string | null;
};

export type SnapshotOrder = {
  number: number;
  date: string;
  location: string;
  kg: number;
  deliveryText: string | null;
  comment: string | null;
};

export type CrmSnapshot = {
  clients: SnapshotClient[];
  debts: SnapshotDebt[];
  /** Замовлення без конкретного клієнта: на картці «Новий клієнт». */
  placeholderOrders: SnapshotOrder[];
};

export async function readSnapshot(db: AnyPgDatabase): Promise<CrmSnapshot> {
  const orderCounts = await db
    .select({ clientId: orders.clientId, total: count() })
    .from(orders)
    .groupBy(orders.clientId);
  const countByClient = new Map(orderCounts.map((row) => [row.clientId, row.total]));

  const clientRows = await db
    .select({ id: clients.id, code: clients.code, name: clients.name, manager: profiles.fullName })
    .from(clients)
    .leftJoin(profiles, eq(clients.managerId, profiles.id))
    .where(and(isNull(clients.deletedAt), eq(clients.isPlaceholder, false)));

  // Борг, який ще не закрили вручну.
  const left = sql<number>`${boxDebtsLegacy.count} - ${boxDebtsLegacy.resolvedCount}`;
  const debts = await db
    .select({
      code: clients.code,
      name: clients.name,
      manager: profiles.fullName,
      boxType: boxTypes.name,
      count: left.mapWith(Number),
      sinceDate: boxDebtsLegacy.sinceDate,
      sourceRow: boxDebtsLegacy.sourceRow,
    })
    .from(boxDebtsLegacy)
    .innerJoin(clients, eq(boxDebtsLegacy.clientId, clients.id))
    .innerJoin(boxTypes, eq(boxDebtsLegacy.boxTypeId, boxTypes.id))
    .leftJoin(profiles, eq(clients.managerId, profiles.id))
    .where(gt(left, 0));

  const placeholderOrders = await db
    .select({
      number: orders.number,
      date: orders.orderDate,
      location: locations.name,
      kg: orders.kgSold,
      deliveryText: orders.deliveryText,
      comment: orders.comment,
    })
    .from(orders)
    .innerJoin(clients, eq(orders.clientId, clients.id))
    .innerJoin(locations, eq(orders.locationId, locations.id))
    .where(eq(clients.isPlaceholder, true))
    .orderBy(asc(orders.orderDate), asc(orders.number));

  return {
    clients: clientRows.map(({ id, ...row }) => ({ ...row, orders: countByClient.get(id) ?? 0 })),
    debts,
    placeholderOrders: placeholderOrders.map((row) => ({
      ...row,
      number: row.number!,
      kg: Number(row.kg),
    })),
  };
}
