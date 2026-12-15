import { randomUUID } from "node:crypto";
import { eq, gte, sql } from "drizzle-orm";
import { withActor } from "@/db/actor";
import { rowsOf } from "@/db/rows";
import {
  boxDebtsLegacy,
  boxTypes,
  cashEntries,
  clientAddresses,
  clientApplications,
  clientContacts,
  clientPrices,
  clients,
  clientStatuses,
  defaultPrices,
  iceTypes,
  locations,
  migrationRows,
  migrationRuns,
  orderBoxes,
  orderItems,
  orders,
  orderSources,
  profiles,
  settings,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { PLACEHOLDER_CODE, PLACEHOLDER_NAME } from "@/server/intake/draft";
import { iceItemTitle } from "@/server/order-ice";
import { productIdByCode } from "@/server/product-prices";
import { MANAGER_FULL_NAMES, type KnownManager } from "./client-fields";
import { LEGACY_BOX_TYPE, LIST_PRICES, type MigrationPlan, type PlannedOrder } from "./plan";

/**
 * Запис плану переносу в базу (B7, D78): усе в одній транзакції, помилка скасовує все. Скрипт
 * працює лише в базі без клієнтів і замовлень.
 */

/** Ключ у `settings`: залишки з аркуша «Склад» «за таблицею на дату» (D84). */
export const STOCK_SNAPSHOT_KEY = "migration.stock_snapshot";

export type ApplyOptions = {
  source: "rehearsal" | "production";
  /** Профіль власника: автор записів і готівки. */
  actorId: string;
  /** Дата переносу `YYYY-MM-DD`: з неї діють ціни клієнтів, на неї залишки складу. */
  runDate: string;
  /**
   * Номер наступного замовлення після переносу: число, `after_max` (за найбільшим) або `null`, щоб
   * лічильник не чіпати.
   */
  nextNumber: number | "after_max" | null;
  /** Контрольні суми файлів (D78). */
  checksums?: Record<string, string>;
  /** Лише для відкотної перевірки на базі з даними: не вимагати порожньої бази. */
  allowExistingData?: boolean;
};

export type ApplyResult = {
  runId: string;
  counts: Record<string, number>;
};

const CHUNK = 200;

async function inChunks<T>(rows: T[], insert: (part: T[]) => PromiseLike<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await insert(rows.slice(i, i + CHUNK));
}

/** Близько полудня за Києвом (узимку 12:00, улітку 13:00): дата не зсувається. */
const noon = (date: string) => new Date(`${date}T10:00:00Z`);

const money = (value: number) => value.toFixed(2);
const weight = (value: number) => value.toFixed(3);

export async function assertEmptyDatabase(db: AnyPgDatabase): Promise<void> {
  const [row] = rowsOf<{ orders: number | string; clients: number | string }>(
    await db.execute(sql`
      select (select count(*) from orders) as orders,
             (select count(*) from clients where not is_placeholder) as clients`),
  );
  const orderCount = Number(row?.orders ?? 0);
  const clientCount = Number(row?.clients ?? 0);
  if (orderCount > 0 || clientCount > 0) {
    throw new Error(
      `У базі вже є дані (замовлень: ${orderCount}, клієнтів: ${clientCount}). ` +
        "Перенос робиться лише в порожню базу; на staging спершу npm run staging:wipe.",
    );
  }
}

async function loadReferences(db: AnyPgDatabase) {
  const byCode = <T extends { code: string }>(rows: T[]) =>
    new Map(rows.map((row) => [row.code, row]));
  const refs = {
    locations: byCode(await db.select().from(locations)),
    iceTypes: byCode(await db.select().from(iceTypes)),
    boxTypes: byCode(await db.select().from(boxTypes)),
    statuses: byCode(await db.select().from(clientStatuses)),
    applications: byCode(await db.select().from(clientApplications)),
    sources: byCode(await db.select().from(orderSources)),
    profiles: await db
      .select({ id: profiles.id, fullName: profiles.fullName })
      .from(profiles)
      .where(eq(profiles.isActive, true)),
  };
  for (const [name, map, codes] of [
    ["локації", refs.locations, ["kyiv", "lviv"]],
    ["типи льоду", refs.iceTypes, ["16mm"]],
    ["статуси клієнтів", refs.statuses, ["active", "irrelevant"]],
    ["типи тари", refs.boxTypes, ["ours_long_46", "client_box"]],
  ] as const) {
    const missing = codes.filter((code) => !map.has(code));
    if (missing.length > 0) {
      throw new Error(
        `Бракує довідника «${name}» (${missing.join(", ")}): спершу npm run db:seed.`,
      );
    }
  }
  return refs;
}

/** Профіль за ім'ям чи повним ім'ям менеджера; `null`, якщо таких немає чи кілька. */
export function findManager(
  people: { id: string; fullName: string }[],
  manager: string,
): string | null {
  const wanted = [manager, MANAGER_FULL_NAMES[manager as KnownManager]]
    .filter((name): name is string => Boolean(name))
    .map((name) => name.toLowerCase());
  const found = people.filter((person) => {
    const full = person.fullName.trim().toLowerCase();
    return wanted.some((name) => full === name || full.split(/\s+/).includes(name));
  });
  return found.length === 1 ? found[0]!.id : null;
}

export async function applyMigration(
  db: AnyPgDatabase,
  plan: MigrationPlan,
  options: ApplyOptions,
): Promise<ApplyResult> {
  return withActor(db, options.actorId, async (tx) => {
    if (!options.allowExistingData) await assertEmptyDatabase(tx);
    const refs = await loadReferences(tx);
    const iceProductId = await productIdByCode(tx, "ice");

    // Тип «Інша» для написань тари, яких ще немає в довіднику; у формах його не видно.
    const needsLegacyBox =
      plan.orders.some((order) => order.boxTypeCode === LEGACY_BOX_TYPE) ||
      plan.debts.some((debt) => debt.boxTypeCode === LEGACY_BOX_TYPE);
    if (needsLegacyBox && !refs.boxTypes.has(LEGACY_BOX_TYPE)) {
      const [created] = await tx
        .insert(boxTypes)
        .values({ code: LEGACY_BOX_TYPE, name: "Інша (з таблиць)", isActive: false, sort: 99 })
        .returning();
      refs.boxTypes.set(LEGACY_BOX_TYPE, created!);
    }
    const boxTypeId = (code: string) => {
      const row = refs.boxTypes.get(code);
      if (!row) throw new Error(`Невідомий тип тари: ${code}`);
      return row.id;
    };

    const [existing] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.isPlaceholder, true))
      .limit(1);
    const placeholderId = existing?.id ?? randomUUID();
    if (!existing) {
      await tx.insert(clients).values({
        id: placeholderId,
        code: PLACEHOLDER_CODE,
        name: PLACEHOLDER_NAME,
        isPlaceholder: true,
      });
    }

    // ---------- Клієнти ----------
    const clientIds = new Map(plan.cards.map((card) => [card.code, randomUUID()]));
    let managersNotFound = 0;
    await inChunks(
      plan.cards.map((card) => {
        const managerId = card.manager ? findManager(refs.profiles, card.manager) : null;
        const notes = [...card.notes];
        if (card.manager && !managerId) {
          managersNotFound++;
          notes.push(`Менеджер у таблиці: ${card.manager}`);
        }
        return {
          id: clientIds.get(card.code)!,
          code: card.code,
          name: card.name,
          statusId: refs.statuses.get(card.statusCode)!.id,
          applicationId: card.applicationCode
            ? (refs.applications.get(card.applicationCode)?.id ?? null)
            : null,
          iceTypeId: card.iceTypeCode ? (refs.iceTypes.get(card.iceTypeCode)?.id ?? null) : null,
          sourceId: card.sourceCode ? (refs.sources.get(card.sourceCode)?.id ?? null) : null,
          managerId,
          notes: notes.join("\n") || null,
        };
      }),
      (part) => tx.insert(clients).values(part),
    );

    const contacts = plan.cards.flatMap((card) =>
      card.phones.map((phone, index) => ({
        clientId: clientIds.get(card.code)!,
        phone,
        isPrimary: index === 0,
      })),
    );
    await inChunks(contacts, (part) => tx.insert(clientContacts).values(part));

    const addresses = plan.cards.flatMap((card) =>
      card.address
        ? [
            {
              clientId: clientIds.get(card.code)!,
              kind: card.address.kind,
              addressText: card.address.text,
              recipientPhone: card.phones[0] ?? null,
              isDefault: true,
            },
          ]
        : [],
    );
    await inChunks(addresses, (part) => tx.insert(clientAddresses).values(part));

    // Ціна з таблиць діє в усіх містах однаково (D308): рядок для кожної локації.
    const locationIds = [...refs.locations.values()].map((location) => location.id);
    const prices = plan.cards.flatMap((card) =>
      card.price !== null
        ? locationIds.map((locationId) => ({
            clientId: clientIds.get(card.code)!,
            locationId,
            pricePerKg: money(card.price!),
            validFrom: options.runDate,
          }))
        : [],
    );
    await inChunks(prices, (part) => tx.insert(clientPrices).values(part));

    // Прайс (D80, D281) заповнюємо лише порожній: наявний власник міг уже налаштувати.
    let listPrices = 0;
    const [anyPrice] = await tx.select({ id: defaultPrices.id }).from(defaultPrices).limit(1);
    if (!anyPrice) {
      const dayBefore = new Date(`${LIST_PRICES.changedOn}T00:00:00Z`);
      dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
      const rows = LIST_PRICES.iceTypes.flatMap((code) => {
        const iceType = refs.iceTypes.get(code);
        if (!iceType) return [];
        return [
          {
            iceTypeId: iceType.id,
            pricePerKg: money(LIST_PRICES.before),
            validFrom: "2026-01-01",
            validTo: dayBefore.toISOString().slice(0, 10),
          },
          {
            iceTypeId: iceType.id,
            pricePerKg: money(LIST_PRICES.after),
            validFrom: LIST_PRICES.changedOn,
            validTo: null,
          },
        ];
      });
      if (rows.length > 0) await tx.insert(defaultPrices).values(rows);
      listPrices = rows.length;
    }

    // ---------- Замовлення ----------
    const orderIds = new Map<PlannedOrder, string>(plan.orders.map((o) => [o, randomUUID()]));
    await inChunks(
      plan.orders.map((order) => ({
        id: orderIds.get(order)!,
        number: order.number,
        locationId: refs.locations.get(order.location)!.id,
        clientId: order.clientCode ? clientIds.get(order.clientCode)! : placeholderId,
        status: order.status,
        orderDate: order.date,
        iceTypeId: order.iceTypeCode ? (refs.iceTypes.get(order.iceTypeCode)?.id ?? null) : null,
        kgSold: weight(order.kg),
        kgToProduce: weight(order.kgToProduce),
        pricePerKgSnapshot: order.price === null ? null : money(order.price),
        deliveryMethod: order.deliveryMethod,
        npDeliveryKind: order.npKind,
        deliveryText: order.deliveryText,
        recipientPhone: order.recipientPhone,
        boxTypeId: order.boxTypeCode ? boxTypeId(order.boxTypeCode) : null,
        boxCount: order.boxCount,
        boxOwnership: order.boxOwnership,
        comment: order.comment,
        internalComment: order.internalComment,
        paymentKind: order.paymentKind,
        confirmedAt: order.status === "draft" ? null : noon(order.date),
        confirmedBy: order.status === "draft" ? null : options.actorId,
        closedAt: order.status === "closed" ? noon(order.date) : null,
        paidAt: order.paid ? noon(order.date) : null,
        isArchive: order.status === "closed",
      })),
      (part) => tx.insert(orders).values(part),
    );

    const iceNames = new Map([...refs.iceTypes].map(([code, row]) => [code, row.name]));
    await inChunks(
      plan.orders.map((order) => ({
        orderId: orderIds.get(order)!,
        kind: "ice" as const,
        title: iceItemTitle(order.iceTypeCode ? (iceNames.get(order.iceTypeCode) ?? null) : null),
        qty: weight(order.kg),
        unit: "кг",
        price: money(order.price ?? 0),
        productId: iceProductId,
      })),
      (part) => tx.insert(orderItems).values(part),
    );

    const boxLines = plan.orders.flatMap((order) =>
      order.boxTypeCode && order.boxCount > 0
        ? [
            {
              orderId: orderIds.get(order)!,
              boxTypeId: boxTypeId(order.boxTypeCode),
              count: order.boxCount,
            },
          ]
        : [],
    );
    await inChunks(boxLines, (part) => tx.insert(orderBoxes).values(part));

    const cash = plan.orders.flatMap((order) =>
      order.cash !== null
        ? [
            {
              orderId: orderIds.get(order)!,
              locationId: refs.locations.get(order.location)!.id,
              amount: money(order.cash),
              receivedOn: order.date,
              enteredBy: options.actorId,
              note: "міграція",
            },
          ]
        : [],
    );
    await inChunks(cash, (part) => tx.insert(cashEntries).values(part));

    // ---------- Борги боксів і склад ----------
    await inChunks(
      plan.debts.map((debt) => ({
        clientId: clientIds.get(debt.clientCode)!,
        boxTypeId: boxTypeId(debt.boxTypeCode),
        count: debt.count,
        sinceDate: debt.sinceDate,
        sourceRow: debt.sourceRow,
      })),
      (part) => tx.insert(boxDebtsLegacy).values(part),
    );

    if (plan.stock.length > 0) {
      const value = { asOf: options.runDate, rows: plan.stock };
      await tx
        .insert(settings)
        .values({ key: STOCK_SNAPSHOT_KEY, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } });
    }

    // ---------- Журнал ----------
    const counts = {
      clients: plan.cards.length,
      contacts: contacts.length,
      addresses: addresses.length,
      clientPrices: prices.length,
      listPrices,
      orders: plan.orders.length,
      cashEntries: cash.length,
      boxDebts: plan.debts.length,
      managersNotFound,
      errors: plan.problems.filter((p) => p.level === "error").length,
      warnings: plan.problems.filter((p) => p.level === "warning").length,
      beforeSince: plan.beforeSince,
    };
    const [run] = await tx
      .insert(migrationRuns)
      .values({
        source: options.source,
        stats: { counts, checksums: options.checksums ?? {} },
        finishedAt: new Date(),
      })
      .returning({ id: migrationRuns.id });
    await inChunks(journalRows(run!.id, plan, clientIds, orderIds), (part) =>
      tx.insert(migrationRows).values(part),
    );

    // Лічильник номерів останнім: на відміну від рядків, його зміна може не відкотитися.
    if (options.nextNumber !== null) {
      const next =
        options.nextNumber === "after_max"
          ? plan.orders.reduce((max, order) => Math.max(max, order.number), 0) + 1
          : options.nextNumber;
      if (!Number.isInteger(next) || next < 1) throw new Error(`Некоректний номер: ${next}`);
      const [used] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(gte(orders.number, next))
        .limit(1);
      if (used) throw new Error(`Номер ${next} уже зайнятий замовленням.`);
      await tx.execute(sql.raw(`alter table orders alter column number restart with ${next}`));
    }

    return { runId: run!.id, counts };
  });
}

/** Що сталося з кожним рядком таблиць (ТЗ §4.9). Повідомлення без імен і телефонів. */
function journalRows(
  runId: string,
  plan: MigrationPlan,
  clientIds: Map<string, string>,
  orderIds: Map<PlannedOrder, string>,
): (typeof migrationRows.$inferInsert)[] {
  const notes = new Map<string, string[]>();
  for (const problem of plan.problems) {
    if (problem.level !== "warning") continue;
    const key = `${problem.sheet}|${problem.rowNumber}`;
    notes.set(key, [...(notes.get(key) ?? []), problem.kind]);
  }
  const message = (sheet: string, rowNumber: number) =>
    notes.get(`${sheet}|${rowNumber}`)?.join(", ") ?? null;

  const rows: (typeof migrationRows.$inferInsert)[] = [];
  for (const card of plan.cards) {
    for (const [index, row] of card.rows.entries()) {
      rows.push({
        runId,
        ...row,
        result: index === 0 ? "created" : "merged",
        targetTable: "clients",
        targetId: clientIds.get(card.code)!,
        message: message(row.sheet, row.rowNumber),
      });
    }
  }
  for (const order of plan.orders) {
    rows.push({
      runId,
      sheet: order.sheet,
      rowNumber: order.rowNumber,
      result: "created",
      targetTable: "orders",
      targetId: orderIds.get(order)!,
      message: message(order.sheet, order.rowNumber),
    });
  }
  for (const problem of plan.problems) {
    if (problem.level !== "error") continue;
    rows.push({
      runId,
      sheet: problem.sheet,
      rowNumber: problem.rowNumber,
      result: "error",
      message: problem.kind,
    });
  }
  return rows;
}
