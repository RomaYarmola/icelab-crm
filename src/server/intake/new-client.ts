import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { DELIVERY_METHOD_LABELS, paymentKindForClient } from "@/constants/orders";
import { clients, intakeMessages, orders, siteLeads } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { formatPhone } from "@/utils/phone";
import { addAddress } from "../client-details";
import { createClient, type CreateClientInput, type CreatedClient } from "../clients";
import { parseInput, ValidationError } from "../errors";
import { type AppUser, requirePermission } from "../guards";
import { loadOrderBoxLines } from "../order-boxes";
import { type UpdateOrderInput, updateOrder } from "../orders";
import { composeDeliveryText } from "./draft";
import { draftWarehouse } from "./draft-warehouse";
import { siteLeadText } from "./drafts";
import type { ParseResult } from "./schema";
import { withoutMethodName } from "@/utils/delivery";

/**
 * Новий клієнт із чернетки заявки (D294): форма «Новий клієнт» відкривається з даними заявки, а
 * створений клієнт одразу стає клієнтом чернетки. Дані читає сервер за ідентифікатором чернетки
 * (в адресі сторінки лише він). Заповнюємо тільки те, що є в заявці: область, тип клієнта, тип льоду
 * й тару не вгадуємо.
 */

const uuid = z.uuid("Некоректний ідентифікатор.");

/** Адреса доставки із заявки, яку можна зберегти в картці нового клієнта. */
export type DraftAddress = {
  kind: "delivery" | "np_warehouse" | "np_address";
  cityText: string | null;
  addressText: string | null;
  npWarehouseNumber: string | null;
  /** Відділення з довідника, яке вибрав бот (D403). */
  npCityRef?: string;
  npWarehouseRef?: string;
};

/** Що з чернетки показує й підставляє форма «Новий клієнт». */
export type DraftClientData = {
  orderId: string;
  number: number | null;
  /** Вихідний текст заявки: повідомлення групи чи зведення форми сайту. */
  sourceText: string;
  /** Доставка, як вона записана в чернетці. */
  deliveryText: string;
  name: string;
  phone: string;
  contactName: string;
  /** Джерело клієнта: лише для заявки з сайту (повідомлення в групі пише менеджер). */
  sourceId: string;
  address: DraftAddress | null;
};

export type DraftForNewClient =
  | { state: "ready"; data: DraftClientData }
  /** У чернетці вже є справжній клієнт. */
  | { state: "has_client" }
  /** Чернетки немає: підтверджена, відхилена чи невідома. */
  | { state: "missing" };

type OrderRow = typeof orders.$inferSelect;

type Payload = {
  parsed?: ParseResult;
  source?: string;
  unclear?: string[];
  [key: string]: unknown;
};

const clip = (value: string | null | undefined, max: number) => value?.trim().slice(0, max) || null;

function draftAddress(order: OrderRow, parsed: ParseResult | undefined): DraftAddress | null {
  const method = order.deliveryMethod;
  if (order.addressId !== null || (method !== "np" && method !== "our_delivery")) return null;
  const pick = draftWarehouse(order);
  if (pick) {
    return {
      kind: "np_warehouse",
      cityText: null,
      addressText: null,
      npWarehouseNumber: pick.number,
      npCityRef: pick.cityRef,
      npWarehouseRef: pick.warehouseRef,
    };
  }
  const full = order.deliveryText?.trim();
  const text = withoutMethodName(DELIVERY_METHOD_LABELS[method], full);
  if (!text) return null;
  // Місто й номер відділення окремо беремо з розбору, лише поки адресу в чернетці не виправляли.
  const split =
    parsed && composeDeliveryText(parsed.delivery)?.slice(0, 500) === full ? parsed.delivery : null;
  const kind =
    method === "our_delivery"
      ? "delivery"
      : order.npDeliveryKind === "courier"
        ? "np_address"
        : "np_warehouse";
  const addressText = clip(split ? split.address : text, 300);
  // Кур'єру потрібна вулиця: самого міста замало.
  if (kind === "np_address" && !addressText) return null;
  return {
    kind,
    cityText: clip(split?.city, 100),
    addressText,
    npWarehouseNumber: clip(split?.np_warehouse_number, 20),
  };
}

/** Дані чернетки для форми «Новий клієнт». Лише ті, хто може створювати клієнтів. */
export async function loadDraftForNewClient(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<DraftForNewClient> {
  requirePermission(actor, "clients", "write");
  const id = parseInput(uuid, orderId);
  const [row] = await db
    .select({
      order: orders,
      isPlaceholder: clients.isPlaceholder,
      // Чернетки інших днів того самого повідомлення (D159) беруть його текст за номером у чаті.
      messageText: sql<string | null>`(select m.text from ${intakeMessages} m
        where m.order_id = ${orders.id} or (m.telegram_chat_id = ${orders.telegramChatId}
          and m.telegram_message_id = ${orders.telegramMessageId}) limit 1)`,
      leadPayload: sql<unknown>`(select l.payload from ${siteLeads} l where l.order_id = ${orders.id} limit 1)`,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .where(eq(orders.id, id));
  if (!row || row.order.deletedAt || row.order.status !== "draft") return { state: "missing" };
  if (!row.isPlaceholder) return { state: "has_client" };

  const { order } = row;
  const payload = order.draftPayload as Payload | null;
  const lead = row.leadPayload as { lead?: { name?: string } } | null;
  const isSite = payload?.source === "site" || lead !== null;
  const method = DELIVERY_METHOD_LABELS[order.deliveryMethod];
  const delivery = [method, withoutMethodName(method, order.deliveryText)]
    .filter(Boolean)
    .join(", ");
  return {
    state: "ready",
    data: {
      orderId: order.id,
      number: order.number,
      sourceText: isSite ? siteLeadText(lead) : (row.messageText ?? ""),
      deliveryText: delivery,
      name: clip(payload?.parsed?.client.name_guess ?? lead?.lead?.name, 200) ?? "",
      phone: order.recipientPhone ? formatPhone(order.recipientPhone) : "",
      contactName: clip(order.recipientName, 100) ?? "",
      sourceId: isSite ? (order.sourceId ?? "") : "",
      address: draftAddress(order, payload?.parsed),
    },
  };
}

/** Інші чернетки того самого повідомлення, що ще без клієнта: клієнт у них спільний (D159). */
async function siblingDrafts(db: AnyPgDatabase, order: OrderRow): Promise<OrderRow[]> {
  if (order.telegramChatId === null || order.telegramMessageId === null) return [];
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.telegramChatId, order.telegramChatId),
        eq(orders.telegramMessageId, order.telegramMessageId),
        eq(orders.clientId, order.clientId),
        eq(orders.status, "draft"),
        isNull(orders.deletedAt),
        ne(orders.id, order.id),
      ),
    );
}

/** Ставить нового клієнта в чернетку за тими самими правилами, що й форма замовлення. */
async function attachClient(
  db: AnyPgDatabase,
  actor: AppUser,
  order: OrderRow,
  client: {
    id: string;
    legalType: string | null | undefined;
    usualPaymentKind: string | null | undefined;
    addressId: string | null;
  },
): Promise<void> {
  const patch: UpdateOrderInput = { clientId: client.id };
  // D258, D302: спосіб оплати з картки клієнта, коли його в чернетці ще не вибрано.
  const paymentKind = paymentKindForClient(client);
  if (order.paymentKind === "unknown" && paymentKind) patch.paymentKind = paymentKind;
  if (client.addressId) patch.addressId = client.addressId;
  // Кількість боксів без виду не має рядків тари: без цього зміна клієнта її обнулила б.
  if (order.boxCount > 0 && (await loadOrderBoxLines(db, order.id)).length === 0) {
    patch.boxCount = order.boxCount;
  }
  await updateOrder(db, actor, order.id, patch);
}

/**
 * Створює клієнта з форми й ставить його в чернетку (і в інші дні того самого повідомлення). Усе в
 * одній транзакції: або клієнт у чернетці, або нічого не створено. `saveAddress`: записати адресу
 * доставки із заявки в картку клієнта й вибрати її в чернетці.
 */
export async function createClientForDraft(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  input: CreateClientInput,
  options: { saveAddress?: boolean } = {},
): Promise<CreatedClient> {
  requirePermission(actor, "clients", "write");
  const id = parseInput(uuid, orderId);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as AnyPgDatabase;
    // Замок на чернетку: двоє одночасно не заведуть на неї двох клієнтів.
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, id)).for("update");
    const draft = await loadDraftForNewClient(txDb, actor, id);
    if (draft.state === "has_client") {
      throw new ValidationError("У цій чернетці вже є клієнт: нового не створено.");
    }
    if (draft.state === "missing") {
      throw new ValidationError("Цієї чернетки вже немає: її підтвердили або відхилили.");
    }
    const [order] = await tx.select().from(orders).where(eq(orders.id, id));
    const siblings = await siblingDrafts(txDb, order!);
    const created = await createClient(txDb, actor, input);

    let addressId: string | null = null;
    const { address } = draft.data;
    if (options.saveAddress && address) {
      const isNp = address.kind !== "delivery";
      const recipientName = order!.recipientName ?? clip(input.contactName, 100);
      const recipientPhone = order!.recipientPhone ?? clip(input.phone, 40);
      if (isNp && (!recipientName || !recipientPhone)) {
        throw new ValidationError(
          "Для адреси Нової Пошти потрібні отримувач і телефон: заповніть ім'я контакту й телефон або зніміть позначку «Зберегти адресу».",
        );
      }
      addressId = (
        await addAddress(txDb, actor, created.id, {
          ...address,
          label: isNp ? "Нова Пошта" : "Доставка",
          recipientName,
          recipientPhone,
        })
      ).id;
    }

    for (const draftOrder of [order!, ...siblings]) {
      // Адресу отримують лише чернетки з тією самою доставкою.
      const sameDelivery =
        draftOrder.addressId === null &&
        draftOrder.deliveryMethod === order!.deliveryMethod &&
        draftOrder.deliveryText === order!.deliveryText;
      await attachClient(txDb, actor, draftOrder, {
        id: created.id,
        legalType: input.legalType,
        usualPaymentKind: input.usualPaymentKind,
        addressId: sameDelivery ? addressId : null,
      });
    }
    return created;
  });
}
