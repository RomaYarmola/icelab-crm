import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notInArray, sql } from "drizzle-orm";
import { withActor } from "@/db/actor";
import { canChargeDelivery, paymentKindForClient } from "@/constants/orders";
import { clients, orders, orderSources, products } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { normalizeClientCode } from "@/utils/clientCode";
import { formatIsoDate, isIsoDate } from "@/utils/isoDate";
import { normalizePhone } from "@/utils/phone";
import { loadClientContact } from "../client-phones";
import { MAX_ICE_LINES } from "../order-ice";
import type { CreateOrderInput } from "../orders";
import { pickSavedAddress, placeIsOnlyLabel } from "./saved-address";
import type { WarehousePick } from "./draft-warehouse";
import { chooseWarehouse, saysWarehouseUnclear } from "./np-warehouse";
import type { ParseResult } from "./schema";

/**
 * З результату розбору в чернетку замовлення (B11, ТЗ 8.3, D141). Клієнта беремо лише зі списку й
 * лише якщо модель певна (впевненість від 0,7): інакше чернетка отримує службового клієнта «Новий
 * клієнт», і підтвердити її можна лише після вибору справжнього. Ціну тут не ставимо: вона
 * з'являється за звичайними правилами при підтвердженні (D52).
 */

export const MIN_CONFIDENCE = 0.7;
export const PLACEHOLDER_CODE = "НОВИЙ";
export const PLACEHOLDER_NAME = "Новий клієнт";

/** Службовий клієнт «Новий клієнт»: створюється при першій потребі, лише один на всю систему. */
export async function ensurePlaceholderClient(db: AnyPgDatabase): Promise<string> {
  const [existing] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.isPlaceholder, true))
    .limit(1);
  if (existing) return existing.id;
  const created = await withActor(db, null, (tx) =>
    tx
      .insert(clients)
      .values({ code: PLACEHOLDER_CODE, name: PLACEHOLDER_NAME, isPlaceholder: true })
      .onConflictDoNothing()
      .returning({ id: clients.id }),
  );
  if (created[0]) return created[0].id;
  const [again] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.isPlaceholder, true))
    .limit(1);
  return again!.id;
}

/** Нормалізована назва для порівняння: без регістру, лапок і зайвих пробілів. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[«»"'’`ʼ„“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type DraftDictionaries = {
  boxTypes: { id: string; code: string }[];
  /** Товари без типів (рідкий азот); їх може не бути в старих викликах. */
  products?: { code: string; name: string; unit: string }[];
  iceTypes: { id: string; code: string; name?: string }[];
};

export type DraftBuild = {
  input: CreateOrderInput;
  clientId: string;
  /** Клієнта не визначено: у чернетці «Новий клієнт». */
  isPlaceholder: boolean;
  /** Клієнт, якого впізнано в самому повідомленні; `null`, якщо не впізнано. */
  recognizedClientId: string | null;
  unclear: string[];
  /** Відділення з довідника Нової Пошти; у картку клієнта воно йде після «Підтвердити» (D403). */
  npWarehouse: WarehousePick | null;
  /** Отримувача в тексті не названо: у чернетці контакт клієнта. */
  recipientIsContact: boolean;
};

/** Клієнт чернетки, яку оновлює змінене повідомлення. */
export type PreviousClient = {
  /** Справжній клієнт, що зараз у чернетці (його міг вибрати менеджер); `null`: «Новий клієнт». */
  draftClientId: string | null;
  /** Клієнт, якого востаннє впізнано в самому повідомленні. */
  namedClientId: string | null;
};

const PAYMENT_KINDS = { cash: "cash", fop: "fop", company: "company" } as const;

const clip = (value: string | null | undefined, max: number) =>
  value ? value.trim().slice(0, max) || null : null;

/** Знаходить клієнта: за кодом зі списку, інакше за точною назвою (лише коли він один). */
async function resolveClient(
  db: AnyPgDatabase,
  client: ParseResult["client"],
): Promise<string | null> {
  if (client.confidence < MIN_CONFIDENCE) return null;
  const base = and(isNull(clients.deletedAt), eq(clients.isPlaceholder, false));
  if (client.code) {
    const [byCode] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(and(base, eq(clients.code, normalizeClientCode(client.code))));
    if (byCode) return byCode.id;
  }
  if (client.name_guess) {
    const wanted = normalizeName(client.name_guess);
    if (wanted) {
      // Вибираємо за першим словом, а точний збіг перевіряємо вже тут, без регістру й лапок.
      const first = wanted.split(" ")[0]!;
      const candidates = await db
        .select({ id: clients.id, name: clients.name })
        .from(clients)
        .where(and(base, sql`lower(${clients.name}) like ${`%${first.replace(/[\\%_]/g, "")}%`}`))
        .limit(100);
      const matches = candidates.filter((row) => normalizeName(row.name) === wanted);
      if (matches.length === 1) return matches[0]!.id;
    }
  }
  return null;
}

/** Що з клієнтом чернетки перед її оновленням за зміненим повідомленням. */
export async function loadPreviousClient(
  db: AnyPgDatabase,
  orderId: string,
): Promise<PreviousClient | undefined> {
  const [row] = await db
    .select({
      clientId: orders.clientId,
      isPlaceholder: clients.isPlaceholder,
      payload: orders.draftPayload,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .where(eq(orders.id, orderId));
  if (!row) return undefined;
  const payload = row.payload as {
    namedClientId?: string | null;
    parsed?: ParseResult;
  } | null;
  // Чернетки, створені раніше, запису про названого клієнта не мають: впізнаємо з їхнього розбору.
  let namedClientId = payload?.namedClientId;
  if (namedClientId === undefined) {
    namedClientId = payload?.parsed?.client ? await resolveClient(db, payload.parsed.client) : null;
  }
  return { draftClientId: row.isPlaceholder ? null : row.clientId, namedClientId };
}

/** Скільки видів льоду понад перший вміщає замовлення. */
const MAX_EXTRA_ICE = MAX_ICE_LINES - 1;

type SeveralIce = {
  code: string;
  kg: number;
  /** Решта видів для замовлення. */
  extra: { iceTypeId: string; kgSold: number }[];
};

/**
 * Кілька видів льоду в одній заявці (D269). Замовлення приймає лише рядки з видом і кілограмами,
 * тому першим стає перший такий рядок, однакові види складаються, а про решту пишемо в «Неясно».
 * `null`, коли видів не кілька чи жоден не годиться: тоді діє звичайний розбір.
 */
function collectIce(
  parsed: ParseResult,
  types: DraftDictionaries["iceTypes"],
  whole: (value: number | null | undefined, what: string) => number | null,
  unclear: string[],
): SeveralIce | null {
  if (!parsed.extra_ice?.length) return null;
  const merged = new Map<string, { id: string; code: string; kg: number }>();
  const skipped: string[] = [];
  const lines = [
    { code: parsed.ice_type, kg: parsed.kg_sold },
    ...parsed.extra_ice.map((line) => ({
      code: line.ice_type,
      kg: whole(line.kg_sold, "Продано"),
    })),
  ];
  for (const line of lines) {
    const type = types.find((candidate) => candidate.code === line.code);
    if (!type || !line.kg) {
      skipped.push(`${type?.name ?? line.code ?? "вид не названо"} (${line.kg ?? 0} кг)`);
      continue;
    }
    const known = merged.get(type.id);
    if (known) known.kg += line.kg;
    else merged.set(type.id, { id: type.id, code: type.code, kg: line.kg });
  }
  const [first, ...others] = [...merged.values()];
  if (!first) return null;
  skipped.push(...others.slice(MAX_EXTRA_ICE).map((line) => `${line.code} (${line.kg} кг)`));
  if (skipped.length > 0) {
    unclear.push(`Лід не додано: ${skipped.join(", ")}. Перевірте повідомлення.`);
  }
  return {
    code: first.code,
    kg: first.kg,
    extra: others.slice(0, MAX_EXTRA_ICE).map((line) => ({ iceTypeId: line.id, kgSold: line.kg })),
  };
}

/** Вид льоду, коли його не названо ні в повідомленні, ні в картці клієнта (D359). */
const DEFAULT_ICE_CODE = "16mm";

/** Код виду льоду з картки клієнта; `null`, якщо в картці його немає чи вид прихований. */
async function cardIceCode(
  db: AnyPgDatabase,
  clientId: string,
  types: DraftDictionaries["iceTypes"],
): Promise<string | null> {
  const [row] = await db
    .select({ iceTypeId: clients.iceTypeId })
    .from(clients)
    .where(eq(clients.id, clientId));
  return types.find((type) => type.id === row?.iceTypeId)?.code ?? null;
}

/** Скільки замовлень за графіком називати в попередженні поіменно. */
const SCHEDULED_NAMED = 5;

/**
 * Заявка на день, де вже є замовлення за графіком, зазвичай коригування: без попередження менеджер
 * підтвердив би друге замовлення (D292). Лише в локації заявки: замовлення клієнта в іншому місті
 * з нею не пов'язане (D371). `null`, коли таких замовлень немає.
 */
async function scheduledNote(
  db: AnyPgDatabase,
  clientId: string,
  locationId: string,
  date: string,
) {
  const rows = await db
    .select({ number: orders.number, kgSold: orders.kgSold })
    .from(orders)
    .where(
      and(
        eq(orders.clientId, clientId),
        eq(orders.locationId, locationId),
        eq(orders.orderDate, date),
        isNotNull(orders.scheduleId),
        isNull(orders.deletedAt),
        notInArray(orders.status, ["draft", "cancelled"]),
      ),
    )
    .orderBy(asc(orders.number));
  if (rows.length === 0) return null;
  const named = rows.slice(0, SCHEDULED_NAMED).map((row) => {
    const kg = Number(row.kgSold);
    return `№ ${row.number ?? "—"}${kg > 0 ? ` (${kg.toLocaleString("uk-UA")} кг)` : ""}`;
  });
  const rest = rows.length - named.length;
  const list = `${named.join(", ")}${rest > 0 ? ` та ще ${rest}` : ""}`;
  return `За графіком на ${formatIsoDate(date)} вже є замовлення ${list}: якщо це коригування, змініть його, а цю чернетку відхиліть.`;
}

/** Скільки останніх замовлень мають збігатися способом оплати, щоб узяти його в чернетку. */
const PAYMENT_HISTORY = 3;

/**
 * Спосіб оплати постійного клієнта, коли в повідомленні його не назвали (D293, D302): спершу
 * «Звичайний спосіб оплати» з картки, потім тип картки (ФОП, ТОВ, як у формі, D258), далі останні
 * замовлення, якщо всі вони з одним способом. `null`, якщо певності немає: тоді спосіб вибирає
 * менеджер.
 */
async function usualPaymentKind(db: AnyPgDatabase, clientId: string) {
  const [card] = await db
    .select({ legalType: clients.legalType, usualPaymentKind: clients.usualPaymentKind })
    .from(clients)
    .where(eq(clients.id, clientId));
  const fromCard = card ? paymentKindForClient(card) : "";
  if (fromCard) return fromCard;
  const last = await db
    .select({ paymentKind: orders.paymentKind })
    .from(orders)
    .where(
      and(
        eq(orders.clientId, clientId),
        isNull(orders.deletedAt),
        notInArray(orders.status, ["draft", "cancelled"]),
        ne(orders.paymentKind, "unknown"),
      ),
    )
    .orderBy(desc(orders.orderDate), desc(orders.number))
    .limit(PAYMENT_HISTORY);
  const kinds = new Set(last.map((order) => order.paymentKind));
  return kinds.size === 1 ? last[0]!.paymentKind : null;
}

/**
 * Пункт, який лише каже, що чогось не названо («Тип льоду не вказано»). Інструкція забороняє моделі
 * таке писати, але інколи вона пише, і поруч із нашим пунктом про те саме виходить дубль (D290).
 * Пункти з подробицями сюди не підпадають.
 */
function saysOnlyMissing(note: string, subject: string): boolean {
  const where = "(?:\\s+[ву]\\s+(?:тексті|повідомленні))?";
  const verb = "не\\s+(?:вказан|назван|зазначен)\\p{L}*";
  return new RegExp(
    `^\\s*(?:${subject}${where}\\s+${verb}|${verb}\\s+${subject})${where}[\\s.;!]*$`,
    "iu",
  ).test(note);
}

const MISSING_SUBJECTS = {
  kg: "(?:кілограми|кілограмів|вага|вагу|кількість\\s+(?:льоду|кілограмів|кг))(?:\\s+льоду)?",
  ice: "(?:тип|вид)\\s+льоду",
  date: "дат[ауи](?:\\s+(?:замовлення|доставки))?",
  delivery: "спос[іо]бу?\\s+доставки",
  warehouse:
    "(?:(?:міст[оа]|номера?)(?:\\s+(?:та|і|й)\\s+номера?)?\\s+)?(?:відділення|міст[оа])(?:\\s+нової\\s+пошти)?",
  payment: "(?:(?:спос[іо]бу?|тип|вид)\\s+(?:оплати|розрахунку)|оплат[ауи])",
};

/** Текст доставки в чернетці: місто, відділення, адреса. */
export function composeDeliveryText(delivery: ParseResult["delivery"]): string | null {
  return (
    [
      delivery.city,
      delivery.np_warehouse_number ? `відділення № ${delivery.np_warehouse_number}` : null,
      delivery.address,
    ]
      .filter(Boolean)
      .join(", ") || null
  );
}

/** Чи можна клієнту дробові кілограми (D354). */
async function clientAllowsFractionalKg(db: AnyPgDatabase, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ fractionalKg: clients.fractionalKg })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  return row?.fractionalKg ?? false;
}

/** Будує вхід для `createOrder` з результату розбору. Нічого не записує. */
export async function buildDraft(
  db: AnyPgDatabase,
  parsed: ParseResult,
  context: {
    locationId: string;
    /** Дата повідомлення за Києвом: типова дата замовлення, коли дату не названо. */
    messageDay: string;
    dictionaries: DraftDictionaries;
    sourceCode?: "telegram" | "site";
    /** Текст повідомлення: за ним шукаємо адресу клієнта за назвою («доставка на виробництво», D305). */
    text?: string;
    /**
     * Лише для зміненого повідомлення: клієнт чернетки (його міг вибрати менеджер) лишається, доки
     * в повідомленні не з'явиться інший упізнаний клієнт, ніж був названий раніше.
     */
    previous?: PreviousClient;
  },
): Promise<DraftBuild> {
  const unclear = [...parsed.unclear];
  /** Прибирає пункт моделі, який лише каже, що чогось не названо. */
  const drop = (subject: keyof typeof MISSING_SUBJECTS) => {
    const others = unclear.filter((line) => !saysOnlyMissing(line, MISSING_SUBJECTS[subject]));
    unclear.splice(0, unclear.length, ...others);
  };
  /** Наш пункт «чогось не вказано» замість такого самого пункту моделі. */
  const missing = (subject: keyof typeof MISSING_SUBJECTS, note: string) => {
    drop(subject);
    unclear.push(note);
  };
  const recognized = await resolveClient(db, parsed.client);
  const namedAnew = recognized !== null && recognized !== context.previous?.namedClientId;
  const kept = namedAnew ? null : (context.previous?.draftClientId ?? null);
  const resolved = kept ?? recognized;

  // Лід продаємо лише цілими кілограмами (Роман, 20.11.2026): дробове число округлюємо вниз. Клієнту
  // з позначкою «Дробові кілограми» (D354) лишаємо дробове з точністю до 0,1 кг.
  const fractionalKg = resolved ? await clientAllowsFractionalKg(db, resolved) : false;
  const whole = (value: number | null | undefined, what: string): number | null => {
    if (value == null || Number.isInteger(value)) return value ?? null;
    if (fractionalKg) {
      const tenths = Math.round(value * 10) / 10;
      if (tenths !== value) {
        unclear.push(`${what}: ${value} кг, поставлено ${tenths} кг (з точністю до 0,1 кг).`);
      }
      return tenths;
    }
    const floored = Math.floor(value);
    unclear.push(
      `${what}: ${value} кг не ціле, поставлено ${floored} кг (лід продаємо цілими кг).`,
    );
    return floored;
  };
  parsed = {
    ...parsed,
    kg_sold: whole(parsed.kg_sold, "Продано"),
    kg_to_produce: whole(parsed.kg_to_produce, "Виготовити"),
  };

  // Клієнти рідко міняють вид льоду: коли його не названо, беремо з картки (D291).
  const hasExtras = Boolean(parsed.box_sales?.length || parsed.extra_products?.length);
  const onlyExtras =
    hasExtras && parsed.kg_sold === null && !parsed.ice_type && !parsed.extra_ice?.length;
  const unnamedIce = !parsed.ice_type || parsed.extra_ice?.some((line) => !line.ice_type);
  if (resolved && unnamedIce && !onlyExtras) {
    const cardIce = await cardIceCode(db, resolved, context.dictionaries.iceTypes);
    if (cardIce) {
      parsed = {
        ...parsed,
        ice_type: parsed.ice_type ?? cardIce,
        extra_ice: parsed.extra_ice?.map((line) => ({
          ...line,
          ice_type: line.ice_type ?? cardIce,
        })),
      };
      drop("ice");
    }
  }
  // Ні в повідомленні, ні в картці виду немає: ставимо 16 мм (D359, Роман 17.12.2026), тоді й ціна
  // з прайсу є одразу. Менеджер бачить це в «Неясно» й за потреби змінює.
  const stillUnnamed = !parsed.ice_type || parsed.extra_ice?.some((line) => !line.ice_type);
  const fallbackIce = context.dictionaries.iceTypes.find((type) => type.code === DEFAULT_ICE_CODE);
  if (stillUnnamed && !onlyExtras && fallbackIce) {
    parsed = {
      ...parsed,
      ice_type: parsed.ice_type ?? fallbackIce.code,
      extra_ice: parsed.extra_ice?.map((line) => ({
        ...line,
        ice_type: line.ice_type ?? fallbackIce.code,
      })),
    };
    drop("ice");
    unclear.push(`Тип льоду не вказано: поставлено ${fallbackIce.name ?? fallbackIce.code}.`);
  }

  const several = collectIce(parsed, context.dictionaries.iceTypes, whole, unclear);
  if (several) {
    // «Виготовити» з повідомлення стосується першого названого виду.
    const keepProduce = several.code === parsed.ice_type;
    parsed = {
      ...parsed,
      ice_type: several.code,
      kg_sold: several.kg,
      kg_to_produce: keepProduce ? parsed.kg_to_produce : null,
    };
  }
  const isPlaceholder = resolved === null;
  const clientId = resolved ?? (await ensurePlaceholderClient(db));
  const guess = parsed.client.name_guess ? `: «${parsed.client.name_guess}»` : "";
  if (isPlaceholder) {
    unclear.push(`Клієнта не визначено${guess}. Оберіть клієнта перед підтвердженням.`);
  } else if (!recognized) {
    unclear.push(
      `Клієнта в повідомленні не визначено${guess}. Лишили клієнта з чернетки, перевірте.`,
    );
  } else if (recognized !== resolved) {
    unclear.push(
      "У повідомленні інший клієнт, ніж у чернетці. Лишили клієнта з чернетки, перевірте.",
    );
  }

  let orderDate = parsed.order_date;
  if (!orderDate || !isIsoDate(orderDate)) {
    orderDate = context.messageDay;
    missing("date", "Дату не вказано: поставлено дату повідомлення.");
  } else if (orderDate < context.messageDay) {
    // На межі року модель може взяти рік, що минає («на 2 січня» 30 грудня, D434).
    unclear.push(`Дата ${formatIsoDate(orderDate)} вже минула: перевірте день і рік.`);
  }
  // Лише бокси на продаж чи інший товар (азот) без льоду: кілограмів і типу льоду не вимагаємо.
  const iceExpected = !(hasExtras && parsed.kg_sold === null && !parsed.ice_type);
  if (parsed.kg_sold === null && iceExpected) missing("kg", "Не вказано кілограмів.");

  const ice = parsed.ice_type
    ? context.dictionaries.iceTypes.find((type) => type.code === parsed.ice_type)
    : undefined;
  if (parsed.ice_type && !ice) unclear.push(`Невідомий тип льоду: «${parsed.ice_type}».`);
  else if (!ice && iceExpected) missing("ice", "Не вказано тип льоду.");

  let boxTypeId: string | null = null;
  if (parsed.box.type_code) {
    boxTypeId =
      context.dictionaries.boxTypes.find((type) => type.code === parsed.box.type_code)?.id ?? null;
    if (!boxTypeId) unclear.push(`Невідомий тип тари: «${parsed.box.type_code}».`);
  }

  let recipientPhone: string | null = null;
  if (parsed.delivery.recipient_phone) {
    recipientPhone = normalizePhone(parsed.delivery.recipient_phone);
    if (!recipientPhone) unclear.push("Телефон отримувача не розпізнано.");
  }
  if (!parsed.delivery.method) missing("delivery", "Спосіб доставки не вказано.");

  let deliveryText = composeDeliveryText(parsed.delivery);

  const [source] = await db
    .select({ id: orderSources.id })
    .from(orderSources)
    .where(eq(orderSources.code, context.sourceCode ?? "telegram"));

  // Бокси на продаж і інші товари (азот) окремими позиціями (D174, D176).
  const boxSales: NonNullable<CreateOrderInput["boxSales"]> = [];
  for (const sale of parsed.box_sales ?? []) {
    const type = context.dictionaries.boxTypes.find(
      (candidate) => candidate.code === sale.type_code,
    );
    if (type) boxSales.push({ boxTypeId: type.id, qty: sale.count });
    else unclear.push(`Бокс на продаж «${sale.type_code}»: такого типу немає.`);
  }
  const productLines: NonNullable<CreateOrderInput["products"]> = [];
  for (const line of parsed.extra_products ?? []) {
    const product = context.dictionaries.products?.find((item) => item.code === line.product_code);
    if (product) productLines.push({ code: product.code, qty: line.qty });
    else unclear.push(`Товар «${line.product_code}»: такого немає в списку товарів.`);
  }
  // Деякі товари (рідкий азот) поштою не відправляємо: Нову Пошту не ставимо, менеджер вибере сам.
  let deliveryMethod: NonNullable<CreateOrderInput["deliveryMethod"]> =
    parsed.delivery.method ?? "other";
  if (deliveryMethod === "np" && productLines.length > 0) {
    const restricted = await db
      .select({ name: products.name })
      .from(products)
      .where(
        and(
          inArray(
            products.code,
            productLines.map((line) => line.code),
          ),
          isNotNull(products.allowedDeliveryMethods),
        ),
      );
    if (restricted.length > 0) {
      deliveryMethod = "other";
      unclear.push(
        `${restricted[0]!.name} поштою не відправляємо: оберіть самовивіз або власну доставку.`,
      );
    }
  }

  // «Доставка на виробництво»: адреса з такою назвою в картці клієнта, а не вільний текст (D305).
  let addressId: string | undefined;
  if (deliveryMethod === "our_delivery" && resolved && context.text) {
    const saved = await pickSavedAddress(db, resolved, context.text);
    if (saved) {
      addressId = saved.id;
      if (parsed.delivery.address && placeIsOnlyLabel(parsed.delivery.address, saved.label)) {
        deliveryText = composeDeliveryText({ ...parsed.delivery, address: null });
      }
    }
  }

  // Відділення Нової Пошти за містом і номером: з довідника, а не текстом (D403).
  const warehouse =
    deliveryMethod === "np"
      ? await chooseWarehouse(db, parsed.delivery, resolved, recipientPhone)
      : null;
  let recipientName = clip(parsed.delivery.recipient_name, 100);
  let recipientIsContact = false;
  if (warehouse?.note) {
    drop("warehouse");
    unclear.push(warehouse.note);
  }
  if (warehouse?.pick) {
    const { number, text } = warehouse.pick;
    const others = unclear.filter((line) => !saysWarehouseUnclear(line, number));
    unclear.splice(0, unclear.length, ...others);
    drop("warehouse");
    deliveryText = text;
    if (warehouse.addressId) addressId = warehouse.addressId;
    else if (resolved && !recipientPhone) {
      // Нове відділення без отримувача в тексті: найчастіше це сам клієнт, як і для разової адреси.
      const contact = recipientName ? null : await loadClientContact(db, resolved);
      if (contact?.phone) {
        recipientName = clip(contact.name, 100);
        recipientPhone = contact.phone;
        recipientIsContact = true;
        unclear.push(`Отримувача не названо: підставлено контакт клієнта (${contact.name}).`);
      } else unclear.push("Не вказано телефон отримувача для Нової Пошти.");
    }
  }

  // Постійний клієнт платить однаково: коли оплату не названо, беремо звичну (D293).
  let paymentKind: NonNullable<CreateOrderInput["paymentKind"]> = "unknown";
  if (parsed.payment_hint) paymentKind = PAYMENT_KINDS[parsed.payment_hint];
  else if (resolved) {
    const usual = await usualPaymentKind(db, resolved);
    if (usual) {
      paymentKind = usual;
      drop("payment");
    }
  }

  const input: CreateOrderInput = {
    clientId,
    locationId: context.locationId,
    orderDate,
    iceTypeId: ice?.id ?? null,
    kgSold: parsed.kg_sold ?? 0,
    ...(several?.extra.length ? { extraIce: several.extra } : {}),
    // «Фактично N кг» з повідомлення: це кг на виготовлення, а продане лишається як є (D162).
    ...(parsed.kg_to_produce != null && parsed.kg_to_produce > 0
      ? { kgToProduce: parsed.kg_to_produce.toFixed(3) }
      : {}),
    sourceId: source?.id ?? null,
    deliveryMethod,
    ...(boxSales.length > 0 ? { boxSales } : {}),
    ...(productLines.length > 0 ? { products: productLines } : {}),
    ...(deliveryMethod === "np" ? { npDeliveryKind: parsed.delivery.np_kind ?? "warehouse" } : {}),
    ...(addressId ? { addressId } : {}),
    deliveryText: clip(deliveryText, 500),
    timeWindow: clip(parsed.delivery.time_window, 50),
    recipientName,
    recipientPhone,
    boxTypeId,
    boxCount: parsed.box.count ?? 0,
    boxOwnership: parsed.box.ownership ?? "ours",
    paymentKind,
    comment: clip(parsed.comment, 2000),
  };
  // Ціна доставки з повідомлення стає платною доставкою (D161, D235); ціну боксів беремо з довідника.
  // Для Нової Пошти й самовивозу її не буває: лишаємо менеджеру підказку.
  if (parsed.delivery_price != null && parsed.delivery_price > 0) {
    if (canChargeDelivery(deliveryMethod)) input.deliveryPrice = parsed.delivery_price;
    else {
      unclear.push(
        `У повідомленні доставка ${parsed.delivery_price} грн, але для Нової Пошти й самовивозу її не додаємо. Перевірте спосіб доставки.`,
      );
    }
  }
  // Ціна за кг з повідомлення діє лише для нового клієнта (D161, Роман 20.11.2026: бот ставить її
  // сам): вона стає ціною чернетки з позначкою «вказано вручну». Коли клієнт відомий, його прайс
  // сильніший, а ціна з повідомлення лишається підказкою.
  if (parsed.price_per_kg != null && parsed.price_per_kg > 0) {
    if (isPlaceholder) {
      input.price = parsed.price_per_kg;
      unclear.push(
        `Ціну ${parsed.price_per_kg} грн/кг взято з повідомлення (новий клієнт). Перевірте її.`,
      );
    } else {
      unclear.push(
        `У повідомленні ціна ${parsed.price_per_kg} грн/кг; діє прайс клієнта, перевірте, чи збігається.`,
      );
    }
  }
  const scheduled = resolved
    ? await scheduledNote(db, resolved, context.locationId, orderDate)
    : null;
  // Першим пунктом: це важливіше за решту неясного.
  if (scheduled) unclear.unshift(scheduled);
  return {
    input,
    clientId,
    isPlaceholder,
    recognizedClientId: recognized,
    unclear,
    npWarehouse: warehouse?.pick ?? null,
    recipientIsContact,
  };
}
