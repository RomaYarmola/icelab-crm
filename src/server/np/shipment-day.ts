import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  boxTypes,
  clientAddresses,
  clientOwnBoxes,
  clients,
  locations,
  npScanSheets,
  orders,
  shipments,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import {
  SHIPMENT_ORDER_STATUSES,
  SHIPMENT_STATUS_LABELS,
  type ShipmentStatus,
} from "@/constants/np";
import { isIsoDate } from "@/utils/isoDate";
import { parseInput, ValidationError } from "../errors";
import { type AppUser, locationScope, requirePermission } from "../guards";
import { loadSender, type NpPayerValue } from "./shipments";
import { loadBoxLineViews } from "../order-boxes";
import {
  boxLinesForShipment,
  boxSpec,
  normalizeNpPhone,
  shipmentBlockers,
  shipmentParams,
} from "./shipment-rules";
import { getDefaultEmptyBoxKg } from "./settings";
import { isWeightLimited, ttnChanges } from "./ttn-changes";

/**
 * «ТТН на день» (B10, ТЗ 6.8): замовлення Нової Пошти на дату з тим, що заважає створити накладну, і
 * станом уже створених. Виберіть замовлення галочками й створіть їх по одному (D124). Сум тут немає.
 */

export type ShipmentDayRow = {
  orderId: string;
  number: number | null;
  clientId: string;
  clientName: string;
  locationName: string;
  status: string;
  recipient: string;
  /** Окремо для вікна «Дані отримувача» (D321). */
  recipientName: string | null;
  recipientPhone: string | null;
  /** Телефону одержувача немає чи він не у форматі +380: ТТН не створити. */
  needsPhone: boolean;
  addressText: string;
  weightKg: number;
  /** ТТН створено з меншою вагою, ніж розрахована: в межах ліміту відділення (D355). */
  weightLimited: boolean;
  /** Що в замовленні змінили після створення ТТН (D425); порожньо, якщо нічого. */
  ttnChanges: string[];
  seats: number;
  /** Хто платить за доставку в новій ТТН: поле замовлення (D356). */
  payer: NpPayerValue;
  /** Що заважає створити ТТН (порожньо, якщо можна). */
  blockers: string[];
  /** Адреса «потребує уточнення»: виділяємо й ведемо на картку клієнта. */
  needsAddress: boolean;
  shipment: {
    id: string;
    status: ShipmentStatus;
    statusLabel: string;
    ttnNumber: string | null;
    errorText: string | null;
    /** Номер реєстру відправлень, у який увійшла ТТН (D366). */
    scanSheetNumber: string | null;
    /** ТТН можна взяти в новий реєстр: створена, ще не передана й без реєстру (D366). */
    readyForScanSheet: boolean;
  } | null;
  /** Можна вибрати галочкою: накладної ще немає (чи була помилка) і блокерів немає. */
  selectable: boolean;
};

export type ShipmentDay = {
  date: string;
  rows: ShipmentDayRow[];
};

/** Замовлення Нової Пошти на день для старшого локації, менеджера й власника. */
export async function listShipmentDay(
  db: AnyPgDatabase,
  actor: AppUser,
  query: { date: string; locationId?: string | null },
): Promise<ShipmentDay> {
  requirePermission(actor, "shipments", "write", { anyLocation: true });
  const date = parseInput(z.string().refine(isIsoDate, "Вкажіть дату."), query.date);
  const own = locationScope(actor);
  if (actor.role === "location_lead" && !own) return { date, rows: [] };
  const locationId = own ?? query.locationId ?? null;
  if (locationId && !z.string().uuid().safeParse(locationId).success) {
    throw new ValidationError("Некоректна локація.");
  }

  const rows = await db
    .select({
      order: orders,
      clientName: clients.name,
      locationName: locations.name,
      address: clientAddresses,
      shipment: shipments,
      scanSheetNumber: npScanSheets.number,
      boxType: {
        emptyWeightKg: boxTypes.emptyWeightKg,
        heightMm: boxTypes.heightMm,
        widthMm: boxTypes.widthMm,
        lengthMm: boxTypes.lengthMm,
      },
      ownBox: {
        emptyWeightKg: clientOwnBoxes.emptyWeightKg,
        heightMm: clientOwnBoxes.heightMm,
        widthMm: clientOwnBoxes.widthMm,
        lengthMm: clientOwnBoxes.lengthMm,
      },
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .leftJoin(clientAddresses, eq(clientAddresses.id, orders.addressId))
    .leftJoin(shipments, eq(shipments.orderId, orders.id))
    .leftJoin(npScanSheets, eq(npScanSheets.id, shipments.scanSheetId))
    .leftJoin(boxTypes, eq(boxTypes.id, orders.boxTypeId))
    .leftJoin(clientOwnBoxes, eq(clientOwnBoxes.id, orders.clientOwnBoxId))
    .where(
      and(
        isNull(orders.deletedAt),
        eq(orders.orderDate, date),
        eq(orders.deliveryMethod, "np"),
        inArray(orders.status, [...SHIPMENT_ORDER_STATUSES]),
        locationId ? eq(orders.locationId, locationId) : undefined,
      ),
    )
    .orderBy(asc(clients.name), asc(orders.number));

  const senderReady = new Map<string, boolean>();
  for (const locationIdValue of new Set(rows.map((row) => row.order.locationId))) {
    senderReady.set(locationIdValue, (await loadSender(db, locationIdValue)) !== null);
  }

  const defaultEmptyKg = await getDefaultEmptyBoxKg(db);
  const lineViews = await loadBoxLineViews(
    db,
    rows.map((row) => row.order.id),
  );

  return {
    date,
    rows: rows.map(
      ({
        order,
        clientName,
        locationName,
        address,
        shipment,
        scanSheetNumber,
        boxType,
        ownBox,
      }) => {
        const hasTtn = Boolean(shipment?.npRef);
        const blockers = hasTtn
          ? []
          : shipmentBlockers({
              order: {
                status: order.status,
                deliveryMethod: order.deliveryMethod,
                npDeliveryKind: order.npDeliveryKind,
                recipientName: order.recipientName,
                recipientPhone: order.recipientPhone,
                kgToProduce: order.kgToProduce,
                boxCount: order.boxCount,
                total: order.total,
              },
              address: address
                ? {
                    kind: address.kind,
                    isResolved: address.isResolved,
                    npCityRef: address.npCityRef,
                    npWarehouseRef: address.npWarehouseRef,
                    npStreetRef: address.npStreetRef,
                    building: address.building,
                  }
                : null,
              senderReady: senderReady.get(order.locationId) ?? false,
              hasActiveShipment: false,
            });
        const spec = boxSpec(order.clientOwnBoxId ? ownBox : null, boxType);
        const params = shipmentParams({
          kgToProduce: order.kgToProduce,
          boxCount: order.boxCount,
          emptyWeightKg: spec.emptyWeightKg,
          defaultEmptyKg,
          dimensions: spec.dimensions,
          lines: boxLinesForShipment(lineViews.get(order.id) ?? []),
        });
        const current = { order, address, boxLines: lineViews.get(order.id) ?? [], params };
        return {
          orderId: order.id,
          number: order.number,
          clientId: order.clientId,
          clientName,
          locationName,
          status: order.status,
          recipient: [order.recipientName, order.recipientPhone].filter(Boolean).join(", "),
          recipientName: order.recipientName,
          recipientPhone: order.recipientPhone,
          needsPhone: !hasTtn && !normalizeNpPhone(order.recipientPhone),
          addressText:
            [
              address?.cityText,
              address?.npWarehouseNumber ? `відділення № ${address.npWarehouseNumber}` : null,
              address?.addressText,
            ]
              .filter(Boolean)
              .join(", ") || "Адреса не вказана",
          // Створена ТТН показує вагу, з якою її створено (могла бути зменшена до ліміту, D355).
          weightKg: hasTtn && shipment?.weightKg ? Number(shipment.weightKg) : params.weightKg,
          weightLimited: isWeightLimited(shipment, current),
          ttnChanges: ttnChanges(shipment, current),
          seats: hasTtn && shipment ? shipment.seats : params.seats,
          payer: order.npPayer,
          blockers,
          needsAddress: Boolean(address && !address.isResolved),
          shipment: shipment
            ? {
                id: shipment.id,
                status: shipment.status,
                statusLabel: SHIPMENT_STATUS_LABELS[shipment.status],
                ttnNumber: shipment.ttnNumber,
                errorText: shipment.errorText,
                scanSheetNumber,
                readyForScanSheet:
                  shipment.status === "created" &&
                  Boolean(shipment.npRef && shipment.ttnNumber) &&
                  !shipment.scanSheetId,
              }
            : null,
          selectable: !hasTtn && blockers.length === 0,
        };
      },
    ),
  };
}
