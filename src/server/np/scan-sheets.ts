import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import { SHIPMENT_ORDER_STATUSES } from "@/constants/np";
import { locations, npScanSheets, orders, shipments } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { isIsoDate, todayIso } from "@/utils/isoDate";
import { parseInput, ValidationError } from "../errors";
import { type AppUser, locationScope, requirePermission } from "../guards";
import { callNp, NpError } from "./client";
import { npDate } from "./shipment-rules";

/**
 * Реєстр відправлень Нової Пошти (D366). Роман: коли відправлень більше одного, у відділення
 * передають реєстр. «Створити реєстр» на екрані «Накладні» бере всі ТТН обраного дня, які створено й
 * ще не передано (статус «Створено») і яких ще немає в реєстрі, по одному реєстру на локацію (у
 * локації своя точка відправки). Кожне натискання робить новий реєстр; вилучати ТТН чи видаляти
 * реєстр у CRM не можна, лише в кабінеті Нової Пошти.
 */

type CallApi = Parameters<typeof callNp>[2];

export type ScanSheetView = {
  id: string;
  number: string;
  locationName: string;
  documentsCount: number;
  createdAt: Date;
};

export type ScanSheetsResult = {
  created: ScanSheetView[];
  /** Що не ввійшло: текст Нової Пошти по ТТН або по локації. */
  errors: string[];
};

const dayQuery = z.object({
  date: z.string().refine(isIsoDate, "Вкажіть дату."),
  locationId: z.string().uuid("Некоректна локація.").nullish(),
});

/** Локація, у межах якої діє роль: своя для старшого локації, інакше вибір у шапці. */
function scopeLocation(actor: AppUser, requested: string | null | undefined): string | null {
  return locationScope(actor) ?? requested ?? null;
}

type Doc = { ref: string; ttn: string };

type InsertPart = {
  Ref?: unknown;
  Number?: unknown;
  Errors?: unknown;
  Success?: unknown;
  Data?: unknown;
};

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asText = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/**
 * Розбирає відповідь `ScanSheet/insertDocuments`. Нова Пошта кладе номер і ідентифікатор реєстру
 * зверху, а списки успішних і помилкових ТТН то зверху, то в `Data`, помилки буває рядком або
 * об'єктом `{ Ref, Number, Error }`, тому читаємо обидва місця.
 */
export function parseInsertResult(
  data: InsertPart[],
  docs: Doc[],
): { ref: string | null; number: string | null; included: string[]; errors: string[] } {
  const top = data[0] ?? {};
  const inner = (top.Data && typeof top.Data === "object" ? top.Data : {}) as InsertPart;
  const ref = asText(top.Ref) ?? asText(inner.Ref);
  const number = asText(top.Number) ?? asText(inner.Number);
  const byNumber = new Map(docs.map((doc) => [doc.ttn, doc.ref]));
  const byRef = new Map(docs.map((doc) => [doc.ref, doc.ttn]));

  const failed = new Set<string>();
  const errors: string[] = [];
  for (const item of [...asList(top.Errors), ...asList(inner.Errors)]) {
    if (typeof item === "string") {
      if (item.trim()) errors.push(item.trim());
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const entry = item as { Ref?: unknown; Number?: unknown; Error?: unknown };
    const docRef =
      asText(entry.Ref) ?? (asText(entry.Number) ? byNumber.get(asText(entry.Number)!) : undefined);
    const ttn = asText(entry.Number) ?? (docRef ? byRef.get(docRef) : undefined);
    if (docRef) failed.add(docRef);
    const text = asText(entry.Error) ?? "Нова Пошта не додала ТТН до реєстру.";
    errors.push(ttn ? `ТТН ${ttn}: ${text}` : text);
  }

  const success = [...asList(top.Success), ...asList(inner.Success)]
    .map((item) =>
      item && typeof item === "object"
        ? (asText((item as { Ref?: unknown }).Ref) ??
          byNumber.get(asText((item as { Number?: unknown }).Number) ?? ""))
        : null,
    )
    .filter((value): value is string => Boolean(value && byRef.has(value)));
  const included =
    success.length > 0
      ? [...new Set(success)]
      : docs.map((doc) => doc.ref).filter((r) => !failed.has(r));
  return { ref, number, included: ref ? included : [], errors };
}

/**
 * Створює реєстри з ТТН дня, яких ще немає в реєстрі: по одному на локацію. Помилка однієї
 * локації не зупиняє інші й повертається текстом.
 */
export async function createScanSheets(
  db: AnyPgDatabase,
  actor: AppUser,
  query: { date: string; locationId?: string | null },
  api?: CallApi,
  now: Date = new Date(),
): Promise<ScanSheetsResult> {
  requirePermission(actor, "shipments", "write", { anyLocation: true });
  const { date, locationId: requested } = parseInput(dayQuery, query);
  if (actor.role === "location_lead" && !locationScope(actor)) {
    throw new ValidationError("Немає ТТН без реєстру за цей день.");
  }
  const locationId = scopeLocation(actor, requested);

  const rows = await db
    .select({
      ref: shipments.npRef,
      ttn: shipments.ttnNumber,
      locationId: shipments.locationId,
      locationName: locations.name,
    })
    .from(shipments)
    .innerJoin(orders, eq(orders.id, shipments.orderId))
    .innerJoin(locations, eq(locations.id, shipments.locationId))
    .where(
      and(
        isNull(orders.deletedAt),
        eq(orders.orderDate, date),
        // Ті самі замовлення, що й на екрані: ТТН скасованого у відділення не здають (D426).
        eq(orders.deliveryMethod, "np"),
        inArray(orders.status, [...SHIPMENT_ORDER_STATUSES]),
        eq(shipments.status, "created"),
        isNotNull(shipments.npRef),
        isNotNull(shipments.ttnNumber),
        isNull(shipments.scanSheetId),
        locationId ? eq(shipments.locationId, locationId) : undefined,
      ),
    )
    .orderBy(asc(locations.name), asc(shipments.ttnNumber));
  if (rows.length === 0) throw new ValidationError("Немає ТТН без реєстру за цей день.");

  const groups = new Map<string, { name: string; docs: Doc[] }>();
  for (const row of rows) {
    const group = groups.get(row.locationId) ?? { name: row.locationName, docs: [] };
    group.docs.push({ ref: row.ref!, ttn: row.ttn! });
    groups.set(row.locationId, group);
  }

  const result: ScanSheetsResult = { created: [], errors: [] };
  for (const [groupLocationId, group] of groups) {
    const prefix = groups.size > 1 ? `${group.name}: ` : "";
    try {
      const response = await callNp<InsertPart>(
        db,
        {
          modelName: "ScanSheet",
          calledMethod: "insertDocuments",
          methodProperties: {
            DocumentRefs: group.docs.map((doc) => doc.ref),
            Date: npDate(date, todayIso(now)),
          },
        },
        api,
      );
      const parsed = parseInsertResult(response.data, group.docs);
      result.errors.push(...parsed.errors.map((error) => prefix + error));
      if (!parsed.ref || !parsed.number || parsed.included.length === 0) {
        if (parsed.errors.length === 0) {
          result.errors.push(`${prefix}Нова Пошта не повернула номер реєстру.`);
        }
        continue;
      }
      const sheet = await withActor(db, actor.id, async (tx) => {
        const [created] = await tx
          .insert(npScanSheets)
          .values({
            locationId: groupLocationId,
            npRef: parsed.ref!,
            number: parsed.number!,
            shipDate: date,
            documentsCount: parsed.included.length,
          })
          .returning();
        await tx
          .update(shipments)
          .set({ scanSheetId: created!.id })
          .where(inArray(shipments.npRef, parsed.included));
        return created!;
      });
      result.created.push({
        id: sheet.id,
        number: sheet.number,
        locationName: group.name,
        documentsCount: sheet.documentsCount,
        createdAt: sheet.createdAt,
      });
    } catch (error) {
      if (!(error instanceof NpError)) throw error;
      result.errors.push(prefix + error.message);
    }
  }
  return result;
}

/** Реєстри дня для екрана «Накладні», найновіші зверху. */
export async function listScanSheets(
  db: AnyPgDatabase,
  actor: AppUser,
  query: { date: string; locationId?: string | null },
): Promise<ScanSheetView[]> {
  requirePermission(actor, "shipments", "write", { anyLocation: true });
  const { date, locationId: requested } = parseInput(dayQuery, query);
  if (actor.role === "location_lead" && !locationScope(actor)) return [];
  const locationId = scopeLocation(actor, requested);
  return db
    .select({
      id: npScanSheets.id,
      number: npScanSheets.number,
      locationName: locations.name,
      documentsCount: npScanSheets.documentsCount,
      createdAt: npScanSheets.createdAt,
    })
    .from(npScanSheets)
    .innerJoin(locations, eq(locations.id, npScanSheets.locationId))
    .where(
      and(
        eq(npScanSheets.shipDate, date),
        locationId ? eq(npScanSheets.locationId, locationId) : undefined,
      ),
    )
    .orderBy(desc(npScanSheets.createdAt));
}

/** Реєстр для завантаження PDF: право й локація перевіряються тут. */
export async function loadScanSheetForPrint(
  db: AnyPgDatabase,
  actor: AppUser,
  scanSheetId: string,
): Promise<{ npRef: string; number: string }> {
  const id = parseInput(z.string().uuid("Реєстр не знайдено."), scanSheetId);
  const [row] = await db.select().from(npScanSheets).where(eq(npScanSheets.id, id));
  if (!row) throw new ValidationError("Реєстр не знайдено.");
  requirePermission(actor, "shipments", "write", { recordLocationId: row.locationId });
  return { npRef: row.npRef, number: row.number };
}
