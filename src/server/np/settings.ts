import { and, asc, eq, isNotNull, or } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import { boxTypes, clientContacts, locations, settings } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseInput, ValidationError } from "../errors";
import { type AppUser, requirePermission } from "../guards";
import { callNp, getNpApiKey, NpError } from "./client";

/**
 * Налаштування Нової Пошти для власника й менеджера (D386; B10, ТЗ 6.12): чи є ключ, перевірка з'єднання, відправник
 * для кожної локації і вага порожніх боксів. Ключ у базі не зберігаємо (D122): тут лише те, чи він
 * є, та результат останньої перевірки.
 */

const CHECK_KEY = "np.last_check";
const senderLabelKey = (locationCode: string) => `np.sender_labels.${locationCode}`;
const thirdPartyKey = (locationCode: string) => `np.third_party.${locationCode}`;

function assertCanManage(actor: AppUser): void {
  requirePermission(actor, "np_settings", "write");
}

export type NpLastCheck = { ok: boolean; at: string; message: string };

export type NpLocationSender = {
  locationId: string;
  code: string;
  name: string;
  isConfigured: boolean;
  phone: string | null;
  senderName: string | null;
  contactName: string | null;
  addressName: string | null;
  /** Хто платить за доставку як «Третя особа» (D400); `null`: не задано. */
  thirdPartyName: string | null;
};

export type NpSettingsView = {
  hasKey: boolean;
  lastCheck: NpLastCheck | null;
  locations: NpLocationSender[];
  boxTypes: { id: string; name: string; emptyWeightKg: string | null }[];
};

type SenderLabels = { sender?: string; contact?: string; address?: string; cityRef?: string };

async function readSetting<T>(db: AnyPgDatabase, key: string): Promise<T | null> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key));
  return (row?.value as T | undefined) ?? null;
}

/** Екран «Нова Пошта»: стан ключа, відправники локацій і вага тари. */
export async function getNpSettings(db: AnyPgDatabase, actor: AppUser): Promise<NpSettingsView> {
  assertCanManage(actor);
  const [lastCheck, locationRows, typeRows] = await Promise.all([
    readSetting<NpLastCheck>(db, CHECK_KEY),
    db.select().from(locations).where(eq(locations.isActive, true)).orderBy(asc(locations.name)),
    db
      .select({
        id: boxTypes.id,
        name: boxTypes.name,
        emptyWeightKg: boxTypes.emptyWeightKg,
      })
      .from(boxTypes)
      .where(and(eq(boxTypes.isActive, true), eq(boxTypes.isClientOwned, false)))
      .orderBy(asc(boxTypes.sort)),
  ]);
  const labels = await Promise.all(
    locationRows.map((row) => readSetting<SenderLabels>(db, senderLabelKey(row.code))),
  );
  const thirdParties = await Promise.all(
    locationRows.map((row) => readSetting<NpThirdParty>(db, thirdPartyKey(row.code))),
  );
  const hasKey = getNpApiKey() !== null;
  return {
    hasKey,
    // Без ключа давній успіх уже не чинний (Н1): не показуємо його як «З'єднання працює».
    lastCheck: !hasKey && lastCheck?.ok ? null : lastCheck,
    locations: locationRows.map((row, index) => ({
      locationId: row.id,
      code: row.code,
      name: row.name,
      isConfigured: Boolean(row.npSenderRef && row.npSenderContactRef && row.npSenderAddressRef),
      phone: row.npSenderPhone,
      senderName: labels[index]?.sender ?? null,
      contactName: labels[index]?.contact ?? null,
      addressName: labels[index]?.address ?? null,
      thirdPartyName: thirdParties[index]?.name ?? null,
    })),
    boxTypes: typeRows,
  };
}

async function writeSetting(
  tx: Parameters<Parameters<AnyPgDatabase["transaction"]>[0]>[0],
  key: string,
  value: unknown,
): Promise<void> {
  await tx
    .insert(settings)
    .values({ key, value: value as object })
    .onConflictDoUpdate({ target: settings.key, set: { value: value as object } });
}

/** «Перевірити з'єднання»: найдешевший виклик (список відправників). Результат зберігаємо. */
export async function checkNpConnection(db: AnyPgDatabase, actor: AppUser): Promise<NpLastCheck> {
  assertCanManage(actor);
  let result: NpLastCheck;
  try {
    const { data } = await callNp(db, {
      modelName: "Counterparty",
      calledMethod: "getCounterparties",
      methodProperties: { CounterpartyProperty: "Sender", Page: "1", Limit: "20" },
    });
    result = {
      ok: true,
      at: new Date().toISOString(),
      message: `З'єднання працює. Відправників у вашому акаунті: ${data.length}.`,
    };
  } catch (error) {
    if (!(error instanceof NpError)) throw error;
    result = { ok: false, at: new Date().toISOString(), message: error.message };
  }
  await withActor(db, actor.id, (tx) => writeSetting(tx, CHECK_KEY, result));
  return result;
}

// ---------------------------------------------------------------------------------------------
// Відправник локації
// ---------------------------------------------------------------------------------------------

export type NpOption = { ref: string; name: string; cityRef?: string };

type RawRef = { Ref?: string; Description?: string; CityRef?: string };

const toOptions = (rows: RawRef[]): NpOption[] =>
  rows
    .filter((row): row is RawRef & { Ref: string } => typeof row.Ref === "string")
    .map((row) => ({
      ref: row.Ref,
      name: row.Description?.trim() || row.Ref,
      ...(row.CityRef ? { cityRef: row.CityRef } : {}),
    }));

/** Відправники (контрагенти) з акаунта Нової Пошти. */
export async function listNpSenders(db: AnyPgDatabase, actor: AppUser): Promise<NpOption[]> {
  assertCanManage(actor);
  const { data } = await callNp<RawRef>(db, {
    modelName: "Counterparty",
    calledMethod: "getCounterparties",
    methodProperties: { CounterpartyProperty: "Sender", Page: "1", Limit: "50" },
  });
  return toOptions(data);
}

/** Контактні особи й адреси вибраного відправника. */
export async function listNpSenderDetails(
  db: AnyPgDatabase,
  actor: AppUser,
  senderRef: string,
): Promise<{ contacts: NpOption[]; addresses: NpOption[] }> {
  assertCanManage(actor);
  const ref = parseInput(z.string().min(1, "Оберіть відправника.").max(100), senderRef);
  const [contacts, addresses] = await Promise.all([
    callNp<RawRef>(db, {
      modelName: "Counterparty",
      calledMethod: "getCounterpartyContactPersons",
      methodProperties: { Ref: ref, Page: "1" },
    }),
    callNp<RawRef>(db, {
      modelName: "Counterparty",
      calledMethod: "getCounterpartyAddresses",
      methodProperties: { Ref: ref, CounterpartyProperty: "Sender" },
    }),
  ]);
  return { contacts: toOptions(contacts.data), addresses: toOptions(addresses.data) };
}

const PHONE = /^\+380[0-9]{9}$/;

const senderSchema = z.object({
  locationId: z.string().uuid("Оберіть локацію."),
  senderRef: z.string().min(1, "Оберіть відправника.").max(100),
  contactRef: z.string().min(1, "Оберіть контактну особу.").max(100),
  addressRef: z.string().min(1, "Оберіть адресу відправлення.").max(100),
  /** Місто адреси відправлення: Нова Пошта вимагає його в накладній. */
  cityRef: z.string().min(1, "У адреси відправлення немає міста. Оберіть іншу адресу.").max(100),
  phone: z.string().regex(PHONE, "Телефон у форматі +380501234567."),
  senderName: z.string().max(200).optional(),
  contactName: z.string().max(200).optional(),
  addressName: z.string().max(300).optional(),
});

export type SaveLocationSenderInput = z.input<typeof senderSchema>;

/** Зберігає відправника локації (контрагент, контактна особа, адреса, телефон). Власник і менеджер (D386). */
export async function saveLocationSender(
  db: AnyPgDatabase,
  actor: AppUser,
  input: SaveLocationSenderInput,
): Promise<void> {
  assertCanManage(actor);
  const data = parseInput(senderSchema, input);
  await withActor(db, actor.id, async (tx) => {
    const [location] = await tx.select().from(locations).where(eq(locations.id, data.locationId));
    if (!location) throw new ValidationError("Локацію не знайдено.");
    // Інший відправник, найчастіше інший кабінет (ТОВ замість приватної особи, D358): одержувачів,
    // створених у старому кабінеті, новий не знає. Забуваємо їх, наступна ТТН створить заново.
    if (location.npSenderRef && location.npSenderRef !== data.senderRef) {
      await tx
        .update(clientContacts)
        .set({ npCounterpartyRef: null, npContactRef: null })
        .where(
          or(isNotNull(clientContacts.npCounterpartyRef), isNotNull(clientContacts.npContactRef)),
        );
      // Третя особа (D400) теж із кабінету старого відправника: її обирають заново.
      await tx.delete(settings).where(eq(settings.key, thirdPartyKey(location.code)));
    }
    await tx
      .update(locations)
      .set({
        npSenderRef: data.senderRef,
        npSenderContactRef: data.contactRef,
        npSenderAddressRef: data.addressRef,
        npSenderPhone: data.phone,
      })
      .where(eq(locations.id, data.locationId));
    await writeSetting(tx, senderLabelKey(location.code), {
      sender: data.senderName ?? "",
      contact: data.contactName ?? "",
      address: data.addressName ?? "",
      cityRef: data.cityRef,
    } satisfies SenderLabels);
  });
}

// ---------------------------------------------------------------------------------------------
// Третя особа, що платить за доставку (D400)
// ---------------------------------------------------------------------------------------------

export type NpThirdParty = { ref: string; name: string };

/** Третя особа локації: контрагент із кабінету Нової Пошти. `null`: не задано. */
export async function getThirdParty(
  db: AnyPgDatabase,
  locationId: string,
): Promise<NpThirdParty | null> {
  const [location] = await db
    .select({ code: locations.code })
    .from(locations)
    .where(eq(locations.id, locationId));
  return location ? readSetting<NpThirdParty>(db, thirdPartyKey(location.code)) : null;
}

/**
 * Компанії, які Нова Пошта дозволяє вказувати платником «Третя особа». Список порожній, доки Нова
 * Пошта не ввімкне цю послугу для кабінету відправника.
 */
export async function listNpThirdParties(db: AnyPgDatabase, actor: AppUser): Promise<NpOption[]> {
  assertCanManage(actor);
  const { data } = await callNp<RawRef>(db, {
    modelName: "Counterparty",
    calledMethod: "getCounterparties",
    methodProperties: { CounterpartyProperty: "ThirdPerson", Page: "1", Limit: "50" },
  });
  return toOptions(data);
}

const thirdPartySchema = z.object({
  locationId: z.string().uuid("Оберіть локацію."),
  /** Порожньо: прибрати третю особу. */
  ref: z.string().max(100),
  name: z.string().max(200),
});

/** Зберігає чи прибирає третю особу локації. Власник і менеджер (D386). */
export async function saveLocationThirdParty(
  db: AnyPgDatabase,
  actor: AppUser,
  input: z.input<typeof thirdPartySchema>,
): Promise<void> {
  assertCanManage(actor);
  const data = parseInput(thirdPartySchema, input);
  await withActor(db, actor.id, async (tx) => {
    const [location] = await tx.select().from(locations).where(eq(locations.id, data.locationId));
    if (!location) throw new ValidationError("Локацію не знайдено.");
    const key = thirdPartyKey(location.code);
    if (data.ref) {
      await writeSetting(tx, key, {
        ref: data.ref,
        name: data.name || data.ref,
      } satisfies NpThirdParty);
    } else {
      await tx.delete(settings).where(eq(settings.key, key));
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Вага порожніх боксів
// ---------------------------------------------------------------------------------------------

export const MAX_EMPTY_WEIGHT_KG = 100;

const DEFAULT_EMPTY_KEY = "np.default_empty_box_kg";

/** Скільки кг додавати на бокс, коли вага порожнього бокса невідома (D166); типово 1. */
export async function getDefaultEmptyBoxKg(db: AnyPgDatabase): Promise<number> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, DEFAULT_EMPTY_KEY));
  const value = Number(row?.value);
  return Number.isFinite(value) && value >= 0 && value <= MAX_EMPTY_WEIGHT_KG ? value : 1;
}

type EmptyWeightInput = { boxTypeId: string; weightKg: string | null };

/** Перевіряє тип і вагу: рядок «1,5» стає «1.500», порожній знімає вагу. */
function parseEmptyWeight(input: EmptyWeightInput): { boxTypeId: string; weight: string | null } {
  const boxTypeId = parseInput(z.string().uuid("Оберіть тип бокса."), input.boxTypeId);
  const raw = input.weightKg?.trim().replace(",", ".") ?? "";
  if (raw === "") return { boxTypeId, weight: null };
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_EMPTY_WEIGHT_KG) {
    throw new ValidationError(`Вага від 0,001 до ${MAX_EMPTY_WEIGHT_KG} кг.`);
  }
  return { boxTypeId, weight: value.toFixed(3) };
}

/** Вага порожнього бокса в кг (D127). Порожнє значення знімає вагу. Власник і менеджер (D386). */
export async function setBoxTypeEmptyWeight(
  db: AnyPgDatabase,
  actor: AppUser,
  input: EmptyWeightInput,
): Promise<void> {
  await setBoxTypeEmptyWeights(db, actor, [input]);
}

/**
 * Вага всіх типів боксів однією дією «Зберегти вагу» (D351), як у прототипі: спершу перевіряються
 * всі значення, потім одна транзакція. Помилка в одному полі не зберігає нічого.
 */
export async function setBoxTypeEmptyWeights(
  db: AnyPgDatabase,
  actor: AppUser,
  inputs: EmptyWeightInput[],
): Promise<void> {
  assertCanManage(actor);
  const parsed = inputs.map(parseEmptyWeight);
  await withActor(db, actor.id, async (tx) => {
    for (const { boxTypeId, weight } of parsed) {
      const updated = await tx
        .update(boxTypes)
        .set({ emptyWeightKg: weight })
        .where(eq(boxTypes.id, boxTypeId))
        .returning({ id: boxTypes.id });
      if (updated.length === 0) throw new ValidationError("Тип бокса не знайдено.");
    }
  });
}
