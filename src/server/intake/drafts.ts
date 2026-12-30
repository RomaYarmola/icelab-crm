import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import {
  boxTypes,
  clients,
  intakeMessages,
  locations,
  orderItems,
  orders,
  profiles,
  siteLeads,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import { describeIce, iceNames } from "@/utils/iceLines";
import { ValidationError } from "../errors";
import { ForbiddenError, type AppUser, locationScope, requirePermission } from "../guards";
import { describeBoxLines, loadBoxLineViews } from "../order-boxes";
import { type IceLine, loadIceLines } from "../order-ice";
import { deleteDraftOrder } from "../orders";
import { transitionOrder } from "../order-status";
import { notifyOrderChange } from "../production-signal";
import { notifyOrderConfirmed } from "../telegram/notify";
import { canConfirmDrafts, NOT_CONFIRMER_MESSAGE } from "./confirmers";
import { notifyDraftCards } from "./telegram-flow";

/**
 * Вкладка «Чернетки» (B11, ТЗ 6.9): чернетки замовлень, створені з Telegram і з сайту, з вихідним
 * текстом заявки й тим, що розпізнано. Підтверджують, виправляють і відхиляють власник і менеджер.
 */

function assertOffice(actor: AppUser): void {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  if (actor.role !== "owner" && actor.role !== "manager") throw new ForbiddenError();
}

export type IntakeDraft = {
  orderId: string;
  number: number | null;
  clientId: string;
  clientName: string;
  /** Клієнта не визначено: підтвердити не можна. */
  isPlaceholder: boolean;
  locationName: string;
  orderDate: string;
  kgSold: string;
  /** Вид льоду; коли видів кілька, кожен із кілограмами (D269). */
  iceName: string | null;
  /** Товари з довідника CRM і бокси на продаж із кількістю. */
  goodsText: string | null;
  deliveryLabel: string;
  deliveryText: string | null;
  timeWindow: string | null;
  boxText: string | null;
  comment: string | null;
  unclear: string[];
  source: "telegram" | "site";
  /** Вихідний текст заявки: повідомлення групи чи зведення форми сайту. */
  sourceText: string;
  createdAt: string;
  authorName: string | null;
};

/** Заявка з сайту одним текстом: так її бачить менеджер у чернетці. */
export function siteLeadText(payload: unknown): string {
  const lead = payload as { lead?: Record<string, unknown>; message?: string } | null;
  return [
    lead?.lead?.name ? `Ім'я: ${String(lead.lead.name)}` : null,
    lead?.lead?.phone ? `Телефон: ${String(lead.lead.phone)}` : null,
    lead?.lead?.delivery ? `Отримання: ${String(lead.lead.delivery)}` : null,
    lead?.message ?? null,
  ]
    .filter(Boolean)
    .join("\n");
}

const iceText = (lines: IceLine[]): string | null => {
  const parts = lines.map((line) => ({ name: line.iceTypeName, kg: Number(line.kgSold) }));
  return lines.length > 1 ? describeIce(parts) : iceNames(parts);
};

/** Товари й бокси на продаж по замовленнях («назва × кількість»); оренда боксів тут не товар. */
async function loadGoodsTexts(
  db: AnyPgDatabase,
  orderIds: string[],
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (orderIds.length === 0) return result;
  const rows = await db
    .select({ orderId: orderItems.orderId, title: orderItems.title, qty: orderItems.qty })
    .from(orderItems)
    .where(
      and(
        inArray(orderItems.orderId, orderIds),
        or(
          eq(orderItems.kind, "box_sale"),
          and(eq(orderItems.kind, "other"), isNotNull(orderItems.productId)),
        ),
      ),
    )
    .orderBy(asc(orderItems.sort), asc(orderItems.createdAt));
  for (const row of rows) {
    const list = result.get(row.orderId) ?? [];
    list.push(`${row.title} × ${Number(row.qty).toLocaleString("uk-UA")}`);
    result.set(row.orderId, list);
  }
  return result;
}

/** Чернетки із заявок (є `draft_payload`), найновіші першими. Менеджер і власник бачать усі локації. */
export async function listIntakeDrafts(
  db: AnyPgDatabase,
  actor: AppUser,
  options: { locationId?: string | null; limit?: number } = {},
): Promise<IntakeDraft[]> {
  assertOffice(actor);
  const own = locationScope(actor);
  const locationId = own ?? options.locationId ?? null;
  const rows = await db
    .select({
      order: orders,
      clientName: clients.name,
      isPlaceholder: clients.isPlaceholder,
      locationName: locations.name,
      boxName: boxTypes.name,
      authorName: profiles.fullName,
      messageText: sql<
        string | null
      >`(select m.text from ${intakeMessages} m where m.order_id = ${orders.id} limit 1)`,
      leadPayload: sql<unknown>`(select l.payload from ${siteLeads} l where l.order_id = ${orders.id} limit 1)`,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .leftJoin(boxTypes, eq(boxTypes.id, orders.boxTypeId))
    .leftJoin(profiles, eq(profiles.id, orders.createdBy))
    .where(
      and(
        eq(orders.status, "draft"),
        isNull(orders.deletedAt),
        isNotNull(orders.draftPayload),
        locationId ? eq(orders.locationId, locationId) : undefined,
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(Math.min(Math.max(options.limit ?? 50, 1), 200));

  // Тара рядками: у замовленні можуть бути бокси різних видів, а колонки замовлення знають лише один.
  const lines = await loadBoxLineViews(
    db,
    rows.map((row) => row.order.id),
  );

  const ice = await loadIceLines(
    db,
    rows.map((row) => row.order),
  );
  const goods = await loadGoodsTexts(
    db,
    rows.map((row) => row.order.id),
  );

  return rows.map((row) => {
    const payload = row.order.draftPayload as { unclear?: string[]; source?: string } | null;
    const isSite = payload?.source === "site" || row.leadPayload !== null;
    const sourceText = isSite ? siteLeadText(row.leadPayload) : (row.messageText ?? "");
    return {
      orderId: row.order.id,
      number: row.order.number,
      clientId: row.order.clientId,
      clientName: row.clientName,
      isPlaceholder: row.isPlaceholder,
      locationName: row.locationName,
      orderDate: row.order.orderDate,
      kgSold: row.order.kgSold,
      iceName: iceText(ice.get(row.order.id)!),
      goodsText: goods.get(row.order.id)?.join(", ") ?? null,
      deliveryLabel: DELIVERY_METHOD_LABELS[row.order.deliveryMethod],
      deliveryText: row.order.deliveryText,
      timeWindow: row.order.timeWindow,
      boxText:
        describeBoxLines(lines.get(row.order.id) ?? []) ||
        (row.boxName && row.order.boxCount > 0 ? `${row.order.boxCount} × ${row.boxName}` : null),
      comment: row.order.comment,
      unclear: payload?.unclear ?? [],
      source: isSite ? "site" : "telegram",
      sourceText,
      createdAt: row.order.createdAt.toISOString(),
      authorName: row.authorName,
    };
  });
}

/** Скільки чернеток чекає підтвердження (для лічильника на вкладці). */
export async function countIntakeDrafts(db: AnyPgDatabase, actor: AppUser): Promise<number> {
  assertOffice(actor);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(eq(orders.status, "draft"), isNull(orders.deletedAt), isNotNull(orders.draftPayload)),
    );
  return row?.n ?? 0;
}

/** Позначає повідомлення-заявку, з якого вийшла чернетка (для історії приймання). */
export async function settleIntakeMessage(
  db: AnyPgDatabase,
  orderId: string,
  status: "confirmed" | "rejected",
): Promise<void> {
  await db
    .update(intakeMessages)
    .set({ parseStatus: status })
    // Правка, яка ще чекає розбору, не губиться: її покаже `processAndReply` (D433).
    .where(and(eq(intakeMessages.orderId, orderId), ne(intakeMessages.parseStatus, "new")));
}

/** «Підтвердити» з CRM: ті самі правила, що й у кнопці Telegram (клієнт обов'язковий, ціна за прайсом). */
export async function confirmIntakeDraft(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<void> {
  assertOffice(actor);
  if (!(await canConfirmDrafts(db, actor.id))) throw new ForbiddenError(NOT_CONFIRMER_MESSAGE);
  await transitionOrder(db, actor, orderId, "confirmed");
  await settleIntakeMessage(db, orderId, "confirmed");
  notifyOrderChange(db, orderId);
  notifyOrderConfirmed(db, orderId, actor.id);
  notifyDraftCards(db, orderId);
}

/** «Відхилити» з CRM: чернетка видаляється, заявка лишається в історії зі статусом «відхилено». */
export async function rejectIntakeDraft(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<void> {
  assertOffice(actor);
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order || order.deletedAt) throw new ValidationError("Чернетку вже відхилено.");
  await deleteDraftOrder(db, actor, orderId);
  await settleIntakeMessage(db, orderId, "rejected");
  notifyDraftCards(db, orderId);
}
