import { eq } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import {
  boxTypes,
  clientAddresses,
  clientContacts,
  clientOwnBoxes,
  clients,
  locations,
  orders,
  settings,
  shipments,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { SHIPMENT_STATUS_LABELS, type ShipmentStatus } from "@/constants/np";
import { todayIso } from "@/utils/isoDate";
import { reportError } from "../error-log";
import { parseInput, ValidationError } from "../errors";
import { type AppUser, ForbiddenError, requirePermission, requireVisibleOrder } from "../guards";
import { can, canAccessLocation } from "../permissions";
import { loadBoxLineViews } from "../order-boxes";
import { callNp, NpError } from "./client";
import { getDefaultEmptyBoxKg, getThirdParty, type NpThirdParty } from "./settings";
import {
  boxLinesForShipment,
  boxSpec,
  normalizeNpPhone,
  npServiceType,
  npDate,
  shipmentBlockers,
  shipmentParams,
  splitRecipientName,
  warehouseWeightLimit,
  weightWithinLimit,
} from "./shipment-rules";
import { ttnChanges, ttnOrderOf } from "./ttn-changes";

/**
 * Накладні Нової Пошти із замовлення (B10, PR 3, ТЗ 6.8 і 8.4): стан блока на картці, вартість до
 * створення, створення, видалення до передачі у відділення. Створюємо по одному замовленню на запит
 * (D124); повтор безпечний: якщо `np_ref` уже є, нового виклику не робимо. Суми бачать лише ролі з
 * правом на гроші замовлення (D132).
 */

const uuid = z.string().uuid();
const PAYERS = ["Sender", "Recipient", "ThirdPerson"] as const;
export type NpPayerValue = (typeof PAYERS)[number];

type CallApi = Parameters<typeof callNp>[2];

export type ShipmentView = {
  id: string;
  status: ShipmentStatus;
  statusLabel: string;
  statusText: string | null;
  ttnNumber: string | null;
  errorText: string | null;
  payer: NpPayerValue;
  weightKg: string | null;
  seats: number;
  createdInNpAt: string | null;
  /** Вартість доставки: лише ролям, що бачать гроші замовлення. */
  costUah?: string | null;
};

export type ShipmentCard = {
  shipment: ShipmentView | null;
  /** Чого бракує для створення (порожньо, якщо можна). */
  blockers: string[];
  /** Що в замовленні змінили після створення ТТН (D425); порожньо, якщо нічого. */
  ttnChanges: string[];
  /** Вага й місця, які підуть у накладну. */
  params: {
    weightKg: number;
    seats: number;
    emptyWeightKnown: boolean;
    /** Скільки кг порожніх боксів додано до ваги (орієнтовно, якщо вага бокса невідома). */
    emptyBoxesKg: number;
    /** Вага визначена за об'ємом (D158). */
    byVolume: boolean;
  };
  /** Хто платить за доставку з замовлення (D356): типовий вибір у блоці накладної. */
  payer: NpPayerValue;
  /** Назва компанії-платника «Третя особа» для локації замовлення (D400); `null`: не задано. */
  thirdPartyName: string | null;
  canWrite: boolean;
  canSeeMoney: boolean;
};

type SenderData = {
  senderRef: string;
  contactRef: string;
  addressRef: string;
  phone: string;
  cityRef: string;
};

export async function loadSender(
  db: AnyPgDatabase,
  locationId: string,
): Promise<SenderData | null> {
  const [location] = await db.select().from(locations).where(eq(locations.id, locationId));
  if (
    !location?.npSenderRef ||
    !location.npSenderContactRef ||
    !location.npSenderAddressRef ||
    !location.npSenderPhone
  ) {
    return null;
  }
  const [labels] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, `np.sender_labels.${location.code}`));
  const cityRef = (labels?.value as { cityRef?: string } | undefined)?.cityRef;
  if (!cityRef) return null;
  return {
    senderRef: location.npSenderRef,
    contactRef: location.npSenderContactRef,
    addressRef: location.npSenderAddressRef,
    phone: location.npSenderPhone,
    cityRef,
  };
}

type Context = Awaited<ReturnType<typeof loadContext>>;

async function loadContext(db: AnyPgDatabase, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, parseInput(uuid, orderId)));
  if (!order || order.deletedAt) throw new ValidationError("Замовлення не знайдено.");
  const [client] = await db.select().from(clients).where(eq(clients.id, order.clientId));
  const [address] = order.addressId
    ? await db.select().from(clientAddresses).where(eq(clientAddresses.id, order.addressId))
    : [];
  const [ownBox] = order.clientOwnBoxId
    ? await db.select().from(clientOwnBoxes).where(eq(clientOwnBoxes.id, order.clientOwnBoxId))
    : [];
  const [boxType] = order.boxTypeId
    ? await db.select().from(boxTypes).where(eq(boxTypes.id, order.boxTypeId))
    : [];
  const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, order.id));
  const sender = await loadSender(db, order.locationId);
  return {
    order,
    client: client!,
    address: address ?? null,
    boxType: boxType ?? null,
    ownBox: ownBox ?? null,
    boxLines: (await loadBoxLineViews(db, [order.id])).get(order.id) ?? [],
    defaultEmptyKg: await getDefaultEmptyBoxKg(db),
    shipment,
    sender,
  };
}

/** Вага й місця накладної: бокс клієнта сильніший за тип тари (D164), типова вага за D166. */
function paramsFor(ctx: Context) {
  const spec = boxSpec(ctx.ownBox, ctx.boxType);
  return shipmentParams({
    kgToProduce: ctx.order.kgToProduce,
    boxCount: ctx.order.boxCount,
    emptyWeightKg: spec.emptyWeightKg,
    defaultEmptyKg: ctx.defaultEmptyKg,
    dimensions: spec.dimensions,
    lines: boxLinesForShipment(ctx.boxLines),
  });
}

function blockersFor(ctx: Context): string[] {
  return shipmentBlockers({
    order: {
      status: ctx.order.status,
      deliveryMethod: ctx.order.deliveryMethod,
      npDeliveryKind: ctx.order.npDeliveryKind,
      recipientName: ctx.order.recipientName,
      recipientPhone: ctx.order.recipientPhone,
      kgToProduce: ctx.order.kgToProduce,
      boxCount: ctx.order.boxCount,
      total: ctx.order.total,
    },
    address: ctx.address
      ? {
          kind: ctx.address.kind,
          isResolved: ctx.address.isResolved,
          npCityRef: ctx.address.npCityRef,
          npWarehouseRef: ctx.address.npWarehouseRef,
          npStreetRef: ctx.address.npStreetRef,
          building: ctx.address.building,
        }
      : null,
    senderReady: ctx.sender !== null,
    // Помилкова спроба (немає `np_ref`) не блокує: її можна повторити.
    hasActiveShipment: Boolean(ctx.shipment?.npRef),
  });
}

function toView(row: typeof shipments.$inferSelect, canSeeMoney: boolean): ShipmentView {
  const view: ShipmentView = {
    id: row.id,
    status: row.status,
    statusLabel: SHIPMENT_STATUS_LABELS[row.status],
    statusText: row.statusText,
    ttnNumber: row.ttnNumber,
    errorText: row.errorText,
    payer: row.payer,
    weightKg: row.weightKg,
    seats: row.seats,
    createdInNpAt: row.createdInNpAt?.toISOString() ?? null,
  };
  if (canSeeMoney) view.costUah = row.costUah;
  return view;
}

/** Права на накладні: створюють власник, менеджер і старший локації (лише своєї локації). */
function assertCanWrite(actor: AppUser, locationId: string): void {
  requireVisibleOrder(actor, locationId);
  requirePermission(actor, "shipments", "write", { recordLocationId: locationId });
}

/**
 * Блок «Нова Пошта» для картки замовлення. `null`, якщо замовлення не про Нову Пошту чи роль не
 * має права на накладні (цех, бухгалтер, водій) або це чужа локація.
 */
export async function getShipmentCard(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<ShipmentCard | null> {
  if (!can(actor.role, "shipments", "write")) return null;
  const ctx = await loadContext(db, orderId);
  if (ctx.order.deliveryMethod !== "np" && !ctx.shipment) return null;
  if (!canAccessLocation(actor, ctx.order.locationId)) return null;
  const canSeeMoney = can(actor.role, "order_money", "read");
  const params = paramsFor(ctx);
  return {
    shipment: ctx.shipment ? toView(ctx.shipment, canSeeMoney) : null,
    blockers: ctx.shipment?.npRef ? [] : blockersFor(ctx),
    ttnChanges: ttnChanges(ctx.shipment, { ...ctx, params }),
    params: {
      weightKg: params.weightKg,
      seats: params.seats,
      emptyWeightKnown: params.emptyWeightKnown,
      emptyBoxesKg: params.emptyBoxesKg,
      byVolume: params.byVolume,
    },
    payer: ctx.order.npPayer,
    thirdPartyName: (await getThirdParty(db, ctx.order.locationId))?.name ?? null,
    canWrite: true,
    canSeeMoney,
  };
}

// ---------------------------------------------------------------------------------------------
// Одержувач у Новій Пошті
// ---------------------------------------------------------------------------------------------

type Recipient = { counterpartyRef: string; contactRef: string };

type SaveCounterparty = {
  Ref?: string;
  ContactPerson?: { data?: { Ref?: string }[] };
};

/**
 * ЄДРПОУ одержувача-юрособи: з адреси (D307), інакше клієнта-ТОВ чи ФОП. `null`: одержувач людина.
 */
function recipientEdrpou(ctx: Context): string | null {
  const addressEdrpou = ctx.address?.recipientEdrpou?.trim() || null;
  const clientEdrpou =
    ctx.client.legalType === "company" || ctx.client.legalType === "fop"
      ? ctx.client.edrpou?.trim() || null
      : null;
  return addressEdrpou ?? clientEdrpou;
}

const samePerson = (a: string | null, b: string | null): boolean => {
  const key = (value: string | null) => (value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return key(a) !== "" && key(a) === key(b);
};

/**
 * Контрагент і контактна особа одержувача. Якщо в клієнта є контакт із цим телефоном та ім'ям і його
 * посилання вже збережені, нових викликів немає; інакше створюємо (Нова Пошта сама повертає
 * наявного, якщо такий уже є) і запам'ятовуємо в контакті. Одержувача з іншим ім'ям і юрособу не
 * запам'ятовуємо: за телефоном самого контакту їх потім не відрізнити.
 */
async function ensureRecipient(
  db: AnyPgDatabase,
  actor: AppUser,
  ctx: Context,
  api: CallApi,
): Promise<Recipient> {
  const phone = normalizeNpPhone(ctx.order.recipientPhone)!;
  const e164 = `+${phone}`;
  const contacts = await db
    .select()
    .from(clientContacts)
    .where(eq(clientContacts.clientId, ctx.client.id));
  const edrpou = recipientEdrpou(ctx);
  const withPhone = contacts.filter((c) => c.phone === e164);
  const recipientName = ctx.order.recipientName ?? withPhone[0]?.name ?? ctx.client.name;
  const known = edrpou ? undefined : withPhone.find((c) => samePerson(c.name, recipientName));
  if (known?.npCounterpartyRef && known.npContactRef) {
    return { counterpartyRef: known.npCounterpartyRef, contactRef: known.npContactRef };
  }

  const name = splitRecipientName(recipientName);
  if (!name) {
    throw new ValidationError("Вкажіть одержувача як «Прізвище Ім'я» (Нова Пошта вимагає обидва).");
  }
  const person = {
    FirstName: name.firstName,
    MiddleName: name.middleName,
    LastName: name.lastName,
    Phone: phone,
  };
  let recipient: Recipient;
  if (edrpou) {
    const counterparty = await callNp<SaveCounterparty>(
      db,
      {
        modelName: "Counterparty",
        calledMethod: "save",
        methodProperties: {
          CounterpartyType: "Organization",
          CounterpartyProperty: "Recipient",
          EDRPOU: edrpou,
        },
      },
      api,
    );
    const counterpartyRef = counterparty.data[0]?.Ref;
    if (!counterpartyRef) throw new NpError("Нова Пошта не повернула контрагента-одержувача.");
    const contact = await callNp<{ Ref?: string }>(
      db,
      {
        modelName: "ContactPerson",
        calledMethod: "save",
        methodProperties: { CounterpartyRef: counterpartyRef, ...person },
      },
      api,
    );
    const contactRef = contact.data[0]?.Ref;
    if (!contactRef) throw new NpError("Нова Пошта не повернула контактну особу одержувача.");
    recipient = { counterpartyRef, contactRef };
  } else {
    const counterparty = await callNp<SaveCounterparty>(
      db,
      {
        modelName: "Counterparty",
        calledMethod: "save",
        methodProperties: {
          ...person,
          Email: "",
          CounterpartyType: "PrivatePerson",
          CounterpartyProperty: "Recipient",
        },
      },
      api,
    );
    const first = counterparty.data[0];
    const contactRef = first?.ContactPerson?.data?.[0]?.Ref;
    if (!first?.Ref || !contactRef) throw new NpError("Нова Пошта не повернула одержувача.");
    recipient = { counterpartyRef: first.Ref, contactRef };
  }

  if (known) {
    await withActor(db, actor.id, (tx) =>
      tx
        .update(clientContacts)
        .set({ npCounterpartyRef: recipient.counterpartyRef, npContactRef: recipient.contactRef })
        .where(eq(clientContacts.id, known.id)),
    );
  }
  return recipient;
}

/**
 * Адреса одержувача для кур'єра (D249) у кабінеті Нової Пошти (`Address.save`: вулиця з довідника,
 * будинок, квартира). Створюємо під час першої накладної й пам'ятаємо в адресі клієнта разом із
 * контрагентом, якому вона належить; для іншого одержувача створюємо нову.
 */
async function ensureRecipientAddress(
  db: AnyPgDatabase,
  actor: AppUser,
  ctx: Context,
  recipient: Recipient,
  api: CallApi,
): Promise<string> {
  const address = ctx.address!;
  if (
    address.npRecipientAddressRef &&
    address.npRecipientAddressCounterpartyRef === recipient.counterpartyRef
  ) {
    return address.npRecipientAddressRef;
  }
  const saved = await callNp<{ Ref?: string }>(
    db,
    {
      modelName: "Address",
      calledMethod: "save",
      methodProperties: {
        CounterpartyRef: recipient.counterpartyRef,
        StreetRef: address.npStreetRef!,
        BuildingNumber: address.building!,
        Flat: address.flat ?? "",
        Note: "",
      },
    },
    api,
  );
  const ref = saved.data[0]?.Ref;
  if (!ref) throw new NpError("Нова Пошта не повернула адресу одержувача.");
  await withActor(db, actor.id, (tx) =>
    tx
      .update(clientAddresses)
      .set({
        npRecipientAddressRef: ref,
        npRecipientAddressCounterpartyRef: recipient.counterpartyRef,
      })
      .where(eq(clientAddresses.id, address.id)),
  );
  return ref;
}

// ---------------------------------------------------------------------------------------------
// Створення, вартість, видалення
// ---------------------------------------------------------------------------------------------

const inputSchema = z.object({
  orderId: uuid,
  /** Без платника береться з замовлення (D356): «Хто платить за доставку» у формі замовлення. */
  payer: z.enum(PAYERS, { error: "Оберіть платника." }).optional(),
});

export type ShipmentInput = z.input<typeof inputSchema>;

/**
 * Компанія, що платить за доставку замість сторін (D400). Для інших платників `null`; якщо обрано
 * «Третя особа», а для локації її не задано, пояснюємо, де задати.
 */
async function thirdPartyFor(
  db: AnyPgDatabase,
  ctx: Context,
  payer: NpPayerValue,
): Promise<NpThirdParty | null> {
  if (payer !== "ThirdPerson") return null;
  const thirdParty = await getThirdParty(db, ctx.order.locationId);
  if (!thirdParty) {
    throw new ValidationError(
      "Для цієї локації не задано третю особу, яка платить за доставку (екран «Нова Пошта»).",
    );
  }
  return thirdParty;
}

function prepare(ctx: Context, payer: NpPayerValue, thirdParty: NpThirdParty | null) {
  const blockers = blockersFor(ctx);
  if (blockers.length > 0) throw new ValidationError(blockers[0]!);
  const params = paramsFor(ctx);
  const sender = ctx.sender!;
  const address = ctx.address!;
  const common = {
    PayerType: payer,
    ...(thirdParty ? { ThirdPerson: thirdParty.ref } : {}),
    // Одержувач-юрособа платить за доставку безготівкою (D357, Роман 17.12.2026), третя особа
    // завжди безготівкою за своїм договором (D400).
    PaymentMethod:
      thirdParty || (payer === "Recipient" && recipientEdrpou(ctx)) ? "NonCash" : "Cash",
    CargoType: "Cargo",
    Weight: String(Math.max(params.weightKg, 0.1)),
    ServiceType: npServiceType(ctx.order.npDeliveryKind),
    SeatsAmount: String(params.seats),
    Description: "Сухий лід",
    Cost: String(Math.max(Math.round(Number(ctx.order.total)), 1)),
    CitySender: sender.cityRef,
    Sender: sender.senderRef,
    SenderAddress: sender.addressRef,
    ContactSender: sender.contactRef,
    SendersPhone: normalizeNpPhone(sender.phone) ?? sender.phone,
    CityRecipient: address.npCityRef!,
    // Для кур'єра адресу одержувача в кабінеті НП підставляє `createShipment` (D249).
    RecipientAddress: address.npWarehouseRef ?? "",
    RecipientsPhone: normalizeNpPhone(ctx.order.recipientPhone)!,
  };
  return { params, common, address };
}

/** Вартість доставки до створення (`getDocumentPrice`). Для ролей, що бачать гроші замовлення. */
export async function previewShipmentPrice(
  db: AnyPgDatabase,
  actor: AppUser,
  input: ShipmentInput,
  api?: CallApi,
): Promise<{ costUah: number }> {
  const data = parseInput(inputSchema, input);
  const ctx = await loadContext(db, data.orderId);
  assertCanWrite(actor, ctx.order.locationId);
  requirePermission(actor, "order_money", "read");
  const payer = data.payer ?? ctx.order.npPayer;
  const { common } = prepare(ctx, payer, await thirdPartyFor(db, ctx, payer));
  const result = await callNp<{ Cost?: number | string }>(
    db,
    {
      modelName: "InternetDocument",
      calledMethod: "getDocumentPrice",
      methodProperties: {
        CitySender: common.CitySender,
        CityRecipient: common.CityRecipient,
        Weight: common.Weight,
        ServiceType: common.ServiceType,
        Cost: common.Cost,
        CargoType: common.CargoType,
        SeatsAmount: common.SeatsAmount,
      },
    },
    api,
  );
  const cost = Number(result.data[0]?.Cost);
  if (!Number.isFinite(cost)) throw new NpError("Нова Пошта не повернула вартість.");
  return { costUah: cost };
}

type SaveDocument = {
  Ref?: string;
  IntDocNumber?: string;
  CostOnSite?: string | number;
  EstimatedDeliveryDate?: string;
};

/**
 * Скільки спроба створення вважається живою. Довша за всі виклики Нової Пошти разом із повторами;
 * після неї замовлення знову вільне, навіть якщо сервер зупинили посеред роботи.
 */
const CREATING_TTL_MS = 3 * 60_000;

const isBeingCreated = (shipment: { creatingSince: Date | null } | undefined, now: Date) =>
  Boolean(
    shipment?.creatingSince && now.getTime() - shipment.creatingSince.getTime() < CREATING_TTL_MS,
  );

/**
 * Створює ТТН для замовлення (D124, D128). Помилку Нової Пошти записуємо в накладну зі статусом
 * `error` і показуємо текстом; повтор оновлює той самий запис. Якщо `np_ref` уже є, повертаємо
 * наявну накладну без нового виклику. Замовлення «займаємо» до виклику: друга вкладка чи масове
 * створення не зроблять другої ТТН.
 */
export async function createShipment(
  db: AnyPgDatabase,
  actor: AppUser,
  input: ShipmentInput,
  api?: CallApi,
  now: Date = new Date(),
): Promise<{ id: string; ttnNumber: string; duplicate: boolean }> {
  const data = parseInput(inputSchema, input);
  const ctx = await loadContext(db, data.orderId);
  assertCanWrite(actor, ctx.order.locationId);

  if (ctx.shipment?.npRef && ctx.shipment.ttnNumber) {
    return { id: ctx.shipment.id, ttnNumber: ctx.shipment.ttnNumber, duplicate: true };
  }
  const payer = data.payer ?? ctx.order.npPayer;
  const thirdParty = await thirdPartyFor(db, ctx, payer);
  const { params, common, address } = prepare(ctx, payer, thirdParty);

  const base = {
    orderId: ctx.order.id,
    locationId: ctx.order.locationId,
    payer,
    recipientCityRef: address.npCityRef,
    recipientWarehouseRef: address.npWarehouseRef,
    weightKg: params.weightKg.toFixed(3),
    seats: params.seats,
    description: common.Description,
  };
  const claim = await withActor(db, actor.id, async (tx) => {
    await tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.id, ctx.order.id))
      .for("update");
    const [current] = await tx.select().from(shipments).where(eq(shipments.orderId, ctx.order.id));
    if (current?.npRef && current.ttnNumber) {
      return { id: current.id, ttnNumber: current.ttnNumber };
    }
    if (isBeingCreated(current, now)) {
      throw new ValidationError(
        "ТТН для цього замовлення вже створюється. Зачекайте хвилину й оновіть сторінку.",
      );
    }
    const values = {
      ...base,
      status: "draft" as const,
      errorText: null,
      creatingSince: now,
      scanSheetId: null,
    };
    if (current) {
      await tx.update(shipments).set(values).where(eq(shipments.id, current.id));
      return { id: current.id, ttnNumber: null };
    }
    const [created] = await tx.insert(shipments).values(values).returning({ id: shipments.id });
    return { id: created!.id, ttnNumber: null };
  });
  if (claim.ttnNumber !== null) {
    return { id: claim.id, ttnNumber: claim.ttnNumber, duplicate: true };
  }
  const shipmentId = claim.id;

  const fail = async (error: unknown): Promise<never> => {
    const message = error instanceof NpError ? error.message : "Не вдалося створити ТТН.";
    await withActor(db, actor.id, (tx) =>
      tx
        .update(shipments)
        .set({ status: "error", errorText: message, creatingSince: null })
        .where(eq(shipments.id, shipmentId)),
    );
    throw error;
  };

  try {
    const recipient = await ensureRecipient(db, actor, ctx, api);
    const doorAddressRef =
      ctx.order.npDeliveryKind === "courier"
        ? await ensureRecipientAddress(db, actor, ctx, recipient, api)
        : null;
    const properties = {
      ...common,
      ...(doorAddressRef ? { RecipientAddress: doorAddressRef } : {}),
      DateTime: npDate(ctx.order.orderDate, todayIso(now)),
      Recipient: recipient.counterpartyRef,
      ContactRecipient: recipient.contactRef,
    };
    const save = (methodProperties: typeof properties) =>
      callNp<SaveDocument>(
        db,
        { modelName: "InternetDocument", calledMethod: "save", methodProperties },
        api,
      );
    let weightKg = params.weightKg;
    let result: Awaited<ReturnType<typeof save>>;
    try {
      result = await save(properties);
    } catch (error) {
      // Відділення «до 30 кг на місце», а з порожнім боксом вийшло 30,6: повторюємо один раз з вагою
      // в межах ліміту, як роблять вручну (D355). Інші помилки як є.
      const limit = error instanceof NpError ? warehouseWeightLimit(error.message) : null;
      const allowed = limit === null ? null : weightWithinLimit(weightKg, params.seats, limit);
      if (allowed === null) throw error;
      weightKg = allowed;
      properties.Weight = String(allowed);
      result = await save(properties);
    }
    const document = result.data[0];
    if (!document?.Ref || !document.IntDocNumber) {
      throw new NpError("Нова Пошта не повернула номер накладної.");
    }
    const cost = Number(document.CostOnSite);
    const ttnNumber = document.IntDocNumber;
    const record = () =>
      withActor(db, actor.id, (tx) =>
        tx
          .update(shipments)
          .set({
            status: "created",
            npRef: document.Ref,
            creatingSince: null,
            weightKg: weightKg.toFixed(3),
            ttnNumber,
            costUah: Number.isFinite(cost) ? cost.toFixed(2) : null,
            recipientCounterpartyRef: recipient.counterpartyRef,
            recipientContactRef: recipient.contactRef,
            createdInNpAt: now,
            errorText: null,
            statusText: null,
            requestPayload: properties,
            responsePayload: {
              ...document,
              warnings: result.warnings,
              order: ttnOrderOf({ ...ctx, params }),
            },
          })
          .where(eq(shipments.id, shipmentId)),
      );
    // ТТН уже є в Новій Пошті: короткий збій бази не повинен її загубити.
    try {
      await record().catch(record);
    } catch (error) {
      await reportError({ source: "route", error });
      throw new NpError(
        `ТТН № ${ttnNumber} створено в Новій Пошті, але CRM її не записала. Другу не створюйте: видаліть цю в кабінеті Нової Пошти чи зверніться до розробника.`,
      );
    }
    return { id: shipmentId, ttnNumber, duplicate: false };
  } catch (error) {
    return fail(error);
  }
}

/** Чи каже трекінг, що накладну вже видалено (код 2). Якщо спитати не вдалось, вважаємо, що ні. */
async function isDeletedInNp(
  db: AnyPgDatabase,
  ttnNumber: string | null,
  api?: CallApi,
): Promise<boolean> {
  if (!ttnNumber) return false;
  try {
    const { data } = await callNp<{ StatusCode?: string | number }>(
      db,
      {
        modelName: "TrackingDocument",
        calledMethod: "getStatusDocuments",
        methodProperties: { Documents: [{ DocumentNumber: ttnNumber, Phone: "" }] },
      },
      api,
    );
    return String(data[0]?.StatusCode ?? "") === "2";
  } catch {
    return false;
  }
}

/**
 * Видаляє ТТН у Новій Пошті й у нас. Нова Пошта дозволяє це лише до передачі у відділення; якщо
 * вже не можна, її текст помилки показуємо як є й нічого не видаляємо (D130). Якщо накладну вже
 * видалили в кабінеті, прибираємо її лише в нас (D393). Запис про накладну лишається в журналі змін.
 */
export async function deleteShipment(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  api?: CallApi,
): Promise<void> {
  const ctx = await loadContext(db, orderId);
  assertCanWrite(actor, ctx.order.locationId);
  const shipment = ctx.shipment;
  if (!shipment) throw new ValidationError("ТТН для цього замовлення немає.");
  if (!shipment.npRef && isBeingCreated(shipment, new Date())) {
    throw new ValidationError("ТТН саме створюється. Зачекайте хвилину й оновіть сторінку.");
  }
  if (shipment.npRef) {
    try {
      await callNp(
        db,
        {
          modelName: "InternetDocument",
          calledMethod: "delete",
          methodProperties: { DocumentRefs: shipment.npRef },
        },
        api,
      );
    } catch (error) {
      if (!(await isDeletedInNp(db, shipment.ttnNumber, api))) throw error;
    }
  }
  await withActor(db, actor.id, (tx) => tx.delete(shipments).where(eq(shipments.id, shipment.id)));
}

/** Накладна за ідентифікатором для стікера: право й локація перевіряються тут. */
export async function loadShipmentForSticker(
  db: AnyPgDatabase,
  actor: AppUser,
  shipmentId: string,
): Promise<{ npRef: string; ttnNumber: string }> {
  const id = parseInput(uuid, shipmentId);
  const [row] = await db.select().from(shipments).where(eq(shipments.id, id));
  if (!row?.npRef || !row.ttnNumber) throw new ValidationError("Накладну не знайдено.");
  if (!canAccessLocation(actor, row.locationId)) throw new ForbiddenError("Накладну не знайдено.");
  assertCanWrite(actor, row.locationId);
  return { npRef: row.npRef, ttnNumber: row.ttnNumber };
}
