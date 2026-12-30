import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { clientAddresses, npCities, npWarehouses, type orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { addAddress } from "../client-details";
import { loadClientContact } from "../client-phones";
import type { AppUser } from "../guards";
import { normalizeCity, parseWarehouseNumber } from "../np/addresses";
import type { WarehousePick } from "./draft-warehouse";
import type { ParseResult } from "./schema";

/**
 * Відділення Нової Пошти із заявки (D403). Місто й номер, які назвала модель, шукає в нашій копії
 * довідника код: це точно й однаково щоразу. Один збіг стає вибраним відділенням чернетки, інакше
 * в «Неясно» пишемо, чого саме не знайдено. У картку клієнта нове відділення потрапляє лише після
 * «Підтвердити», тому до того воно живе в `draft_payload.npWarehouse`.
 */

export type WarehouseChoice = {
  pick: WarehousePick | null;
  /** Збережена адреса клієнта на це відділення. */
  addressId: string | null;
  /** Що саме не знайдено. */
  note: string | null;
};

// ---------------------------------------------------------------------------------------------
// Місто: відмінки
// ---------------------------------------------------------------------------------------------

/** Закінчення непрямих відмінків і чим вони стають у називному. Зайві варіанти відсіє довідник. */
const ENDINGS: [string, string[]][] = [
  ["ому", ["ий", "е"]],
  ["ого", ["ий", "е"]],
  ["ій", ["а"]],
  ["ові", ["ів"]],
  ["ова", ["ів"]],
  ["еві", ["ів", "їв"]],
  ["ева", ["ів", "їв"]],
  ["єві", ["їв"]],
  ["єва", ["їв"]],
  ["полі", ["піль"]],
  ["поля", ["піль"]],
  ["розі", ["ріг"]],
  ["рогу", ["ріг"]],
  ["рога", ["ріг"]],
  ["ці", ["ця", "ка", "к", "ець"]],
  ["ця", ["ець"]],
  ["зі", ["га"]],
  ["ах", ["и", "а"]],
  ["ях", ["і", "я"]],
  ["ів", ["и", "і"]],
  ["ю", ["я", "й"]],
  ["у", ["а", ""]],
  ["і", ["", "а", "я", "ь", "о"]],
  ["ї", ["я", "й"]],
  ["и", ["а"]],
  ["а", ["", "о"]],
  ["я", ["ь", "й"]],
];
const MAX_VARIANTS = 400;

function wordVariants(word: string): string[] {
  const result = [word];
  for (const [ending, replacements] of ENDINGS) {
    if (!word.endsWith(ending)) continue;
    const stem = word.slice(0, -ending.length);
    result.push(
      ...replacements.map((replacement) => stem + replacement).filter((name) => name.length > 2),
    );
  }
  // «До Сум», «до Черкас»: у родовому множини закінчення немає.
  if (/[бвгґджзклмнпрстфхцчшщ]$/u.test(word)) result.push(`${word}и`, `${word}і`);
  return [...new Set(result)];
}

/** Можливі назви в називному відмінку: «вінницю» → «вінниця», «білу церкву» → «біла церква». */
export function cityNameVariants(name: string): string[] {
  let variants = [""];
  for (const part of name.split(/([ -])/)) {
    const options = part === " " || part === "-" ? [part] : wordVariants(part);
    variants = variants.flatMap((start) => options.map((option) => start + option));
    if (variants.length > MAX_VARIANTS) return [name];
  }
  return variants;
}

// ---------------------------------------------------------------------------------------------
// Номер: різні записи
// ---------------------------------------------------------------------------------------------

/** Після числа йде вага, розмір, час, дата чи гроші: це не номер відділення. */
const NOT_NUMBER =
  "(?!\\d|[.,:/-]\\d|\\s*-?\\s*(?:кг|кіл|мм|год|грн|₴|шт|бокс|числ|січ|лют|берез|квіт|трав|черв|лип|серп|верес|жовт|листоп|груд)|\\s*л(?!\\p{L})|-?(?:го|те)(?!\\p{L}))";
const NUMBER_FIRST =
  /(?<![\d.,:/-])(\d{1,5})(?:[ \t]*-?[ \t]*(?:е|те|ге|ме|му|го|ому))?[ \t]*(?:відділ\p{L}*|відд(?!\p{L})|поштомат\p{L}*)/giu;
const NUMBER_LAST = new RegExp(
  `(?<!\\p{L})(?:відділ\\p{L}*|відд\\.?|поштомат\\p{L}*|нп|нов\\p{L}+[ \\t]+пошт\\p{L}*|склад\\p{L}*)[ \\t]*(?:№|#|номер)?[ \\t]*(\\d{1,5})${NOT_NUMBER}`,
  "giu",
);

/**
 * Номер відділення, названий у тексті: «20 відділення», «відділення № 20», «склад 20», «НП 20».
 * `null`, коли номера немає або названо різні.
 */
export function warehouseNumberInText(text: string): string | null {
  const found = new Set(
    [...text.matchAll(NUMBER_FIRST), ...text.matchAll(NUMBER_LAST)].map((match) =>
      String(Number(match[1])),
    ),
  );
  found.delete("0");
  return found.size === 1 ? [...found][0]! : null;
}

const toWarehouse = (delivery: ParseResult["delivery"]) =>
  delivery.method === "np" && delivery.np_kind !== "courier";

/** Номер відділення, якого модель не віддала, хоча в тексті він є (як тип льоду, D304). */
export function reconcileWarehouse(text: string, parsed: ParseResult): ParseResult {
  if (!toWarehouse(parsed.delivery) || parsed.delivery.np_warehouse_number) return parsed;
  const number = warehouseNumberInText(text);
  if (!number) return parsed;
  return { ...parsed, delivery: { ...parsed.delivery, np_warehouse_number: number } };
}

// ---------------------------------------------------------------------------------------------
// Довідник
// ---------------------------------------------------------------------------------------------

type City = { ref: string; name: string };

/** Назва без уточнення в дужках: у довіднику дужки бувають і незакриті. */
const bareName = sql<string>`regexp_replace(translate(lower(${npCities.nameUa}), '’ʼ\`', ''''''''), ' *[(].*$', '')`;

async function citiesNamed(db: AnyPgDatabase, names: string[], area?: string): Promise<City[]> {
  const all = await db
    .select({ ref: npCities.ref, name: npCities.nameUa, area: npCities.areaUa })
    .from(npCities)
    .where(and(eq(npCities.isActive, true), inArray(bareName, names)))
    .orderBy(npCities.nameUa);
  // Названа область звужує однойменні; якщо її записано інакше, лишаємо всі.
  const inArea = area ? all.filter((row) => row.area?.toLowerCase() === area) : [];
  const rows = inArea.length > 0 ? inArea : all;
  // «Рівне» без уточнення це місто, а «Рівне (Львівська обл.)» село з такою самою назвою.
  const plain = rows.filter((row) => !row.name.includes("("));
  return plain.length === 1 ? plain : rows;
}

/** «Кельменці, Чернівецька обл.», «Кельменці Чернівецька область»: область після назви. */
const AREA = /[\s,]+(\p{L}+ька)\s+обл.*$/iu;

async function findCities(db: AnyPgDatabase, text: string): Promise<City[]> {
  const area = AREA.exec(text)?.[1]?.toLowerCase();
  const name = normalizeCity(text.replace(AREA, "").split(",")[0]!);
  if (!name) return [];
  const exact = await citiesNamed(db, [name], area);
  return exact.length > 0 ? exact : citiesNamed(db, cityNameVariants(name), area);
}

async function warehousesByNumber(
  db: AnyPgDatabase,
  cities: City[],
  number: string,
): Promise<WarehousePick[]> {
  const rows = await db
    .select({ ref: npWarehouses.ref, cityRef: npWarehouses.cityRef, name: npWarehouses.nameUa })
    .from(npWarehouses)
    .where(
      and(
        inArray(
          npWarehouses.cityRef,
          cities.map((city) => city.ref),
        ),
        eq(npWarehouses.number, number),
        eq(npWarehouses.isActive, true),
      ),
    );
  return rows.map((row) => ({
    cityRef: row.cityRef,
    warehouseRef: row.ref,
    number,
    text: `${cities.find((city) => city.ref === row.cityRef)!.name}, ${row.name}`,
  }));
}

/** Збережені адреси клієнта на діючі відділення з довідника. */
async function savedWarehouses(db: AnyPgDatabase, clientId: string) {
  const rows = await db
    .select({
      id: clientAddresses.id,
      phone: clientAddresses.recipientPhone,
      cityRef: npCities.ref,
      cityName: npCities.nameUa,
      warehouseRef: npWarehouses.ref,
      warehouseName: npWarehouses.nameUa,
      number: npWarehouses.number,
    })
    .from(clientAddresses)
    .innerJoin(npWarehouses, eq(npWarehouses.ref, clientAddresses.npWarehouseRef))
    .innerJoin(npCities, eq(npCities.ref, npWarehouses.cityRef))
    .where(
      and(
        eq(clientAddresses.clientId, clientId),
        eq(clientAddresses.kind, "np_warehouse"),
        eq(clientAddresses.isResolved, true),
        isNull(clientAddresses.removedAt),
        eq(npWarehouses.isActive, true),
      ),
    )
    .orderBy(clientAddresses.createdAt);
  return rows.map(({ cityName, warehouseName, ...row }) => ({
    ...row,
    text: `${cityName}, ${warehouseName}`,
  }));
}

const CITIES_NAMED = 3;
const nothing: WarehouseChoice = { pick: null, addressId: null, note: null };

/**
 * Відділення для чернетки за містом і номером із розбору. Коли названо лише щось одне, допомагають
 * збережені адреси клієнта: одна підхожа адреса однозначна («12 відділення» постійного клієнта).
 */
export async function chooseWarehouse(
  db: AnyPgDatabase,
  delivery: ParseResult["delivery"],
  clientId: string | null,
  recipientPhone: string | null,
): Promise<WarehouseChoice> {
  const cityText = delivery.city?.trim() || null;
  const number = parseWarehouseNumber(delivery.np_warehouse_number);
  if (!toWarehouse(delivery) || (!cityText && !number)) return nothing;
  // Довідник ще не завантажено: сказати, що міста немає, було б неправдою.
  const [any] = await db.select({ ref: npCities.ref }).from(npCities).limit(1);
  if (!any) return nothing;

  const cities = cityText ? await findCities(db, cityText) : [];
  if (cityText && cities.length === 0) {
    return { ...nothing, note: `Міста «${cityText}» немає в довіднику Нової Пошти.` };
  }
  const saved = clientId ? await savedWarehouses(db, clientId) : [];

  if (!cityText || !number) {
    const fitting = saved.filter((row) =>
      number ? row.number === number : cities.some((city) => city.ref === row.cityRef),
    );
    const [only] = fitting;
    if (only && fitting.length === 1) {
      const { cityRef, warehouseRef, text } = only;
      return {
        pick: { cityRef, warehouseRef, number: only.number, text },
        addressId: only.id,
        note: null,
      };
    }
    return {
      ...nothing,
      note: number
        ? `Не вказано місто для відділення № ${number}.`
        : `Не вказано номер відділення Нової Пошти: ${cities.length === 1 ? cities[0]!.name : cityText}.`,
    };
  }

  const found = await warehousesByNumber(db, cities, number);
  const [pick] = found;
  if (!pick) {
    return {
      ...nothing,
      note: `Відділення № ${number} немає в довіднику Нової Пошти: ${cities.length === 1 ? cities[0]!.name : cityText}.`,
    };
  }
  if (found.length > 1) {
    const names = cities
      .filter((city) => found.some((row) => row.cityRef === city.ref))
      .map((city) => city.name);
    const rest = names.length - CITIES_NAMED;
    return {
      ...nothing,
      note: `Відділення № ${number} є в кількох населених пунктах «${cityText}»: ${names.slice(0, CITIES_NAMED).join("; ")}${rest > 0 ? ` та ще ${rest}` : ""}.`,
    };
  }

  const same = saved.filter((row) => row.warehouseRef === pick.warehouseRef);
  const byPhone = same.filter((row) => recipientPhone && row.phone === recipientPhone);
  const address = byPhone[0] ?? (same.length === 1 ? same[0] : undefined);
  if (!address && same.length > 1) {
    return {
      ...nothing,
      note: `У картці клієнта кілька адрес на відділення № ${number}: оберіть отримувача.`,
    };
  }
  return { pick, addressId: address?.id ?? null, note: null };
}

/** Зауваження моделі про відділення, зайве, коли його знайдено. Згадка іншого числа лишається. */
export function saysWarehouseUnclear(note: string, number: string | null): boolean {
  if (!/відділен/iu.test(note)) return false;
  return (note.match(/\d+/g) ?? []).every((value) => String(Number(value)) === number);
}

// ---------------------------------------------------------------------------------------------
// Підтвердження: відділення в картку клієнта
// ---------------------------------------------------------------------------------------------

type Order = typeof orders.$inferSelect;

/**
 * Адреса клієнта на вибране відділення: наявна або нова. Викликається під час підтвердження, у тій
 * самій транзакції: помилка підтвердження не лишає в картці зайвої адреси.
 */
export async function saveWarehouseAddress(
  tx: AnyPgDatabase,
  actor: AppUser,
  order: Order,
  pick: WarehousePick,
): Promise<string> {
  const same = (await savedWarehouses(tx, order.clientId)).filter(
    (row) => row.warehouseRef === pick.warehouseRef,
  );
  const known = same.find((row) => row.phone === order.recipientPhone) ?? same[0];
  if (known) return known.id;
  const contact = await loadClientContact(tx, order.clientId);
  const { id } = await addAddress(tx, actor, order.clientId, {
    kind: "np_warehouse",
    label: "Нова Пошта",
    npCityRef: pick.cityRef,
    npWarehouseRef: pick.warehouseRef,
    recipientName: order.recipientName ?? contact?.name.slice(0, 100),
    recipientPhone: order.recipientPhone,
  });
  return id;
}
