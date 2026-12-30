import { isNoClientNote, LOCATION_PENDING_NOTE } from "@/constants/intake";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import {
  boxes,
  boxEvents,
  boxTypes,
  clientAddresses,
  clients,
  iceTypes,
  locations,
  orderItems,
  orderPriceChanges,
  orders,
  orderSources,
  orderStatusHistory,
  profiles,
  orderDepositOutcomes,
  shipments,
} from "@/db/schema";
import {
  boxOwnership,
  deliveryMethod,
  npDeliveryKind,
  npPayer,
  orderStatus,
  paymentKind,
} from "@/db/schema/enums";
import type { AnyPgDatabase } from "@/db/types";
import type { OrderStatus } from "@/constants/constants";
import { canChargeDelivery } from "@/constants/orders";
import { iceNames } from "@/utils/iceLines";
import { isIsoDate, todayIso } from "@/utils/isoDate";
import {
  computeKgToProduce,
  parseDecimal,
  produceInputsChanged,
  sumAmounts,
} from "@/utils/orderMath";
import { normalizePhone } from "@/utils/phone";
import { clientSearchCondition } from "./clients";
import { parseInput, ValidationError } from "./errors";
import {
  DEPOSIT_PRODUCT_CODE,
  parseDepositPrice,
  planBoxDeposit,
  replaceBoxDeposit,
  saveBoxDepositTotal,
} from "./order-box-deposit";
import { parseRentPrice, planBoxRent, replaceBoxRent, saveBoxRent } from "./order-box-rent";
import {
  assertIceLines,
  iceItemTitle,
  type IceLine,
  iceSummary,
  loadIceLines,
  loadOrderIceLines,
  MAX_ICE_LINES,
  planIceLines,
  saveIceLines,
  suggestedFlags,
  suggestProduce,
} from "./order-ice";
import { prepareBoxSales, saveBoxSaleItems } from "./order-box-sales";
import { assertDeliveryPriceAllowed, parseDeliveryPrice, saveDeliveryItem } from "./order-delivery";
import {
  assertDeliveryAllowed,
  existingProductLines,
  productIdsOf,
  prepareProductLines,
  saveProductLines,
} from "./order-products";
import { loadReceivedKopecks } from "./order-money";
import { loadMoneyReceived } from "./order-received";
import { loadRentTerms } from "./order-rent-copy";
import { productIdByCode } from "./product-prices";
import {
  type BoxLine,
  type BoxLineInput,
  deriveBoxOwnership,
  boxSummary,
  legacyBoxLines,
  linesCapacity,
  loadBoxLineViews,
  loadOrderBoxLines,
  normalizeBoxLines,
  saveOrderBoxLines,
} from "./order-boxes";
import {
  ForbiddenError,
  type AppUser,
  ORDER_NOT_FOUND,
  requirePermission,
  requireRole,
  requireVisibleOrder,
} from "./guards";
import { recordChangeNote } from "./order-change-note";
import {
  assertManualNpChange,
  assertManualOrder,
  assertOrderDateAllowed,
} from "./order-manual-rules";
import { DEFAULT_UNIT, newItemSchema } from "./order-item-schema";
import { canDeleteDraft, editPolicy, suggestMarkupPercent } from "./order-rules";
import {
  type OrderCardView,
  type OrderListItem,
  seesPayMark,
  toOrderCardView,
  toOrderHistoryItem,
  toOrderListItem,
  toPriceChangeView,
} from "./order-views";
import { isOwnLocationOnly, can } from "./permissions";
import { SHIPMENT_ORDER_STATUSES } from "@/constants/np";
import { parsePricePerKg } from "./price-rules";
import { resolvePrice } from "./prices";
import { markNewIfWorkshopChanged, workshopFingerprint } from "./workshop-seen";

/**
 * Замовлення (B5): список із фільтрами, картка, створення чернетки, зміна за правилами D58 і
 * видалення чернетки. Позиції: `order-items.ts`, переходи статусів і зміна ціни:
 * `order-status.ts`, дублі й «як минулого разу»: `order-duplicates.ts`. Чисті правила (хто що
 * може, надбавка) лежать у `order-rules.ts`, тут лише робота з базою.
 */

export const ORDERS_PAGE_SIZE = 30;
const SEARCH_MAX_LENGTH = 100;
const MAX_KG = 100_000;

const uuid = z.uuid("Некоректний ідентифікатор.");
const optionalUuid = uuid.nullable().optional();

type OrderRow = typeof orders.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Схеми введення
// ---------------------------------------------------------------------------------------------

const kgField = z
  .union([z.string(), z.number()])
  .transform((value) => parseDecimal(value))
  .pipe(
    z
      .number("Кілограми мають бути числом.")
      // Дробові кг лише з точністю до 0,1 (D354); чи можна їх цьому клієнту, перевіряє `assertKgAllowed`.
      .refine(
        (value) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6,
        "Кілограми вказуйте з точністю до 0,1, наприклад 4,5.",
      )
      .min(0, "Кілограми не можуть бути від'ємними.")
      .max(MAX_KG, "Забагато кілограмів: перевірте число."),
  )
  .transform((value) => value.toFixed(3));

const textField = (max: number, message: string) =>
  z.string().trim().max(max, message).nullable().optional();

const dateField = z.string().refine(isIsoDate, "Вкажіть дату замовлення.");

/** Ціна за кг: число, текст («60,50») або `null` («порахувати за прайсом»). Перевіряє `parsePricePerKg`. */
const priceField = z.union([z.string(), z.number()]).nullable().optional();

const boxLineSchema = z.object({
  boxTypeId: optionalUuid,
  clientOwnBoxId: optionalUuid,
  count: z
    .number("Кількість боксів має бути числом.")
    .int("Кількість боксів має бути цілою.")
    .min(1, "Кількість боксів від 1.")
    .max(10_000, "Забагато боксів: перевірте число."),
});

const depositOutcomeSchema = z.enum(["returned", "kept"], "Невідома позначка застави.");

const rentBoxSchema = z.object({
  boxTypeId: uuid,
  count: z
    .number("Кількість боксів в оренду має бути числом.")
    .int("Кількість боксів в оренду має бути цілою.")
    .min(1, "Кількість боксів в оренду від 1.")
    .max(10_000, "Забагато боксів в оренду: перевірте число."),
});

const boxSaleSchema = z.object({
  boxTypeId: uuid,
  qty: z
    .number("Кількість боксів має бути числом.")
    .int("Кількість боксів має бути цілою.")
    .min(1, "Кількість боксів від 1.")
    .max(10_000, "Забагато боксів: перевірте число."),
  price: z.union([z.string(), z.number()]).nullable().optional(),
});

/** Ще один вид льоду в замовленні (D269); перший задають поля `iceTypeId`, `kgSold`, `price`. */
const extraIceSchema = z.object({
  iceTypeId: uuid,
  kgSold: kgField,
  kgToProduce: kgField.optional(),
  price: priceField,
});

const optionalFields = z
  .object({
    iceTypeId: optionalUuid,
    /** Інші види льоду, крім першого (D269): набір замінюється повністю. */
    extraIce: z
      .array(extraIceSchema)
      .max(MAX_ICE_LINES - 1, "Забагато видів льоду.")
      .optional(),
    kgSold: kgField,
    kgToProduce: kgField,
    sourceId: optionalUuid,
    deliveryMethod: z.enum(deliveryMethod.enumValues, "Оберіть спосіб доставки зі списку."),
    /** Лише для Нової Пошти: на відділення чи кур'єром. */
    /** Товари без типів (рідкий азот та інші, D174, D176): код, кількість, ціна (порожня: з прайсу). */
    products: z
      .array(
        z.object({
          code: z.string().trim().min(1, "Оберіть товар.").max(60),
          qty: z.union([z.string(), z.number()]),
          price: z.union([z.string(), z.number()]).nullable().optional(),
        }),
      )
      .max(10, "Забагато товарів.")
      .optional(),
    /** Бокси на продаж (позиції замовлення, D174); можна без льоду. */
    boxSales: z.array(boxSaleSchema).max(10, "Забагато видів боксів на продаж.").optional(),
    /** Тара рядками (D164, 20.11.2026); без неї діють поля `boxTypeId`, `boxCount`, `clientOwnBoxId`. */
    boxes: z.array(boxLineSchema).max(20, "Забагато рядків тари.").optional(),
    /** Наші бокси в оренду (D363): вид і кількість. Оренду рахує сервер за ціною клієнта чи прайсом. */
    rentBoxes: z.array(rentBoxSchema).max(20, "Забагато рядків оренди.").optional(),
    /** Сума оренди боксів, грн, якщо її виправили (D268, D363): порожньо чи нуль — без виправлення. */
    rentPrice: z.union([z.string(), z.number()]).nullable().optional(),
    /**
     * Сума застави за орендовані бокси, грн, якщо її виправили (D365): порожньо — за прайсом застави,
     * нуль — без застави.
     */
    depositPrice: z.union([z.string(), z.number()]).nullable().optional(),
    /** Платна доставка, грн (D235): порожньо чи нуль означає, що її немає. */
    deliveryPrice: z.union([z.string(), z.number()]).nullable().optional(),
    npDeliveryKind: z
      .enum(npDeliveryKind.enumValues, "Оберіть вид відправки Новою Поштою.")
      .nullable()
      .optional(),
    /** Хто платить Новій Пошті за доставку (D356); для інших способів завжди одержувач. */
    npPayer: z.enum(npPayer.enumValues, "Оберіть, хто платить за доставку.").optional(),
    addressId: optionalUuid,
    deliveryText: textField(500, "Текст доставки надто довгий."),
    timeWindow: textField(50, "Вікно часу надто довге."),
    recipientName: textField(100, "Ім'я отримувача надто довге."),
    recipientPhone: z.string().nullable().optional(),
    boxTypeId: optionalUuid,
    /** Бокс клієнта з його картки (D164). */
    clientOwnBoxId: optionalUuid,
    boxCount: z
      .number("Кількість тари має бути числом.")
      .int("Кількість тари має бути цілою.")
      .min(0, "Кількість тари не може бути від'ємною.")
      .max(10_000, "Забагато тари: перевірте число."),
    boxOwnership: z.enum(boxOwnership.enumValues, "Оберіть, чия тара."),
    paymentKind: z.enum(paymentKind.enumValues, "Оберіть спосіб оплати зі списку."),
    comment: textField(2000, "Коментар надто довгий."),
    internalComment: textField(2000, "Внутрішній коментар надто довгий."),
  })
  .partial();

const createOrderSchema = optionalFields.extend({
  clientId: uuid,
  locationId: uuid,
  orderDate: dateField,
  price: priceField,
  /** Додаткові позиції («Доставка», «Продаж боксу», «Інше»), що створюються разом із замовленням. */
  items: z.array(newItemSchema).max(20, "Забагато додаткових позицій.").optional(),
});

const updateOrderSchema = optionalFields.extend({
  clientId: uuid.optional(),
  locationId: uuid.optional(),
  orderDate: dateField.optional(),
  price: priceField,
  /** «Виготовити» по видах льоду з екрана цеху (D269): права ті самі, що на `kgToProduce`. */
  produceByType: z
    .array(z.object({ iceTypeId: uuid, kgToProduce: kgField }))
    .max(MAX_ICE_LINES)
    .optional(),
});

export type CreateOrderInput = z.input<typeof createOrderSchema>;
export type UpdateOrderInput = z.input<typeof updateOrderSchema>;

/** Поля, які належать до «основних» (D58): клієнт, дата, лід, кг, доставка, адреса, тара, оплата. */
const CORE_KEYS = [
  "clientId",
  "locationId",
  "orderDate",
  "iceTypeId",
  "kgSold",
  "extraIce",
  "sourceId",
  "deliveryMethod",
  "deliveryPrice",
  "rentPrice",
  "rentBoxes",
  "depositPrice",
  "npDeliveryKind",
  "npPayer",
  "addressId",
  "deliveryText",
  "timeWindow",
  "recipientName",
  "recipientPhone",
  "boxTypeId",
  "boxes",
  "boxSales",
  "products",
  "clientOwnBoxId",
  "boxCount",
  "boxOwnership",
  "paymentKind",
] as const;

// ---------------------------------------------------------------------------------------------
// Допоміжне: довідники, клієнт, надбавка
// ---------------------------------------------------------------------------------------------

/**
 * Замовлення за ідентифікатором. Видалена чернетка вважається неіснуючою, а з `actor` ще й замовлення
 * чужої локації (D441).
 */
export async function loadOrderRow(
  db: AnyPgDatabase,
  orderId: string,
  actor?: AppUser,
): Promise<OrderRow> {
  const id = parseInput(uuid, orderId);
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), isNull(orders.deletedAt)))
    .limit(1);
  if (!row) throw new ValidationError(ORDER_NOT_FOUND);
  if (actor) requireVisibleOrder(actor, row.locationId);
  return row;
}

type ClientContext = {
  markupOverride: number | null;
  isPlaceholder: boolean;
  /** Лід клієнту продаємо й дробовими кг (D354). */
  fractionalKg: boolean;
};

const WHOLE_KG_MESSAGE =
  "Лід цьому клієнту продаємо лише цілими кілограмами: вкажіть ціле число. Дробові кг вмикаються в картці клієнта.";

/** Кілограми із поля (`"4.500"`) цілі? */
function isWholeKg(value: string): boolean {
  return Number.isInteger(parseDecimal(value));
}

/**
 * Дробові кілограми лише клієнтам із позначкою «Дробові кілограми» (D354); решта, як і раніше, лише
 * цілі (D53). Порожні значення (поле не змінювали) не перевіряємо.
 */
function assertKgAllowed(fractionalKg: boolean, values: (string | null | undefined)[]) {
  if (fractionalKg) return;
  if (values.some((value) => value != null && !isWholeKg(value))) {
    throw new ValidationError(WHOLE_KG_MESSAGE);
  }
}

/** Позначка «Дробові кілограми» клієнта; видалений клієнт теж (замовлення лишаються редагованими). */
async function loadFractionalKg(db: AnyPgDatabase, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ fractionalKg: clients.fractionalKg })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  return row?.fractionalKg ?? false;
}

async function loadClientContext(db: AnyPgDatabase, clientId: string): Promise<ClientContext> {
  const [row] = await db
    .select({
      deletedAt: clients.deletedAt,
      markup: clients.markupPercentOverride,
      isPlaceholder: clients.isPlaceholder,
      fractionalKg: clients.fractionalKg,
    })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!row) throw new ValidationError("Клієнта не знайдено.");
  if (row.deletedAt) throw new ValidationError("Клієнта видалено: нове замовлення не створити.");
  return {
    markupOverride: row.markup === null ? null : parseDecimal(row.markup),
    isPlaceholder: row.isPlaceholder,
    fractionalKg: row.fractionalKg,
  };
}

async function assertActiveLocation(db: AnyPgDatabase, locationId: string) {
  const [row] = await db
    .select({ isActive: locations.isActive })
    .from(locations)
    .where(eq(locations.id, locationId))
    .limit(1);
  if (!row) throw new ValidationError("Локацію не знайдено.");
  if (!row.isActive) throw new ValidationError("Ця локація вимкнена.");
}

/** Назва типу льоду; прихований тип (D247) дозволено лише тоді, коли він уже стоїть у замовленні. */
async function loadIceTypeName(
  db: AnyPgDatabase,
  iceTypeId: string,
  allowHidden = false,
): Promise<string> {
  const [row] = await db
    .select({ name: iceTypes.name, isActive: iceTypes.isActive })
    .from(iceTypes)
    .where(eq(iceTypes.id, iceTypeId))
    .limit(1);
  if (!row) throw new ValidationError("Тип льоду не знайдено.");
  if (!row.isActive && !allowHidden) {
    throw new ValidationError("Цей тип льоду приховано: оберіть інший.");
  }
  return row.name;
}

async function assertExists(
  db: AnyPgDatabase,
  table: typeof boxTypes | typeof orderSources,
  id: string | null | undefined,
  message: string,
) {
  if (!id) return;
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.id, id)).limit(1);
  if (!row) throw new ValidationError(message);
}

async function assertAddressOfClient(
  db: AnyPgDatabase,
  addressId: string | null | undefined,
  clientId: string,
) {
  if (!addressId) return;
  const [row] = await db
    .select({ clientId: clientAddresses.clientId })
    .from(clientAddresses)
    .where(eq(clientAddresses.id, addressId))
    .limit(1);
  if (!row || row.clientId !== clientId) {
    throw new ValidationError("Адреса не належить цьому клієнту.");
  }
}

/**
 * Для Нової Пошти вид відправки й отримувач беруться з вибраної збереженої адреси (20.11.2026):
 * адреса «для кур'єра» дає кур'єрську відправку, інша відправку на відділення чи поштомат.
 */
async function npFactsOfAddress(
  db: AnyPgDatabase,
  addressId: string | null | undefined,
): Promise<{
  kind: "warehouse" | "courier";
  addressKind: string;
  recipientName: string | null;
  recipientPhone: string | null;
} | null> {
  if (!addressId) return null;
  const [row] = await db
    .select({
      kind: clientAddresses.kind,
      recipientName: clientAddresses.recipientName,
      recipientPhone: clientAddresses.recipientPhone,
    })
    .from(clientAddresses)
    .where(eq(clientAddresses.id, addressId))
    .limit(1);
  if (!row) return null;
  return {
    kind: row.kind === "np_address" ? "courier" : "warehouse",
    addressKind: row.kind,
    recipientName: row.recipientName,
    recipientPhone: row.recipientPhone,
  };
}

function parsePhone(input: string | null | undefined): string | null {
  if (input === null || input === undefined || input.trim() === "") return null;
  const phone = normalizePhone(input);
  if (!phone) {
    throw new ValidationError("Не вдалося розпізнати телефон. Вкажіть, наприклад, 050 123 45 67.");
  }
  return phone;
}

/** Ціна за прайсом (D52) і надбавка (D53) для замовлення; `price` `null`, якщо ціни немає ніде. */
async function autoValues(
  db: AnyPgDatabase,
  input: {
    clientId: string;
    iceTypeId: string | null;
    /** Локація замовлення: від неї залежить індивідуальна ціна клієнта (D308). */
    locationId: string;
    orderDate: string;
    deliveryMethod: string;
    kgSold: number;
    boxLines: BoxLine[];
  },
) {
  const client = await loadClientContext(db, input.clientId);
  const maxKg = await linesCapacity(db, input.boxLines);
  const resolved = input.iceTypeId
    ? await resolvePrice(db, {
        clientId: input.clientId,
        iceTypeId: input.iceTypeId,
        locationId: input.locationId,
        date: input.orderDate,
      })
    : null;
  const percent = suggestMarkupPercent({ clientOverridePercent: client.markupOverride });
  return {
    price: resolved?.pricePerKg ?? null,
    percent,
    kgToProduce: computeKgToProduce(input.kgSold, percent, maxKg),
  };
}

/** Окрема надбавка клієнта для підказки у формі замовлення (`order-form.ts`). */
export async function loadMarkupContext(db: AnyPgDatabase, clientId: string) {
  return loadClientContext(db, clientId);
}

/**
 * Чи записане «виготовити» досі є підказкою: виправлене вручну не перераховується (D53). Лише для
 * замовлення з одним видом льоду; для кількох це `suggestedFlags`.
 */
async function isProduceSuggested(db: AnyPgDatabase, order: OrderRow, lines: BoxLine[]) {
  const suggestion = computeKgToProduce(
    parseDecimal(order.kgSold),
    parseDecimal(order.markupPercentApplied ?? "0"),
    await linesCapacity(db, lines),
  );
  return parseDecimal(order.kgToProduce) === suggestion;
}

/** Що формі зміни треба знати, щоб показати «виготовити» так, як його запише сервер (D53). */
export type EditProduceContext = {
  /** Записане число досі є підказкою: його перерахують, коли зміняться кг, тара, клієнт чи доставка. */
  suggested: boolean;
  /** Те саме по видах льоду, коли їх кілька (D269): id виду → чи це підказка. */
  suggestedByType?: Record<string, boolean>;
  /** Надбавка в картці клієнта зараз: з нею рахуватиметься нова підказка. */
  markupPercent: number;
  /** Клієнту можна дробові кг (D354). */
  fractionalKg: boolean;
};

export async function getEditProduceContext(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<EditProduceContext> {
  const order = await loadOrderRow(db, orderId, actor);
  requirePermission(actor, "orders", "write", { recordLocationId: order.locationId });
  // Не `loadClientContext`: видалений клієнт не має заважати відкрити форму.
  const [client] = await db
    .select({ markup: clients.markupPercentOverride, fractionalKg: clients.fractionalKg })
    .from(clients)
    .where(eq(clients.id, order.clientId))
    .limit(1);
  const boxLines = await loadOrderBoxLines(db, order.id);
  const iceLines = await loadOrderIceLines(db, order);
  let suggested: boolean;
  let suggestedByType: Record<string, boolean> | undefined;
  if (iceLines.length > 1) {
    const flags = suggestedFlags(
      iceLines,
      parseDecimal(order.markupPercentApplied ?? "0"),
      await linesCapacity(db, boxLines),
    );
    suggested = flags[0]!;
    suggestedByType = Object.fromEntries(
      iceLines.map((line, index) => [line.iceTypeId ?? "", flags[index]!]),
    );
  } else {
    suggested = await isProduceSuggested(db, order, boxLines);
  }
  return {
    suggested,
    suggestedByType,
    markupPercent: suggestMarkupPercent({
      clientOverridePercent: client?.markup ? parseDecimal(client.markup) : null,
    }),
    fractionalKg: client?.fractionalKg ?? false,
  };
}

// ---------------------------------------------------------------------------------------------
// Створення
// ---------------------------------------------------------------------------------------------

export type CreatedOrder = { id: string; number: number | null };

/**
 * Створює чернетку (D52–D55): ціна береться за правилом B4 на дату виконання (або її вказує
 * менеджер вручну), «виготовити» рахується з надбавкою, позиція «Лід» створюється разом із
 * замовленням. Створюють власник і менеджер (D58). Ту саму функцію викличе й приймання заявок (B11).
 */
export async function createOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  input: CreateOrderInput,
  /**
   * `manual`: замовлення з форми, діють правила ТЗ 6.3 (дата, кг, спосіб оплати, джерело, Нова
   * Пошта). Чернетки з бота й сайту створюються без них. `npAddressPending`: позначка «адреса
   * потребує уточнення» (не зберігається: Нова Пошта без адреси й так не дає створити ТТН).
   */
  options: {
    manual?: boolean;
    npAddressPending?: boolean;
    now?: Date;
    /** Ціни оренди за бокс із заявки сайту: коли ні клієнт, ні прайс ціни не мають (D363). */
    rentFallback?: Record<string, number>;
    /** Застава за бокс із заявки сайту: коли в прайсі CRM застави немає (D365). */
    depositFallback?: Record<string, number>;
  } = {},
): Promise<CreatedOrder> {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  requireRole(actor, "owner", "manager");
  const data = parseInput(createOrderSchema, input);

  await assertActiveLocation(db, data.locationId);
  const iceTypeId = data.iceTypeId ?? null;
  const iceTypeName = iceTypeId ? await loadIceTypeName(db, iceTypeId) : null;
  await assertExists(db, orderSources, data.sourceId, "Джерело не знайдено.");
  await assertAddressOfClient(db, data.addressId, data.clientId);
  const ownership = data.boxOwnership ?? "ours";
  const legacyBox = {
    boxTypeId: data.boxTypeId ?? null,
    clientOwnBoxId: data.clientOwnBoxId ?? null,
    boxCount: data.boxCount ?? 0,
  };
  const boxLines = await normalizeBoxLines(db, {
    clientId: data.clientId,
    dropClientBoxes: !data.boxes && ownership !== "client",
    lines: data.boxes ?? legacyBoxLines(legacyBox),
  });
  // Чия тара: з рядків, якщо вони з форми (кожен рядок сам каже, чий він).
  const boxOwnershipValue = data.boxes
    ? await deriveBoxOwnership(db, boxLines, ownership)
    : ownership;
  const boxTotals = boxSummary(boxLines);
  // Кількість без типу (бот не впізнав тип тари) зберігаємо числом, щоб її не втратити.
  if (boxLines.length === 0 && !data.boxes) boxTotals.boxCount = legacyBox.boxCount;
  const npFacts =
    (data.deliveryMethod ?? "other") === "np" || data.deliveryMethod === "our_delivery"
      ? await npFactsOfAddress(db, data.addressId)
      : null;
  // Для Нової Пошти телефон отримувача береться з вибраної адреси, якщо його не вказано окремо.
  const recipientPhone = parsePhone(data.recipientPhone) ?? npFacts?.recipientPhone ?? null;

  const boxSales = await prepareBoxSales(db, data.boxSales ?? [], data.orderDate);
  const kgSold = data.kgSold ?? "0.000";
  const extraIce = data.extraIce ?? [];
  assertKgAllowed(await loadFractionalKg(db, data.clientId), [
    kgSold,
    data.kgToProduce,
    ...extraIce.flatMap((line) => [line.kgSold, line.kgToProduce]),
  ]);
  await assertIceLines(db, [{ iceTypeId, kgSold }, ...extraIce]);
  const totalKg = iceSummary(
    [{ iceTypeId, kgSold }, ...extraIce].map((line) => ({ ...line, kgToProduce: "0" })),
  ).kgSold;
  const method = data.deliveryMethod ?? "other";
  const productLines = await prepareProductLines(db, data.products ?? [], data.orderDate);
  const rentItems = await planBoxRent(db, {
    clientId: data.clientId,
    date: data.orderDate,
    boxes: data.rentBoxes ?? [],
    total: parseRentPrice(data.rentPrice),
    fallback: options.rentFallback,
  });
  const depositItems = await planBoxDeposit(db, {
    clientId: data.clientId,
    date: data.orderDate,
    boxes: data.rentBoxes ?? [],
    total: parseDepositPrice(data.depositPrice),
    fallback: options.depositFallback,
  });
  assertDeliveryAllowed(productLines, method);
  const deliveryPrice = parseDeliveryPrice(data.deliveryPrice);
  assertDeliveryPriceAllowed(deliveryPrice, method);
  if (options.manual) {
    assertOrderDateAllowed(actor.role, data.orderDate, options.now);
    assertManualOrder({
      kgSold: parseDecimal(totalKg),
      hasOtherGoods: boxSales.length > 0 || productLines.length > 0,
      paymentKind: data.paymentKind,
      sourceId: data.sourceId,
      deliveryMethod: method,
      addressId: data.addressId,
      addressKind: npFacts?.addressKind ?? null,
      npAddressPending: options.npAddressPending === true,
      recipientPhone,
    });
  }
  const auto = await autoValues(db, {
    clientId: data.clientId,
    iceTypeId,
    locationId: data.locationId,
    orderDate: data.orderDate,
    deliveryMethod: method,
    kgSold: parseDecimal(kgSold),
    boxLines,
  });

  const hasManualPrice = data.price !== undefined && data.price !== null;
  const price = hasManualPrice
    ? parsePricePerKg(data.price as string | number)
    : (auto.price ?? "0.00");

  // Рядки льоду (D269): перший із полів замовлення, решта зі своїми кг і цінами.
  const suggested = suggestProduce(
    [{ kgSold }, ...extraIce],
    auto.percent,
    await linesCapacity(db, boxLines),
  );
  const iceLines: IceLine[] = [
    {
      itemId: null,
      iceTypeId,
      iceTypeName,
      kgSold,
      kgToProduce: data.kgToProduce ?? suggested[0]!.toFixed(3),
      price,
      priceManual: hasManualPrice,
    },
  ];
  for (const [index, line] of extraIce.entries()) {
    const manual = line.price !== undefined && line.price !== null;
    const resolved = manual
      ? null
      : await resolvePrice(db, {
          clientId: data.clientId,
          iceTypeId: line.iceTypeId,
          locationId: data.locationId,
          date: data.orderDate,
        });
    iceLines.push({
      itemId: null,
      iceTypeId: line.iceTypeId,
      iceTypeName: await loadIceTypeName(db, line.iceTypeId),
      kgSold: line.kgSold,
      kgToProduce: line.kgToProduce ?? suggested[index + 1]!.toFixed(3),
      price: manual
        ? parsePricePerKg(line.price as string | number)
        : (resolved?.pricePerKg ?? "0.00"),
      priceManual: manual,
    });
  }
  const summary = iceSummary(iceLines);

  const iceProductId = await productIdByCode(db, "ice");

  return withActor(db, actor.id, async (tx) => {
    const [order] = await tx
      .insert(orders)
      .values({
        clientId: data.clientId,
        locationId: data.locationId,
        orderDate: data.orderDate,
        iceTypeId,
        sourceId: data.sourceId ?? null,
        kgSold: summary.kgSold,
        kgToProduce: summary.kgToProduce,
        markupPercentApplied: auto.percent.toFixed(2),
        priceManual: hasManualPrice,
        deliveryMethod: method,
        npDeliveryKind:
          method === "np" ? (npFacts?.kind ?? data.npDeliveryKind ?? "warehouse") : null,
        npPayer: method === "np" ? (data.npPayer ?? "Recipient") : "Recipient",
        addressId: data.addressId ?? null,
        deliveryText: data.deliveryText ?? null,
        timeWindow: data.timeWindow ?? null,
        recipientName: data.recipientName ?? npFacts?.recipientName ?? null,
        recipientPhone,
        boxTypeId: boxTotals.boxTypeId,
        clientOwnBoxId: boxTotals.clientOwnBoxId,
        boxCount: boxTotals.boxCount,
        boxOwnership: boxOwnershipValue,
        paymentKind: data.paymentKind ?? "unknown",
        comment: data.comment ?? null,
        internalComment: data.internalComment ?? null,
      })
      .returning({ id: orders.id, number: orders.number });

    await saveOrderBoxLines(tx, order!.id, boxLines);
    await saveIceLines(tx, order!.id, iceLines, iceProductId);
    await saveBoxSaleItems(tx, order!.id, boxSales);
    if (productLines.length > 0) await saveProductLines(tx, order!.id, productLines);
    if (deliveryPrice !== null) await saveDeliveryItem(tx, order!.id, deliveryPrice);
    if (rentItems.length > 0) await replaceBoxRent(tx, order!.id, rentItems);
    if (depositItems.length > 0) await replaceBoxDeposit(tx, order!.id, depositItems);
    for (const item of data.items ?? []) {
      await tx.insert(orderItems).values({
        orderId: order!.id,
        kind: item.kind,
        title: item.title,
        qty: String(item.qty),
        unit: item.unit ?? DEFAULT_UNIT[item.kind],
        price: String(item.price ?? 0),
        boxTypeId: item.boxTypeId ?? null,
      });
    }
    return order!;
  });
}

// ---------------------------------------------------------------------------------------------
// Зміна
// ---------------------------------------------------------------------------------------------

/**
 * Клієнта замовлення виправили, а бокси вже видано: вони в нового клієнта, тож борг переходить за
 * ним (D430). Історію бокса не переписуємо, додаємо примітку.
 */
async function moveIssuedBoxes(
  tx: AnyPgDatabase,
  input: { orderId: string; clientId: string; actor: AppUser },
): Promise<void> {
  const moved = await tx
    .update(boxes)
    .set({ currentClientId: input.clientId })
    .where(and(eq(boxes.currentOrderId, input.orderId), eq(boxes.status, "at_client")))
    .returning({ id: boxes.id, locationId: boxes.locationId });
  if (moved.length === 0) return;
  const occurredAt = new Date();
  await tx.insert(boxEvents).values(
    moved.map((box) => ({
      boxId: box.id,
      event: "note" as const,
      orderId: input.orderId,
      clientId: input.clientId,
      locationId: input.actor.locationId ?? box.locationId,
      actorId: input.actor.id,
      occurredAt,
      note: "У замовленні змінили клієнта: бокс числиться за новим",
    })),
  );
}

/**
 * «Дані отримувача» з екрана накладних (D437): доки ТТН немає, ім'я й телефон одержувача виправляє
 * кожен, хто її створює, зокрема старший локації й менеджер у запакованому замовленні.
 */
async function canFixRecipient(
  db: AnyPgDatabase,
  actor: AppUser,
  order: OrderRow,
): Promise<boolean> {
  if (order.deliveryMethod !== "np" || !can(actor, "shipments", "write")) return false;
  if (!(SHIPMENT_ORDER_STATUSES as readonly string[]).includes(order.status)) return false;
  const [shipment] = await db
    .select({ npRef: shipments.npRef })
    .from(shipments)
    .where(eq(shipments.orderId, order.id));
  return !shipment?.npRef;
}

/**
 * Змінює поля замовлення за правилами D58: доки не запаковане, основні поля вільно (власник,
 * менеджер, D384), у запакованому лише власник із приміткою (`options.note`), далі не міняються.
 * «Виготовити» і коментарі мають окремі права (старший локації своєї локації). Ціна в чернетці
 * вільно, після підтвердження лише через `changeOrderPrice`.
 */
export async function updateOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  patch: UpdateOrderInput,
  /**
   * `manual`: зміна з форми, нова дата перевіряється за ТЗ 6.3 (№5), а Нова Пошта за D260; чернетки
   * з бота ні. `npAddressPending`: позначка «адреса потребує уточнення», як при створенні.
   */
  options: { note?: string; manual?: boolean; npAddressPending?: boolean; now?: Date } = {},
): Promise<void> {
  const data = parseInput(updateOrderSchema, patch);
  const order = await loadOrderRow(db, orderId, actor);
  requirePermission(actor, "orders", "write", { recordLocationId: order.locationId });
  const policy = editPolicy(order.status, actor.role);

  const changed = Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  ) as typeof data;
  // Види льоду (D269). Коли вид один і буде один, усе працює полями замовлення.
  const currentIce = await loadOrderIceLines(db, order);
  const severalIce = currentIce.length > 1 || (changed.extraIce?.length ?? 0) > 0;
  if (!severalIce) {
    delete changed.extraIce;
    const own = changed.produceByType?.find((entry) => entry.iceTypeId === order.iceTypeId);
    if (own) changed.kgToProduce = own.kgToProduce;
    delete changed.produceByType;
  }
  // Форма надсилає клієнта завжди, коли його можна вибрати: той самий клієнт це не зміна.
  if (changed.clientId === order.clientId) delete changed.clientId;
  // Дату перевіряємо лише тоді, коли її справді змінюють (старі замовлення лишаються редагованими).
  const dateChanged = changed.orderDate !== undefined && changed.orderDate !== order.orderDate;
  const keys = Object.keys(changed);
  if (keys.length === 0) return;
  const touches = (...names: string[]) => names.some((name) => name in changed);

  if (options.manual && dateChanged) {
    assertOrderDateAllowed(actor.role, changed.orderDate!, options.now);
  }
  if (changed.paymentKind === "unknown" && order.paymentKind !== "unknown") {
    throw new ValidationError("Оберіть спосіб оплати.");
  }

  const recipientOnly =
    keys.every((key) => key === "recipientName" || key === "recipientPhone") &&
    (await canFixRecipient(db, actor, order));
  if (touches(...CORE_KEYS) && !recipientOnly) {
    if (policy.core === "none") throw new ForbiddenError("Ці поля вже не можна змінювати.");
    if (policy.core === "owner_note" && !options.note?.trim()) {
      throw new ValidationError("Замовлення вже запаковане: вкажіть причину зміни.");
    }
  }
  const touchesPrice =
    touches("price") ||
    (changed.extraIce ?? []).some((line) => line.price !== undefined && line.price !== null);
  if (touchesPrice) {
    if (policy.price === "none") throw new ForbiddenError("Ціну замовлення змінити не можна.");
    if (policy.price === "override") {
      throw new ValidationError(
        "Замовлення підтверджене: ціну змінює власник через «Змінити ціну» з приміткою.",
      );
    }
  }
  if (touches("kgToProduce", "produceByType") && !policy.produce) {
    throw new ForbiddenError("Кількість для виробництва змінити не можна.");
  }
  if (touches("comment") && !policy.comment) {
    throw new ForbiddenError("Коментар змінити не можна.");
  }
  if (touches("internalComment") && !policy.internalComment) {
    throw new ForbiddenError("Внутрішній коментар змінити не можна.");
  }

  const clientId = changed.clientId ?? order.clientId;
  const locationId = changed.locationId ?? order.locationId;
  // Записане раніше число не заважає зберегти інші поля: перевіряємо лише нові кілограми. Новий
  // клієнт має прийняти й записані (D354).
  const clientSwitched = touches("clientId");
  assertKgAllowed(await loadFractionalKg(db, clientId), [
    clientSwitched || changed.kgSold !== order.kgSold ? (changed.kgSold ?? order.kgSold) : null,
    changed.kgToProduce !== order.kgToProduce ? changed.kgToProduce : null,
    ...(changed.extraIce ?? []).flatMap((line) => [line.kgSold, line.kgToProduce]),
    ...(changed.produceByType ?? []).map((entry) => entry.kgToProduce),
  ]);
  if (touches("locationId")) await assertActiveLocation(db, locationId);
  const newClient = touches("clientId") ? await loadClientContext(db, clientId) : null;
  const iceTypeId = "iceTypeId" in changed ? (changed.iceTypeId ?? null) : order.iceTypeId;
  const iceTypeName = touches("iceTypeId")
    ? iceTypeId
      ? await loadIceTypeName(db, iceTypeId, iceTypeId === order.iceTypeId)
      : null
    : undefined;
  if (touches("boxTypeId"))
    await assertExists(db, boxTypes, changed.boxTypeId, "Тип тари не знайдено.");
  if (touches("sourceId"))
    await assertExists(db, orderSources, changed.sourceId, "Джерело не знайдено.");
  if (touches("addressId", "clientId")) {
    const addressId = "addressId" in changed ? changed.addressId : order.addressId;
    await assertAddressOfClient(db, addressId, clientId);
  }

  const set: Partial<typeof orders.$inferInsert> = {};
  for (const key of keys) {
    if (key === "price") continue;
    if (key === "recipientPhone") set.recipientPhone = parsePhone(changed.recipientPhone);
    else (set as Record<string, unknown>)[key] = (changed as Record<string, unknown>)[key] ?? null;
  }
  // Поля, що не можуть бути порожніми, при `null` лишаємо без змін.
  for (const key of [
    "clientId",
    "locationId",
    "orderDate",
    "kgSold",
    "kgToProduce",
    "deliveryMethod",
    "boxCount",
    "boxOwnership",
    "paymentKind",
  ] as const) {
    if (set[key] === null) delete set[key];
  }

  // Тара рядками (D164): нові рядки з форми, або один рядок зі старих полів, або наявні рядки, коли
  // змінили лише клієнта чи чию тару. Бокси клієнта лишаються тільки для клієнтської тари й свого
  // клієнта; підсумок у колонках замовлення рахуємо тут.
  const boxOwnershipValue = changed.boxOwnership ?? order.boxOwnership;
  let boxLines: BoxLine[] | null = null;
  if (touches("boxes", "boxTypeId", "clientOwnBoxId", "boxCount", "boxOwnership", "clientId")) {
    let base: BoxLineInput[];
    let legacyCount: number | null = null;
    if ("boxes" in changed) {
      base = changed.boxes ?? [];
    } else if (touches("boxTypeId", "clientOwnBoxId", "boxCount")) {
      const legacy = {
        boxTypeId: "boxTypeId" in changed ? (changed.boxTypeId ?? null) : order.boxTypeId,
        clientOwnBoxId:
          "clientOwnBoxId" in changed ? (changed.clientOwnBoxId ?? null) : order.clientOwnBoxId,
        boxCount: changed.boxCount ?? order.boxCount,
      };
      base = legacyBoxLines(legacy);
      if (base.length === 0) legacyCount = legacy.boxCount;
    } else {
      base = await loadOrderBoxLines(db, order.id);
    }
    if (touches("clientId") && !("boxes" in changed)) base = base.filter((l) => !l.clientOwnBoxId);
    boxLines = await normalizeBoxLines(db, {
      clientId,
      dropClientBoxes: !("boxes" in changed) && boxOwnershipValue !== "client",
      lines: base,
    });
    if ("boxes" in changed && !("boxOwnership" in changed)) {
      const derived = await deriveBoxOwnership(db, boxLines, boxOwnershipValue);
      if (derived !== order.boxOwnership) set.boxOwnership = derived;
    }
    const totals = boxSummary(boxLines);
    if (legacyCount !== null) totals.boxCount = legacyCount;
    set.boxTypeId = totals.boxTypeId;
    set.clientOwnBoxId = totals.clientOwnBoxId;
    set.boxCount = totals.boxCount;
  }
  delete (set as Record<string, unknown>).boxes;
  delete (set as Record<string, unknown>).boxSales;
  delete (set as Record<string, unknown>).products;
  delete (set as Record<string, unknown>).deliveryPrice;
  delete (set as Record<string, unknown>).rentPrice;
  delete (set as Record<string, unknown>).rentBoxes;
  delete (set as Record<string, unknown>).depositPrice;
  delete (set as Record<string, unknown>).extraIce;
  delete (set as Record<string, unknown>).produceByType;

  // Вид відправки Новою Поштою: з вибраної збереженої адреси (кур'єр чи відділення), а для інших
  // способів знімаємо. Отримувача підставляємо з адреси, якщо його не вказано.
  let addressKind: string | null = null;
  {
    const method = changed.deliveryMethod ?? order.deliveryMethod;
    if (method !== "np" && order.npDeliveryKind !== null) set.npDeliveryKind = null;
    // Платник доставки лише для Нової Пошти (D356): з іншим способом повертаємо типового.
    if (method !== "np") {
      if (order.npPayer !== "Recipient") set.npPayer = "Recipient";
      else delete set.npPayer;
    }
    if (method === "np" || method === "our_delivery") {
      const addressId = "addressId" in changed ? changed.addressId : order.addressId;
      const facts = await npFactsOfAddress(db, addressId);
      addressKind = facts?.addressKind ?? null;
      // Вільний текст адреси (D300): зі зміною способу чи адреси він лишився б від заявки («Київ,
      // відділення № 63») і показувався б цеху та водієві замість вибраної адреси. Прибираємо його,
      // коли спосіб чи адресу справді змінили на збережену адресу й текст у цій самій правці не
      // задали. Форма для Нової Пошти тексту не має, для власної доставки (D306) надсилає його
      // порожнім, коли вибрано адресу зі списку.
      const methodChanged =
        changed.deliveryMethod !== undefined && changed.deliveryMethod !== order.deliveryMethod;
      const addressChanged =
        "addressId" in changed && (changed.addressId ?? null) !== order.addressId;
      if (
        addressId &&
        (methodChanged || addressChanged) &&
        order.deliveryText &&
        !("deliveryText" in changed)
      ) {
        set.deliveryText = null;
      }
      if (method === "np") {
        const kind =
          facts?.kind ??
          ("npDeliveryKind" in changed ? changed.npDeliveryKind : order.npDeliveryKind) ??
          "warehouse";
        if (kind !== order.npDeliveryKind) set.npDeliveryKind = kind;
      }
      if (
        facts?.recipientName &&
        touches("addressId") &&
        !changed.recipientName &&
        !("recipientName" in changed && changed.recipientName === null)
      ) {
        set.recipientName = facts.recipientName;
      }
      if (
        facts?.recipientPhone &&
        touches("addressId") &&
        !changed.recipientPhone &&
        !("recipientPhone" in changed && changed.recipientPhone === null)
      ) {
        set.recipientPhone = facts.recipientPhone;
      }
    }
  }

  const kgSold = changed.kgSold ?? order.kgSold;
  const deliveryMethodValue = changed.deliveryMethod ?? order.deliveryMethod;
  const orderDate = changed.orderDate ?? order.orderDate;
  // Порівнюємо підсумок із записаним, а не надіслані поля: форма надсилає адресу й телефон завжди.
  if (options.manual) {
    assertManualNpChange(
      order,
      {
        deliveryMethod: deliveryMethodValue,
        addressId: "addressId" in set ? (set.addressId ?? null) : order.addressId,
        addressKind,
        recipientPhone:
          "recipientPhone" in set ? (set.recipientPhone ?? null) : order.recipientPhone,
      },
      options.npAddressPending === true,
    );
  }
  // Бокси на продаж: позиції замовлення замінюємо повністю (ціни з прайсу боксів на дату замовлення).
  const productsPrepared =
    "products" in changed
      ? await prepareProductLines(
          db,
          changed.products ?? [],
          orderDate,
          await productIdsOf(db, order.id),
        )
      : undefined;
  // Азот поштою не відправляємо: перевіряємо нові позиції й наявні, якщо змінюють спосіб доставки.
  if (productsPrepared !== undefined || touches("deliveryMethod")) {
    assertDeliveryAllowed(
      productsPrepared !== undefined ? productsPrepared : await existingProductLines(db, order.id),
      changed.deliveryMethod ?? order.deliveryMethod,
    );
  }
  const boxSalesPrepared =
    "boxSales" in changed ? await prepareBoxSales(db, changed.boxSales ?? [], orderDate) : null;
  // Платна доставка (D235). Перехід на Нову Пошту чи самовивіз знімає її сам; `undefined`: не чіпаємо.
  let deliveryPrice: string | null | undefined;
  if ("deliveryPrice" in changed) {
    deliveryPrice = parseDeliveryPrice(changed.deliveryPrice);
    assertDeliveryPriceAllowed(deliveryPrice, deliveryMethodValue);
  } else if (
    deliveryMethodValue !== order.deliveryMethod &&
    !canChargeDelivery(deliveryMethodValue)
  ) {
    deliveryPrice = null;
  }

  // Оренда боксів (D268, D363): `undefined` означає, що форма її не надсилала. Рядки оренди з
  // форми перераховують її за ціною клієнта чи прайсом; сама сума лише виправляє записану.
  const rentPrice = "rentPrice" in changed ? parseRentPrice(changed.rentPrice) : undefined;
  // У чернетці змінили клієнта чи дату, а оренду не надіслали: умови оренди в кожного клієнта свої,
  // тож рахуємо її наново, крім сум, вписаних вручну.
  const ownRent =
    order.status === "draft" && touches("clientId", "orderDate") && !("rentBoxes" in changed)
      ? await loadRentTerms(db, order, boxLines ?? (await loadOrderBoxLines(db, order.id)))
      : null;
  const rentBoxes = "rentBoxes" in changed ? (changed.rentBoxes ?? []) : ownRent?.rentBoxes;
  // Сума без рядків оренди лише виправляє записану (`saveBoxRent`, `saveBoxDepositTotal`).
  const plansRent = rentBoxes !== undefined && !(ownRent && rentPrice !== undefined);
  const rentItems = plansRent
    ? await planBoxRent(db, {
        clientId,
        date: orderDate,
        boxes: rentBoxes,
        total: rentPrice ?? ownRent?.rentPrice ?? null,
      })
    : undefined;
  // Застава (D365) іде за орендованими боксами: рядки оренди з форми перераховують і її, а сама
  // сума лише виправляє записану.
  const depositPrice =
    "depositPrice" in changed ? parseDepositPrice(changed.depositPrice) : undefined;
  const plansDeposit = rentBoxes !== undefined && !(ownRent && depositPrice !== undefined);
  const depositItems = plansDeposit
    ? await planBoxDeposit(db, {
        clientId,
        date: orderDate,
        boxes: rentBoxes,
        total: depositPrice ?? ownRent?.depositPrice ?? null,
      })
    : undefined;

  // Ціна: вручну або за прайсом, доки замовлення чернетка (D52).
  let priceManual = order.priceManual;
  let itemPrice: string | undefined;
  if ("price" in changed) {
    if (changed.price === null) priceManual = false;
    else {
      priceManual = true;
      itemPrice = parsePricePerKg(changed.price as string | number);
    }
  }
  const mustResolve =
    !severalIce &&
    order.status === "draft" &&
    !priceManual &&
    (touches("iceTypeId", "orderDate", "clientId", "locationId") || changed.price === null);
  if (mustResolve) {
    const resolved = iceTypeId
      ? await resolvePrice(db, { clientId, iceTypeId, locationId, date: orderDate })
      : null;
    itemPrice = resolved?.pricePerKg ?? "0.00";
  }
  // Лід додали в уже підтверджене замовлення, де його не було (лише бокси чи товар): фіксованої ціни
  // ще немає, тож беремо її з прайсу одразу, як для доданого виду льоду (D269, D384).
  const hadIce =
    order.iceTypeId !== null &&
    (parseDecimal(order.kgSold) > 0 || parseDecimal(order.pricePerKgSnapshot ?? "0") > 0);
  if (
    !severalIce &&
    order.status !== "draft" &&
    !hadIce &&
    iceTypeId !== null &&
    parseDecimal(kgSold) > 0
  ) {
    const manual = priceManual ? currentIce[0]?.price : undefined;
    const price =
      manual && parseDecimal(manual) > 0
        ? manual
        : (await resolvePrice(db, { clientId, iceTypeId, locationId, date: orderDate }))
            ?.pricePerKg;
    if (!price || !(parseDecimal(price) > 0)) {
      throw new ValidationError(
        "Немає ціни для цього типу льоду: внесіть її в прайс чи в картку клієнта.",
      );
    }
    itemPrice = price;
    set.pricePerKgSnapshot = price;
  }
  if ("price" in changed) set.priceManual = priceManual;
  // Чернетка з сайту: щойно менеджер зберіг форму з обраним складом, позначку знято (D152).
  const draftPayload = order.draftPayload as {
    locationPending?: boolean;
    isPlaceholder?: boolean;
    unclear?: string[];
  } | null;
  const locationChosen = touches("locationId") && draftPayload?.locationPending === true;
  // Менеджер вибрав справжнього клієнта: пункт «Клієнта не визначено» більше не потрібен.
  const clientChosen = newClient !== null && !newClient.isPlaceholder;
  if (draftPayload && (locationChosen || clientChosen)) {
    set.draftPayload = {
      ...draftPayload,
      ...(locationChosen ? { locationPending: false } : {}),
      ...(clientChosen ? { isPlaceholder: false } : {}),
      unclear: (draftPayload.unclear ?? []).filter(
        (line) =>
          !(locationChosen && line === LOCATION_PENDING_NOTE) &&
          !(clientChosen && isNoClientNote(line)),
      ),
    };
  }

  // «Виготовити»: перераховуємо лише коли змінилось те, від чого залежить підказка, і лише якщо воно
  // було підказаним, а не виправленим вручну (D53). Інакше нова надбавка з картки клієнта переписала б
  // його при будь-якому збереженні форми.
  const oldLines = await loadOrderBoxLines(db, order.id);
  const inputsChanged = produceInputsChanged(
    {
      clientId: order.clientId,
      kgSold: order.kgSold,
      deliveryMethod: order.deliveryMethod,
      boxes: oldLines,
    },
    { clientId, kgSold, deliveryMethod: deliveryMethodValue, boxes: boxLines ?? oldLines },
  );
  if (
    !severalIce &&
    !touches("kgToProduce") &&
    inputsChanged &&
    (await isProduceSuggested(db, order, oldLines))
  ) {
    const auto = await autoValues(db, {
      clientId,
      iceTypeId,
      locationId,
      orderDate,
      deliveryMethod: deliveryMethodValue,
      kgSold: parseDecimal(kgSold),
      boxLines: boxLines ?? oldLines,
    });
    set.markupPercentApplied = auto.percent.toFixed(2);
    set.kgToProduce = auto.kgToProduce.toFixed(3);
  }

  // Кілька видів льоду: рядки рахуємо разом, колонки замовлення стають їхнім підсумком.
  let iceLines: IceLine[] | null = null;
  if (
    severalIce &&
    touches(
      "iceTypeId",
      "kgSold",
      "kgToProduce",
      "price",
      "extraIce",
      "produceByType",
      "orderDate",
      "clientId",
      "deliveryMethod",
      "boxes",
      "boxTypeId",
      "clientOwnBoxId",
      "boxCount",
      "boxOwnership",
    )
  ) {
    const client = await loadClientContext(db, clientId);
    const percent = suggestMarkupPercent({ clientOverridePercent: client.markupOverride });
    const main = currentIce[0]!;
    const planned = await planIceLines(db, {
      status: order.status,
      current: currentIce,
      main: {
        iceTypeId: "iceTypeId" in changed ? (changed.iceTypeId ?? null) : main.iceTypeId,
        kgSold: changed.kgSold ?? main.kgSold,
        ...(changed.kgToProduce !== undefined ? { kgToProduce: changed.kgToProduce } : {}),
        ...("price" in changed ? { price: changed.price } : {}),
      },
      extra: changed.extraIce ?? null,
      produceByType: changed.produceByType ?? [],
      clientId,
      locationId,
      orderDate,
      reprice: touches("iceTypeId", "extraIce", "orderDate", "clientId", "locationId"),
      percent: { before: parseDecimal(order.markupPercentApplied ?? "0"), after: percent },
      maxKg: {
        before: await linesCapacity(db, oldLines),
        after: await linesCapacity(db, boxLines ?? oldLines),
      },
      inputsChanged: produceInputsChanged(
        {
          clientId: order.clientId,
          kgSold: "0",
          deliveryMethod: order.deliveryMethod,
          boxes: oldLines,
        },
        { clientId, kgSold: "0", deliveryMethod: deliveryMethodValue, boxes: boxLines ?? oldLines },
      ),
    });
    iceLines = planned.lines;
    Object.assign(set, iceSummary(iceLines));
    set.priceManual = iceLines[0]!.priceManual;
    if (planned.recalculated) set.markupPercentApplied = percent.toFixed(2);
    if (order.pricePerKgSnapshot !== null) set.pricePerKgSnapshot = iceLines[0]!.price;
  }
  const iceProductId = iceLines ? await productIdByCode(db, "ice") : null;

  await withActor(
    db,
    actor.id,
    async (tx) => {
      const [current] = await tx
        .select({ status: orders.status })
        .from(orders)
        .where(eq(orders.id, order.id))
        .for("update");
      if (!current || current.status !== order.status) {
        throw new ValidationError("Замовлення вже змінили. Оновіть сторінку й повторіть.");
      }
      const workshopBefore = await workshopFingerprint(tx, order.id);
      if (Object.keys(set).length > 0) {
        await tx.update(orders).set(set).where(eq(orders.id, order.id));
      }
      // Накладна йде за замовленням (D438): нова локація бачить її стікер і статус.
      if (locationId !== order.locationId) {
        await tx.update(shipments).set({ locationId }).where(eq(shipments.orderId, order.id));
      }
      if (clientSwitched) await moveIssuedBoxes(tx, { orderId: order.id, clientId, actor });
      if (boxLines) await saveOrderBoxLines(tx, order.id, boxLines);
      if (boxSalesPrepared) await saveBoxSaleItems(tx, order.id, boxSalesPrepared);
      if (productsPrepared !== undefined) await saveProductLines(tx, order.id, productsPrepared);
      if (deliveryPrice !== undefined) await saveDeliveryItem(tx, order.id, deliveryPrice);
      if (rentItems !== undefined) await replaceBoxRent(tx, order.id, rentItems);
      else if (rentPrice !== undefined) await saveBoxRent(tx, order.id, rentPrice);
      if (depositItems !== undefined) await replaceBoxDeposit(tx, order.id, depositItems);
      else if (depositPrice !== undefined) await saveBoxDepositTotal(tx, order.id, depositPrice);
      await recordChangeNote(tx, {
        orderId: order.id,
        status: order.status,
        actorId: actor.id,
        note: options.note,
      });
      if (severalIce) {
        if (iceLines) await saveIceLines(tx, order.id, iceLines, iceProductId);
        await markNewIfWorkshopChanged(tx, {
          orderId: order.id,
          before: workshopBefore,
          role: actor.role,
        });
        return;
      }
      // Позиція «Лід» іде за полями замовлення (D55).
      const itemSet: Partial<typeof orderItems.$inferInsert> = {};
      if (touches("kgSold")) itemSet.qty = kgSold;
      if (iceTypeName !== undefined) itemSet.title = iceItemTitle(iceTypeName);
      if (itemPrice !== undefined) itemSet.price = itemPrice;
      if (Object.keys(itemSet).length > 0) {
        await tx
          .update(orderItems)
          .set(itemSet)
          .where(and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "ice")));
      }
      await markNewIfWorkshopChanged(tx, {
        orderId: order.id,
        before: workshopBefore,
        role: actor.role,
      });
    },
    { note: options.note },
  );
}

const definedPaymentKind = z.enum(
  ["cash", "fop", "company"],
  "Оберіть спосіб оплати: готівка, ФОП чи ТОВ.",
);

/**
 * Дозаповнює спосіб оплати в замовленні, де його не вказали (D258, пункт 4): лише власник, у будь-
 * якому статусі (і після відправки), лише з «Не вказано» на визначений. Решта полів не змінюється.
 */
export async function setOrderPaymentKind(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  kind: string,
): Promise<void> {
  requireRole(actor, "owner");
  const paymentKindValue = parseInput(definedPaymentKind, kind);
  const order = await loadOrderRow(db, orderId, actor);
  await withActor(db, actor.id, async (tx) => {
    const [current] = await tx
      .select({ paymentKind: orders.paymentKind })
      .from(orders)
      .where(eq(orders.id, order.id))
      .for("update");
    if (!current || current.paymentKind !== "unknown") {
      throw new ValidationError("Спосіб оплати вже вказано: змініть його у формі замовлення.");
    }
    await tx.update(orders).set({ paymentKind: paymentKindValue }).where(eq(orders.id, order.id));
  });
}

/**
 * Позначка застави замовлення (D365): `returned` менеджер повернув заставу клієнту, `kept` бокс не
 * повернули, тож застава лишається нам і йде у виручку як продаж бокса. `null` скасовує позначку
 * (застава знову в нас). Власник і менеджер.
 */
export async function setDepositOutcome(
  db: AnyPgDatabase,
  actor: AppUser,
  input: {
    orderId: string;
    outcome: string | null;
    settledOn?: string | null;
    note?: string | null;
  },
): Promise<void> {
  const order = await loadOrderRow(db, input.orderId, actor);
  requirePermission(actor, "orders", "write", { recordLocationId: order.locationId });
  requireRole(actor, "owner", "manager");
  const outcome = input.outcome === null ? null : parseInput(depositOutcomeSchema, input.outcome);
  const settledOn = input.settledOn?.trim() || todayIso();
  if (!isIsoDate(settledOn)) throw new ValidationError("Некоректна дата.");
  const note = input.note?.trim() || null;
  if (note && note.length > 500) throw new ValidationError("Примітка задовга: до 500 символів.");
  await withActor(db, actor.id, async (tx) => {
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, order.id)).for("update");
    const productId = await productIdByCode(tx, DEPOSIT_PRODUCT_CODE);
    const [deposit] = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(and(eq(orderItems.orderId, order.id), eq(orderItems.productId, productId)))
      .limit(1);
    if (outcome === null) {
      await tx.delete(orderDepositOutcomes).where(eq(orderDepositOutcomes.orderId, order.id));
      return;
    }
    if (!deposit) throw new ValidationError("У цьому замовленні немає застави.");
    if (order.status === "cancelled") {
      throw new ValidationError("Замовлення скасовано: застави в ньому немає.");
    }
    await tx
      .insert(orderDepositOutcomes)
      .values({ orderId: order.id, outcome, settledOn, note })
      .onConflictDoUpdate({
        target: orderDepositOutcomes.orderId,
        set: { outcome, settledOn, note },
      });
  });
}

/** Видаляє чернетку (м'яко). Решту замовлень не видаляють, а скасовують (D58). */
export async function deleteDraftOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<void> {
  const order = await loadOrderRow(db, orderId, actor);
  requirePermission(actor, "orders", "write", { recordLocationId: order.locationId });
  requireRole(actor, "owner", "manager");
  if (!canDeleteDraft(order.status, actor.role)) {
    throw new ValidationError("Видалити можна лише чернетку. Решту замовлень скасовують.");
  }
  await withActor(db, actor.id, async (tx) => {
    const [current] = await tx
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, order.id))
      .for("update");
    if (!current || current.status !== "draft") {
      throw new ValidationError("Замовлення вже змінили. Оновіть сторінку й повторіть.");
    }
    // Гроші й ТТН видаленої чернетки не видно ніде (D418): спершу їх розв'язують.
    if ((await loadReceivedKopecks(tx, [order.id])).get(order.id)) {
      throw new ValidationError(
        "По цьому замовленню вже прийнято гроші, тому видалити його не можна. Скасуйте замовлення: гроші лишаться видними в його картці.",
      );
    }
    const [shipment] = await tx
      .select({ npRef: shipments.npRef, creatingSince: shipments.creatingSince })
      .from(shipments)
      .where(eq(shipments.orderId, order.id));
    if (shipment?.npRef || shipment?.creatingSince) {
      throw new ValidationError(
        "Для цього замовлення створено ТТН: спершу видаліть її на картці замовлення, потім чернетку.",
      );
    }
    await tx.update(orders).set({ deletedAt: new Date() }).where(eq(orders.id, order.id));
  });
}

// ---------------------------------------------------------------------------------------------
// Список
// ---------------------------------------------------------------------------------------------

export type OrderListQuery = {
  /** Дата виконання від і до включно (YYYY-MM-DD). */
  dateFrom?: string;
  dateTo?: string;
  statuses?: OrderStatus[];
  /** Менеджер клієнта (клієнт закріплений за менеджером, B4). */
  managerId?: string;
  deliveryMethod?: string;
  /** Локація: для ролі з локацією завжди її власна. */
  locationId?: string;
  /** Замовлення одного клієнта (вкладка «Замовлення» в картці клієнта, D244). */
  clientId?: string;
  /** Номер замовлення або пошук клієнта (код, назва, телефон, контакт). */
  search?: string;
  offset?: number;
  limit?: number;
};

export type OrderListPage = { items: OrderListItem[]; hasMore: boolean };

/**
 * Умови списку замовлень за фільтрами сторінки: ті самі для списку й для підсумку над ним.
 * `null`: роль з локацією без локації не бачить нічого.
 */
function orderListConditions(actor: AppUser, query: OrderListQuery): (SQL | undefined)[] | null {
  const conditions: (SQL | undefined)[] = [isNull(orders.deletedAt)];
  // Чернетки із заявок живуть лише на вкладці «Чернетки» (D353): у списку й підсумках «Замовлень»
  // їх немає. Видно їх, лише коли статус «Чернетка» обрано у фільтрі, і в картці клієнта.
  // Замовлення, яке вручну повернули в чернетку (без `draft_payload`), лишається у списку.
  if (!query.clientId && !query.statuses?.includes("draft")) {
    conditions.push(or(ne(orders.status, "draft"), isNull(orders.draftPayload)));
  }
  if (isOwnLocationOnly(actor.role, "orders")) {
    // «св.»: роль з локацією бачить лише свою; без локації нічого.
    if (!actor.locationId) return null;
    conditions.push(eq(orders.locationId, actor.locationId));
  } else if (query.locationId) {
    conditions.push(eq(orders.locationId, parseInput(uuid, query.locationId)));
  }
  if (query.dateFrom) {
    conditions.push(gte(orders.orderDate, parseInput(dateField, query.dateFrom)));
  }
  if (query.dateTo) conditions.push(lte(orders.orderDate, parseInput(dateField, query.dateTo)));
  if (query.statuses?.length) {
    const statuses = query.statuses.map((status) =>
      parseInput(z.enum(orderStatus.enumValues, "Невідомий статус."), status),
    );
    // Старе «У виробництві» (до D384) окремого пункту у фільтрі не має: воно йде з підтвердженими.
    if (statuses.includes("confirmed")) statuses.push("in_production");
    conditions.push(inArray(orders.status, statuses));
  }
  if (query.clientId) conditions.push(eq(orders.clientId, parseInput(uuid, query.clientId)));
  if (query.managerId) conditions.push(eq(clients.managerId, parseInput(uuid, query.managerId)));
  if (query.deliveryMethod) {
    conditions.push(
      eq(
        orders.deliveryMethod,
        parseInput(
          z.enum(deliveryMethod.enumValues, "Невідомий спосіб доставки."),
          query.deliveryMethod,
        ),
      ),
    );
  }
  const search = (query.search ?? "").trim().slice(0, SEARCH_MAX_LENGTH);
  if (search) {
    const numberText = search.replace(/^№\s*/, "");
    const byNumber = /^[0-9]{1,9}$/.test(numberText)
      ? sql`${orders.number} = ${Number(numberText)}`
      : undefined;
    conditions.push(or(byNumber, clientSearchCondition(search)));
  }
  return conditions;
}

/** Підсумок над списком замовлень (D324), як ряд карток у прототипі. */
export interface OrderListSummary {
  /** Кг льоду на продаж без скасованих. */
  kg: number;
  /** Ті самі кг за видами льоду, від більшого. */
  byIceType: { name: string; kg: number }[];
  orders: number;
  cancelled: number;
  /** Ще не виготовлено: кг до виготовлення в підтверджених і тих, що у виробництві. */
  kgToProduce: number;
  /** Скільки замовлень у черзі цеху (підтверджені й у виробництві). */
  inQueue: number;
  clients: number;
  /** Дні періоду: замовлень (зі скасованими) і кг без скасованих, для заголовків днів у списку. */
  byDay: OrderDayTotals;
}

export type OrderDayTotals = Record<string, { orders: number; kg: number }>;

const QUEUE_STATUSES = ["confirmed", "in_production"] as const;

/**
 * Підсумок за тими самими фільтрами, що й список (`listOrders`), але за всі замовлення періоду, а
 * не лише показані. Кг за видами льоду: у замовленні з кількома видами з позицій «Лід» (D269), в
 * інших з самого замовлення.
 */
export async function summarizeOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  query: OrderListQuery = {},
): Promise<OrderListSummary> {
  requirePermission(actor, "orders", "read", { anyLocation: true });
  const empty: OrderListSummary = {
    kg: 0,
    byIceType: [],
    orders: 0,
    cancelled: 0,
    kgToProduce: 0,
    inQueue: 0,
    clients: 0,
    byDay: {},
  };
  const conditions = orderListConditions(actor, query);
  if (!conditions) return empty;

  const rows = await db
    .select({
      id: orders.id,
      status: orders.status,
      orderDate: orders.orderDate,
      clientId: orders.clientId,
      kgSold: orders.kgSold,
      kgToProduce: orders.kgToProduce,
      iceTypeName: iceTypes.name,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .leftJoin(iceTypes, eq(iceTypes.id, orders.iceTypeId))
    .where(and(...conditions));
  if (rows.length === 0) return empty;

  const active = rows.filter((row) => row.status !== "cancelled");
  const byDay: OrderDayTotals = {};
  for (const row of rows) {
    const day = (byDay[row.orderDate] ??= { orders: 0, kg: 0 });
    day.orders += 1;
    if (row.status !== "cancelled") day.kg += parseDecimal(row.kgSold);
  }
  const lines = active.length
    ? await db
        .select({ orderId: orderItems.orderId, qty: orderItems.qty, name: iceTypes.name })
        .from(orderItems)
        .leftJoin(iceTypes, eq(iceTypes.id, orderItems.iceTypeId))
        .where(
          and(
            eq(orderItems.kind, "ice"),
            inArray(
              orderItems.orderId,
              active.map((row) => row.id),
            ),
          ),
        )
    : [];
  const linesByOrder = new Map<string, typeof lines>();
  for (const line of lines) {
    linesByOrder.set(line.orderId, [...(linesByOrder.get(line.orderId) ?? []), line]);
  }

  const byType = new Map<string, number>();
  const add = (name: string | null, kg: number) => {
    if (!name || kg <= 0) return;
    byType.set(name, (byType.get(name) ?? 0) + kg);
  };
  let kg = 0;
  let kgToProduce = 0;
  let inQueue = 0;
  for (const row of active) {
    const sold = parseDecimal(row.kgSold);
    kg += sold;
    const own = linesByOrder.get(row.id) ?? [];
    if (own.length > 1) for (const line of own) add(line.name, parseDecimal(line.qty));
    else add(row.iceTypeName, sold);
    if ((QUEUE_STATUSES as readonly string[]).includes(row.status)) {
      inQueue += 1;
      kgToProduce += parseDecimal(row.kgToProduce);
    }
  }

  return {
    kg,
    byIceType: [...byType]
      .map(([name, value]) => ({ name, kg: value }))
      .sort((a, b) => b.kg - a.kg),
    orders: rows.length,
    cancelled: rows.length - active.length,
    kgToProduce,
    inQueue,
    clients: new Set(rows.map((row) => row.clientId)).size,
    byDay,
  };
}

/**
 * Список замовлень частинами (по 30): нові дати першими. Видалені чернетки приховано. Для екрана
 * одна частина не більша за 100; експорт (B8) передає `maxLimit`, щоб забрати все одним запитом.
 */
export async function listOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  query: OrderListQuery = {},
  options: { maxLimit?: number } = {},
): Promise<OrderListPage> {
  requirePermission(actor, "orders", "read", { anyLocation: true });
  const limit = Math.min(Math.max(query.limit ?? ORDERS_PAGE_SIZE, 1), options.maxLimit ?? 100);
  const offset = Math.max(query.offset ?? 0, 0);

  const conditions = orderListConditions(actor, query);
  if (!conditions) return { items: [], hasMore: false };

  const rows = await db
    .select({
      order: orders,
      clientCode: clients.code,
      clientName: clients.name,
      locationName: locations.name,
      iceTypeName: iceTypes.name,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .leftJoin(iceTypes, eq(iceTypes.id, orders.iceTypeId))
    .where(and(...conditions))
    .orderBy(desc(orders.orderDate), desc(orders.number))
    .limit(limit + 1)
    .offset(offset);

  const page = rows.slice(0, limit);
  const ice = await loadIceLines(
    db,
    page.map((row) => row.order),
  );
  const received =
    can(actor.role, "order_money", "read") || seesPayMark(actor.role)
      ? await loadMoneyReceived(
          db,
          page.map((row) => row.order),
        )
      : undefined;
  return {
    items: page.map(({ order, ...names }) =>
      toOrderListItem(
        order,
        {
          ...names,
          iceTypeName: iceNames(
            ice.get(order.id)!.map((line) => ({ name: line.iceTypeName, kg: 0 })),
          ),
        },
        actor.role,
        received?.get(order.id),
      ),
    ),
    hasMore: rows.length > limit,
  };
}

// ---------------------------------------------------------------------------------------------
// Картка
// ---------------------------------------------------------------------------------------------

/**
 * Картка замовлення з позиціями, історією статусів і (за правом на гроші) змінами ціни. `null`,
 * якщо замовлення немає, воно видалене або це замовлення чужої локації для ролі з локацією
 * (404, а не «заборонено»).
 */
export async function getOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<OrderCardView | null> {
  requirePermission(actor, "orders", "read", { anyLocation: true });
  const id = parseInput(uuid, orderId);

  const [row] = await db
    .select({
      order: orders,
      clientCode: clients.code,
      clientName: clients.name,
      locationName: locations.name,
      iceTypeName: iceTypes.name,
      sourceName: orderSources.name,
      boxTypeName: boxTypes.name,
      address: clientAddresses,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .leftJoin(iceTypes, eq(iceTypes.id, orders.iceTypeId))
    .leftJoin(orderSources, eq(orderSources.id, orders.sourceId))
    .leftJoin(boxTypes, eq(boxTypes.id, orders.boxTypeId))
    .leftJoin(clientAddresses, eq(clientAddresses.id, orders.addressId))
    .where(and(eq(orders.id, id), isNull(orders.deletedAt)))
    .limit(1);
  if (!row) return null;
  if (isOwnLocationOnly(actor.role, "orders") && row.order.locationId !== actor.locationId) {
    return null;
  }

  const boxLines = (await loadBoxLineViews(db, [id])).get(id) ?? [];
  const sawMoney = can(actor.role, "order_money", "read");
  const received =
    sawMoney || seesPayMark(actor.role) ? await loadMoneyReceived(db, [row.order]) : undefined;
  const [items, history, changes] = await Promise.all([
    db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, id))
      .orderBy(
        sql`(${orderItems.kind} = 'ice') desc`,
        asc(orderItems.sort),
        asc(orderItems.createdAt),
      ),
    db
      .select({ row: orderStatusHistory, changedByName: profiles.fullName })
      .from(orderStatusHistory)
      .leftJoin(profiles, eq(profiles.id, orderStatusHistory.changedBy))
      .where(eq(orderStatusHistory.orderId, id))
      .orderBy(asc(orderStatusHistory.changedAt)),
    sawMoney
      ? db
          .select({ row: orderPriceChanges, changedByName: profiles.fullName })
          .from(orderPriceChanges)
          .leftJoin(profiles, eq(profiles.id, orderPriceChanges.changedBy))
          .where(eq(orderPriceChanges.orderId, id))
          .orderBy(desc(orderPriceChanges.changedAt))
      : Promise.resolve(null),
  ]);

  const address = row.address;
  const addressText = address
    ? [
        address.cityText,
        address.addressText,
        address.npWarehouseNumber ? `відділення № ${address.npWarehouseNumber}` : null,
      ]
        .filter(Boolean)
        .join(", ") ||
      address.label ||
      null
    : null;

  const view = toOrderCardView(
    row.order,
    {
      clientCode: row.clientCode,
      clientName: row.clientName,
      locationName: row.locationName,
      iceTypeName: row.iceTypeName,
      sourceName: row.sourceName,
      boxTypeName: row.boxTypeName,
      boxLines: boxLines.map((line) => ({
        name: line.name,
        count: line.count,
        boxTypeId: line.boxTypeId,
        clientOwnBoxId: line.clientOwnBoxId,
        isClient: line.isClient,
      })),
      addressText,
      recipientCompany: address?.recipientCompany ?? null,
      recipientEdrpou: address?.recipientEdrpou ?? null,
      iceLines: await loadOrderIceLines(db, row.order),
    },
    items,
    history.map((entry) => toOrderHistoryItem(entry.row, entry.changedByName)),
    changes ? changes.map((entry) => toPriceChangeView(entry.row, entry.changedByName)) : null,
    actor.role,
    received?.get(id),
  );
  // Застава за орендовані бокси (D365): сума й чим закінчилась, лише ролям, що бачать гроші.
  if (sawMoney) {
    const depositProductId = await productIdByCode(db, DEPOSIT_PRODUCT_CODE);
    const depositRows = items.filter((item) => item.productId === depositProductId);
    if (depositRows.length > 0) {
      const [outcome] = await db
        .select()
        .from(orderDepositOutcomes)
        .where(eq(orderDepositOutcomes.orderId, id));
      view.deposit = {
        amount: sumAmounts(depositRows.map((item) => item.amount)),
        outcome: (outcome?.outcome as "returned" | "kept" | undefined) ?? null,
        settledOn: outcome?.settledOn ?? null,
        note: outcome?.note ?? null,
      };
    }
  }
  return view;
}
