import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { ADDRESS_KIND_LABELS } from "@/constants/clients";
import { clientAddresses, clientContacts, clientOwnBoxes, clients, orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { isIsoDate, todayIso } from "@/utils/isoDate";
import { type ClientListItem } from "./client-views";
import { listClients } from "./clients";
import { parseInput, ValidationError } from "./errors";
import { type AppUser, requirePermission, requireRole } from "./guards";
import { listOrderProducts, type OrderProductOption } from "./order-products";
import { suggestMarkupPercent } from "./order-rules";
import { loadMarkupContext } from "./orders";
import { can } from "./permissions";
import { resolvePrice, type ResolvedPrice } from "./prices";
import { currentBoxPrices } from "./product-prices";

/**
 * Підказки для форми замовлення (D52, D53, D57): пошук клієнта, адреси клієнта і те, що система
 * підставить сама: ціна за прайсом і надбавка. Лише читання; пошук клієнта й ціна потрібні власнику
 * й менеджеру, які створюють замовлення, а збережені адреси й бокси клієнта ще й формі зміни.
 */

const uuid = z.uuid("Некоректний ідентифікатор.");
const CLIENT_SEARCH_LIMIT = 8;

function requireOrderAuthor(actor: AppUser) {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  requireRole(actor, "owner", "manager");
}

/**
 * Форму зміни відкриває і старший локації (D58): без адрес і боксів клієнта вона показувала б, що їх
 * немає. Картку клієнта з ними він і так бачить.
 */
function requireOrderEditor(actor: AppUser) {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  requirePermission(actor, "clients", "read");
}

/** Клієнти для вибору в замовленні: код, назва, телефон (за кодом, назвою, телефоном чи контактом). */
export async function searchClientsForOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  query: string,
): Promise<ClientListItem[]> {
  requireOrderAuthor(actor);
  const search = (typeof query === "string" ? query : "").trim();
  if (search.length < 2) return [];
  const page = await listClients(db, actor, { search, limit: CLIENT_SEARCH_LIMIT });
  return page.items;
}

export type ClientOwnBoxOption = {
  id: string;
  name: string;
  capacityKg: string | null;
  /** `ice` бокс для льоду, `dewar` сосуд Дюара. */
  kind: string;
};

/** Бокси клієнта для вибору в замовленні з клієнтською тарою (D164). */
export async function listClientOwnBoxOptions(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
): Promise<ClientOwnBoxOption[]> {
  requireOrderEditor(actor);
  const id = parseInput(uuid, clientId);
  return db
    .select({
      id: clientOwnBoxes.id,
      name: clientOwnBoxes.name,
      capacityKg: clientOwnBoxes.capacityKg,
      kind: clientOwnBoxes.kind,
    })
    .from(clientOwnBoxes)
    .where(eq(clientOwnBoxes.clientId, id))
    .orderBy(asc(clientOwnBoxes.name));
}

/** Основний контакт клієнта: отримувач разової адреси власної доставки за замовчуванням. */
export type ClientContactOption = {
  name: string | null;
  phone: string | null;
};

/**
 * Хто отримує замовлення з разовою адресою, коли отримувача не вказали: найчастіше сам клієнт.
 * Беремо контакт з телефоном, серед них основний; ім'я без контакту з назви клієнта.
 */
export async function getClientContactOption(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
): Promise<ClientContactOption | null> {
  requireOrderEditor(actor);
  const id = parseInput(uuid, clientId);
  const [client] = await db
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, id))
    .limit(1);
  if (!client) return null;
  const [contact] = await db
    .select({ name: clientContacts.name, phone: clientContacts.phone })
    .from(clientContacts)
    .where(eq(clientContacts.clientId, id))
    .orderBy(
      sql`${clientContacts.phone} is null`,
      desc(clientContacts.isPrimary),
      asc(clientContacts.createdAt),
    )
    .limit(1);
  return { name: contact?.name || client.name, phone: contact?.phone ?? null };
}

export type ClientAddressOption = {
  id: string;
  text: string;
  isDefault: boolean;
  /** Отримувач і його телефон з адреси: підставляються в замовлення для Нової Пошти. */
  recipientName: string | null;
  recipientPhone: string | null;
  /** Отримувач-юридична особа з адреси (D307): назва й ЄДРПОУ. */
  recipientCompany: string | null;
  recipientEdrpou: string | null;
  /** Вид адреси: для Нової Пошти форма показує лише відповідні (відділення чи кур'єр). */
  kind: string;
};

/** Адреси клієнта для вибору в замовленні: вид і текст одним рядком, адреса за замовчуванням першою. */
export async function listClientAddressOptions(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
): Promise<ClientAddressOption[]> {
  requireOrderEditor(actor);
  const id = parseInput(uuid, clientId);
  const rows = await db
    .select()
    .from(clientAddresses)
    .where(eq(clientAddresses.clientId, id))
    .orderBy(desc(clientAddresses.isDefault), asc(clientAddresses.createdAt));
  return rows.map((row) => {
    const parts = [
      row.cityText,
      row.addressText,
      row.npWarehouseNumber ? `відділення № ${row.npWarehouseNumber}` : null,
    ].filter(Boolean);
    return {
      id: row.id,
      // Спочатку назва, яку дали адресі; без назви вид адреси.
      text: `${row.label || ADDRESS_KIND_LABELS[row.kind]}: ${parts.join(", ") || "без опису"}`,
      isDefault: row.isDefault,
      recipientName: row.recipientName,
      recipientPhone: row.recipientPhone,
      recipientCompany: row.recipientCompany,
      recipientEdrpou: row.recipientEdrpou,
      kind: row.kind,
    };
  });
}

export type OrderPricing = {
  /** Звідки ціна: ціна клієнта на тип льоду, ціна клієнта «для будь-якого», прайс чи ніде. */
  source: ResolvedPrice["source"] | "none";
  pricePerKg: string | null;
  /** Надбавка в відсотках для підказки «виготовити» (D53). */
  markupPercent: number;
  /** Клієнту можна дробові кг (D354): поле кг у формі приймає кому. */
  fractionalKg: boolean;
};

/**
 * Що система підставить у замовлення: ціна за прайсом (D52) і надбавка (D53) для клієнта, типу
 * льоду, дати й способу доставки. Це підказка для форми: справжні значення сервер рахує ще раз при
 * збереженні.
 */
export async function getOrderPricing(
  db: AnyPgDatabase,
  actor: AppUser,
  input: {
    clientId: string;
    iceTypeId?: string | null;
    /** Локація замовлення: від неї залежить індивідуальна ціна клієнта (D308). */
    locationId: string;
    orderDate: string;
    deliveryMethod?: string | null;
  },
): Promise<OrderPricing> {
  requireOrderAuthor(actor);
  const clientId = parseInput(uuid, input.clientId);
  const locationId = parseInput(uuid, input.locationId);
  const iceTypeId = input.iceTypeId ? parseInput(uuid, input.iceTypeId) : null;
  if (!isIsoDate(input.orderDate)) throw new ValidationError("Вкажіть дату замовлення.");

  const context = await loadMarkupContext(db, clientId);
  const resolved = iceTypeId
    ? await resolvePrice(db, { clientId, iceTypeId, locationId, date: input.orderDate })
    : null;
  return {
    source: resolved?.source ?? "none",
    pricePerKg: resolved?.pricePerKg ?? null,
    markupPercent: suggestMarkupPercent({ clientOverridePercent: context.markupOverride }),
    fractionalKg: context.fractionalKg,
  };
}

/**
 * Прайс боксів і товарів для форми замовлення. Ціни лише ролям із правом на прайс (D44): форма зміни
 * відкрита й старшому локації, а все передане в неї потрапляє в браузер. Товари він отримує без цін:
 * за ними форма впізнає позиції замовлення.
 */
export async function getOrderFormPrices(
  db: AnyPgDatabase,
  actor: AppUser,
): Promise<{
  boxPrices: Record<string, string>;
  /** Прайс оренди боксів на сьогодні: вид бокса → ціна за відправку (D363). */
  boxRentPrices: Record<string, string>;
  /** Прайс застави на сьогодні: вид бокса → застава за бокс (D365). */
  boxDepositPrices: Record<string, string>;
  products: OrderProductOption[];
}> {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  const products = await listOrderProducts(db);
  if (!can(actor.role, "default_prices", "read")) {
    return {
      boxPrices: {},
      boxRentPrices: {},
      boxDepositPrices: {},
      products: products.map((product) => ({ ...product, price: null })),
    };
  }
  const [boxPrices, boxRentPrices, boxDepositPrices] = await Promise.all([
    currentBoxPrices(db),
    currentBoxPrices(db, todayIso(), "box_rent"),
    currentBoxPrices(db, todayIso(), "box_deposit"),
  ]);
  return { boxPrices, boxRentPrices, boxDepositPrices, products };
}

/** Умови оренди клієнта для форми: своя ціна оренди (`null` — прайс) і чи без застави (D363, D365). */
export type ClientRentOption = { rentPrice: string | null; noDeposit: boolean };

/**
 * Своя ціна оренди бокса клієнта (D363) для підказки суми оренди у формі; `null` — за прайсом.
 * Лише ролям із правом на прайс, як і решта цін форми.
 */
export async function getClientRentPriceOption(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
): Promise<ClientRentOption | null> {
  requireOrderEditor(actor);
  requirePermission(actor, "default_prices", "read");
  const id = parseInput(uuid, clientId);
  const [row] = await db
    .select({ rentPrice: clients.boxRentPrice, noDeposit: clients.noBoxDeposit })
    .from(clients)
    .where(eq(clients.id, id));
  return row ?? null;
}

/**
 * Джерело останнього замовлення, яке цей користувач створив у формі: підставляється в нове (ТЗ 6.3,
 * D260). У чернеток із бота й сайту джерело визначає канал, а не людина, тому вони не враховуються.
 * Приховане з довідника джерело не пропонуємо: його немає серед варіантів форми.
 */
export async function lastSourceIdOf(
  db: AnyPgDatabase,
  actor: AppUser,
  allowedIds: readonly string[],
): Promise<string | null> {
  const [row] = await db
    .select({ sourceId: orders.sourceId })
    .from(orders)
    .where(
      and(eq(orders.createdBy, actor.id), isNotNull(orders.sourceId), isNull(orders.draftPayload)),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row?.sourceId && allowedIds.includes(row.sourceId) ? row.sourceId : null;
}
