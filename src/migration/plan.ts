import { cellDate, cellNumber, cellText } from "./cells";
import { parseLegacyClientCode } from "./client-code";
import {
  classifyAddress,
  extractPhones,
  parseApplication,
  parseClientPrice,
  parseClientStatus,
  parseManagerName,
  parseSourceChannel,
  type AddressKind,
  type ApplicationCode,
  type ClientStatusCode,
  type KnownManager,
  type SourceCode,
} from "./client-fields";
import {
  codeKey,
  planClients,
  resolveOrderClient,
  type ClientPlan,
  type ClientReview,
  type LegacyClientRow,
  type PlannedClient,
  type SourceLocation,
} from "./client-merge";
import {
  parseBoxStatus,
  parseBoxType,
  parseDeliveryMethod,
  parseIceType,
  parseKg,
  parseLegacyPayment,
  parseOrderStatus,
  planPayment,
  type DeliveryMethod,
  type IceTypeCode,
} from "./order-fields";
import type { ClientListRow, OrderRow, SourceData } from "./sources";

/**
 * План переносу (B7, D78): що саме з'явиться в CRM. Чиста функція без бази, тож `--check` показує
 * все, що запише прогін. Правила: ТЗ §10 і рішення D23–D27, D80–D84, D281.
 */

/** Тип тари для написань, яких Роман ще не зіставив із довідником (B7, питання 8). */
export const LEGACY_BOX_TYPE = "legacy_other";

/** Прайс на дату (D80, D281): 75 до 6 грудня, 80 далі. «2 мм» і «Блок» прайсу не мають (D242). */
export const LIST_PRICES = {
  changedOn: "2026-12-07",
  before: 75,
  after: 80,
  iceTypes: ["3mm", "16mm", "19mm"] as readonly IceTypeCode[],
};

export function listPrice(iceType: IceTypeCode | null, date: string): number | null {
  if (!iceType || !LIST_PRICES.iceTypes.includes(iceType)) return null;
  return date < LIST_PRICES.changedOn ? LIST_PRICES.before : LIST_PRICES.after;
}

export type ProblemKind =
  | "no_date"
  | "order_status_unknown"
  | "order_status_empty"
  | "order_without_kg"
  | "order_without_registry_number"
  | "registry_number_kg_differs"
  | "registry_duplicate_number"
  | "registry_without_details"
  | "ice_type_default"
  | "ice_type_unknown"
  | "price_from_client"
  | "price_from_list"
  | "price_missing"
  | "planned_without_price"
  | "cash_over_total"
  | "box_count_assumed"
  | "box_type_unknown"
  | "debt_without_client"
  | "client_without_code"
  | "client_bad_code"
  | "client_without_name"
  | "client_renumbered"
  | "client_merged"
  | "client_possible_duplicate"
  | "client_status_unknown"
  | "client_from_other_city"
  | "client_unknown"
  | "client_to_clarify"
  | "price_check"
  | "price_differs";

export type Problem = {
  /** `error`: рядок не перенесено; `warning`: перенесено з припущенням, варто перевірити. */
  level: "error" | "warning";
  kind: ProblemKind;
  sheet: string;
  rowNumber: number;
  /** Без імен і телефонів: коди, значення тари, статусу тощо. */
  detail?: string;
};

export type PlannedCard = {
  code: string;
  name: string;
  statusCode: ClientStatusCode;
  applicationCode: ApplicationCode | null;
  iceTypeCode: IceTypeCode | null;
  sourceCode: SourceCode | null;
  manager: KnownManager | null;
  notes: string[];
  phones: string[];
  address: { kind: AddressKind; text: string } | null;
  price: number | null;
  rows: { sheet: string; rowNumber: number }[];
};

export type PlannedOrder = {
  number: number;
  location: SourceLocation;
  date: string;
  /** `null`: клієнт-заглушка «Новий клієнт». */
  clientCode: string | null;
  status: "closed" | "confirmed" | "draft";
  kg: number;
  kgToProduce: number;
  iceTypeCode: IceTypeCode | null;
  price: number | null;
  priceSource: "sheet" | "client" | "list" | "none";
  deliveryMethod: DeliveryMethod;
  npKind: "warehouse" | "courier" | null;
  deliveryText: string | null;
  recipientPhone: string | null;
  boxTypeCode: string | null;
  boxCount: number;
  boxOwnership: "ours" | "client" | "sold";
  comment: string | null;
  internalComment: string;
  paymentKind: "cash" | "fop" | "unknown";
  cash: number | null;
  /** Дата оплати: позначка «оплачено» чи архівне замовлення, яке готівка покрила повністю. */
  paid: boolean;
  sheet: string;
  rowNumber: number;
};

export type PlannedDebt = {
  clientCode: string;
  boxTypeCode: string;
  count: number;
  sinceDate: string | null;
  sourceRow: string;
};

export type MigrationPlan = {
  cards: PlannedCard[];
  orders: PlannedOrder[];
  debts: PlannedDebt[];
  stock: string[][];
  problems: Problem[];
  /** Зведення клієнтів: що злито, перенумеровано чи схоже на дубль (для списків на звірку). */
  reviews: ClientReview[];
  /** Скільки замовлень не взято, бо вони раніші за `since`. */
  beforeSince: number;
};

export type PlanOptions = {
  /** Замовлення з цієї дати (`YYYY-MM-DD`); без неї всі. Борги боксів і клієнти беруться всі. */
  since?: string;
};

const SOURCE_NOTE_LIMIT = 500;

export function buildPlan(data: SourceData, options: PlanOptions = {}): MigrationPlan {
  const problems: Problem[] = [];
  const { cards, clientPlan } = buildCards(data, problems);
  const cardByCode = new Map(cards.map((card) => [card.code, card]));

  /**
   * Клієнт за кодом з аркуша замовлень чи «Box log». Код, якого немає в списках, стає карткою
   * «уточнити» (B7 2.1), а порожній чи незрозумілий заглушкою (ТЗ §10.2).
   */
  const resolveClient = (
    location: SourceLocation,
    rawCode: unknown,
    nameHint: string,
    ref: { sheet: string; rowNumber: number },
  ): string | null => {
    const found = resolveOrderClient(location, rawCode, clientPlan);
    if (found.kind === "placeholder") return null;
    if (found.kind === "client") {
      if (found.crossLocation) {
        problems.push({
          level: "warning",
          kind: "client_from_other_city",
          ...ref,
          detail: found.code,
        });
      }
      return found.code;
    }
    if (found.reason !== "not_in_lists" || cardByCode.has(found.text)) {
      problems.push({ level: "warning", kind: "client_unknown", ...ref, detail: found.text });
      return null;
    }
    const card: PlannedCard = {
      code: found.text,
      name: nameHint || `Уточнити ${found.text}`,
      statusCode: "active",
      applicationCode: null,
      iceTypeCode: null,
      sourceCode: null,
      manager: null,
      notes: ["Уточнити: коду немає в списку клієнтів таблиці."],
      phones: [],
      address: null,
      price: null,
      rows: [ref],
    };
    cards.push(card);
    cardByCode.set(card.code, card);
    clientPlan.codeMap.set(codeKey(location, found.text), found.text);
    problems.push({ level: "warning", kind: "client_to_clarify", ...ref, detail: found.text });
    return card.code;
  };

  const numbers = matchKyivNumbers(data, problems, options.since);
  const orders: PlannedOrder[] = [];
  let beforeSince = 0;

  for (const row of data.orders) {
    const ref = { sheet: row.sheet, rowNumber: row.rowNumber };
    if (!row.date) {
      problems.push({ level: "error", kind: "no_date", ...ref, detail: cellText(row.rawDate) });
      continue;
    }
    if (options.since && row.date < options.since) {
      beforeSince++;
      continue;
    }
    const order = planOrder(row, row.date, {
      number: numbers.byRow.get(row) ?? 0,
      pricesByNumber: data.pricesByNumber,
      problems,
      clientCode: () => resolveClient(row.location, row.code, row.clientName, ref),
      clientPrice: (code) => (code ? (cardByCode.get(code)?.price ?? null) : null),
    });
    if (!order) continue;
    orders.push(order);
    if (row.location === "kyiv" && order.number === 0) {
      problems.push({ level: "warning", kind: "order_without_registry_number", ...ref });
    }
  }

  assignMissingNumbers(orders, numbers.highest);
  const debts = planDebts(data, numbers.byRow, resolveClient, problems);

  return {
    cards,
    orders,
    debts,
    stock: data.stock,
    problems,
    reviews: clientPlan.reviews,
    beforeSince,
  };
}

// ---------- Клієнти ----------

function buildCards(
  data: SourceData,
  problems: Problem[],
): { cards: PlannedCard[]; clientPlan: ClientPlan } {
  const rowKey = (location: SourceLocation, rowNumber: number) => `${location}:${rowNumber}`;
  const rowsByKey = new Map<string, ClientListRow>();
  const legacy: LegacyClientRow[] = data.clients.map((row) => {
    rowsByKey.set(rowKey(row.location, row.rowNumber), row);
    return {
      location: row.location,
      rowNumber: row.rowNumber,
      code: parseLegacyClientCode(row.code),
      name: row.name,
      phones: [
        ...new Set([...extractPhones(row.phone).phones, ...extractPhones(row.delivery).phones]),
      ],
    };
  });
  const clientPlan = planClients(legacy);

  // Свіжі ціни з «розрахунків» (D281) мають перевагу над колонкою «Ціна» київського списку.
  const freshPrices = new Map<string, unknown>();
  for (const row of data.clientPrices) {
    const code = parseLegacyClientCode(row.code);
    if (code.kind !== "code" || cellText(row.price) === "") continue;
    const final = clientPlan.codeMap.get(codeKey("kyiv", code.code));
    if (final) freshPrices.set(final, row.price);
  }

  const cards = clientPlan.cards.map((planned) => {
    const rows = planned.sources.map((source) =>
      rowsByKey.get(rowKey(source.location, source.rowNumber))!,
    );
    return buildCard(planned, rows, freshPrices.get(planned.code), problems);
  });

  for (const review of clientPlan.reviews) {
    if (review.kind === "renumbered") {
      problems.push({
        level: "warning",
        kind: "client_renumbered",
        sheet: sheetOfClient(data, review.location),
        rowNumber: review.rowNumber,
        detail: `${review.from} → ${review.to}`,
      });
    } else if (review.kind === "merged") {
      const last = review.rows.at(-1)!;
      problems.push({
        level: "warning",
        kind: "client_merged",
        sheet: sheetOfClient(data, last.location),
        rowNumber: last.rowNumber,
        detail: `${review.code} (${review.by})`,
      });
    } else if (review.kind === "possible_duplicate") {
      problems.push({
        level: "warning",
        kind: "client_possible_duplicate",
        sheet: "клієнти",
        rowNumber: 0,
        detail: `${review.codes.join(" і ")} (${review.by})`,
      });
    } else {
      problems.push({
        level: "error",
        kind: review.kind === "missing_code" ? "client_without_code" : "client_bad_code",
        sheet: sheetOfClient(data, review.location),
        rowNumber: review.rowNumber,
        detail: review.kind === "unknown_code" ? review.text : undefined,
      });
    }
  }

  return { cards, clientPlan };
}

function sheetOfClient(data: SourceData, location: SourceLocation): string {
  return data.clients.find((row) => row.location === location)?.sheet ?? "клієнти";
}

/** Поля картки: дані першого рядка, порожні доповнюються з наступних (ТЗ §10.1). */
function buildCard(
  planned: PlannedClient,
  rows: ClientListRow[],
  freshPrice: unknown,
  problems: Problem[],
): PlannedCard {
  const first = (field: keyof ClientListRow): unknown =>
    rows.map((row) => row[field]).find((value) => cellText(value) !== "") ?? null;
  const ref = { sheet: rows[0]!.sheet, rowNumber: rows[0]!.rowNumber };
  const warn = (kind: ProblemKind, detail?: string) =>
    problems.push({ level: "warning", kind, ...ref, detail });
  const notes: string[] = planned.legacyCodes.map((code) => `Старий код у таблиці: ${code}.`);

  const priceCell = freshPrice ?? first("price");
  const price = parseClientPrice(priceCell);
  if (price.kind === "complex" || price.kind === "unparsed") {
    notes.push(`Ціна в таблиці: ${price.note}`);
    warn("price_check", planned.code);
  }
  const listCell = parseClientPrice(first("price"));
  if (
    freshPrice !== undefined &&
    price.kind === "price" &&
    listCell.kind === "price" &&
    listCell.price !== price.price
  ) {
    warn("price_differs", `${planned.code}: ${listCell.price} і ${price.price}`);
  }

  const statusText = cellText(first("status"));
  const status = parseClientStatus(statusText);
  if (!status && statusText) warn("client_status_unknown", statusText);

  const application = parseApplication(first("application"));
  if (application.code === "other") notes.push(`Застосування в таблиці: ${application.text}`);

  const source = parseSourceChannel(first("channel"));
  if (source.code === "other") notes.push(`Канал у таблиці: ${source.text}`);

  const manager = parseManagerName(first("manager"));
  if (manager.kind === "unknown") notes.push(`Менеджер у таблиці: ${manager.text}`);

  const note = cellText(first("note"));
  if (note) notes.push(note);
  const nextAction = cellText(first("nextAction"));
  const nextDateCell = first("nextDate");
  const nextDate = cellDate(nextDateCell) ?? cellText(nextDateCell);
  if (nextAction || nextDate) {
    notes.push(`Наступна дія в таблиці: ${[nextAction, nextDate].filter(Boolean).join(", ")}`);
  }

  // Київський список має колонку «Тип продукції»: порожнє там це 16 мм (ТЗ §10.1).
  const iceType =
    parseIceType(first("iceType")) ?? (rows.some((row) => row.location === "kyiv") ? "16mm" : null);

  const address = extractPhones(first("delivery")).rest;

  let name = planned.name;
  if (!name) {
    name = `Без назви ${planned.code}`;
    warn("client_without_name", planned.code);
  }

  return {
    code: planned.code,
    name,
    statusCode: status ?? "active",
    applicationCode: application.code,
    iceTypeCode: iceType,
    sourceCode: source.code,
    manager: manager.kind === "known" ? manager.name : null,
    notes,
    phones: planned.phones,
    address: address ? { kind: classifyAddress(address), text: address } : null,
    price: price.kind === "price" || price.kind === "complex" ? price.price : null,
    rows: rows.map((row) => ({ sheet: row.sheet, rowNumber: row.rowNumber })),
  };
}

// ---------- Номери замовлень (D25) ----------

function matchKey(date: string | null, code: unknown, kg: number | null): string {
  const parsed = parseLegacyClientCode(code);
  const normalized = parsed.kind === "code" ? parsed.code : cellText(code).toUpperCase();
  return `${date ?? ""}|${normalized}|${kg ?? ""}`;
}

/**
 * Київські номери є лише в реєстрі «Замовлення», а подробиці в місячних аркушах: зіставляємо їх за
 * датою, кодом клієнта й кілограмами, однакові по черзі.
 */
function matchKyivNumbers(data: SourceData, problems: Problem[], since?: string) {
  const queues = new Map<string, number[]>();
  const used = new Set<number>();
  let highest = 0;
  for (const row of data.registry) {
    if (row.number === null) continue;
    highest = Math.max(highest, row.number);
    if (used.has(row.number)) {
      problems.push({
        level: "warning",
        kind: "registry_duplicate_number",
        sheet: row.sheet,
        rowNumber: row.rowNumber,
        detail: String(row.number),
      });
      continue;
    }
    used.add(row.number);
    const key = matchKey(row.date, row.code, row.kg);
    queues.set(key, [...(queues.get(key) ?? []), row.number]);
  }

  const byRow = new Map<OrderRow, number>();
  const kyiv = data.orders.filter((row) => row.location === "kyiv");
  for (const row of kyiv) {
    const number = queues.get(matchKey(row.date, row.code, cellNumber(row.kg)))?.shift();
    if (number !== undefined) byRow.set(row, number);
  }

  // Кілограми в реєстрі й місячному аркуші інколи різні: решту зіставляємо за датою й клієнтом.
  const byDay = new Map<string, number[]>();
  const unmatched = new Set([...queues.values()].flat());
  for (const row of data.registry) {
    if (row.number === null || !unmatched.has(row.number)) continue;
    const key = matchKey(row.date, row.code, null);
    byDay.set(key, [...(byDay.get(key) ?? []), row.number]);
  }
  for (const row of kyiv) {
    if (byRow.has(row) || !row.date) continue;
    const number = byDay.get(matchKey(row.date, row.code, null))?.shift();
    if (number === undefined) continue;
    byRow.set(row, number);
    unmatched.delete(number);
    if (!since || row.date >= since) {
      problems.push({
        level: "warning",
        kind: "registry_number_kg_differs",
        sheet: row.sheet,
        rowNumber: row.rowNumber,
        detail: String(number),
      });
    }
  }

  for (const row of data.registry) {
    if (row.number !== null && unmatched.has(row.number) && (!since || (row.date ?? "") >= since)) {
      problems.push({
        level: "warning",
        kind: "registry_without_details",
        sheet: row.sheet,
        rowNumber: row.rowNumber,
        detail: String(row.number),
      });
    }
  }
  return { byRow, highest };
}

/** Замовлення без номера (Львів і незіставлені київські) йдуть після київських за датою (D25). */
function assignMissingNumbers(orders: PlannedOrder[], highest: number): void {
  let next = highest;
  const numberless = orders
    .filter((order) => order.number === 0)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.location === b.location ? 0 : a.location === "kyiv" ? -1 : 1),
    );
  for (const order of numberless) order.number = ++next;
}

// ---------- Замовлення ----------

type OrderContext = {
  number: number;
  pricesByNumber: Map<number, number>;
  problems: Problem[];
  clientCode: () => string | null;
  clientPrice: (code: string | null) => number | null;
};

function planOrder(row: OrderRow, date: string, context: OrderContext): PlannedOrder | null {
  const ref = { sheet: row.sheet, rowNumber: row.rowNumber };
  const problem = (level: Problem["level"], kind: ProblemKind, detail?: string) =>
    context.problems.push({ level, kind, ...ref, detail });

  const status = parseOrderStatus(row.status);
  if (status.kind === "unknown") {
    problem("error", "order_status_unknown", status.text);
    return null;
  }
  if (status.kind === "closed" && status.assumed) problem("warning", "order_status_empty");

  const kg = parseKg(row.kg);
  if (kg === null) {
    problem("error", "order_without_kg", cellText(row.kg));
    return null;
  }

  const iceText = cellText(row.iceType);
  let iceTypeCode = parseIceType(iceText);
  if (!iceTypeCode) {
    if (iceText === "") {
      iceTypeCode = "16mm";
      problem("warning", "ice_type_default");
    } else problem("warning", "ice_type_unknown", iceText);
  }

  const clientCode = context.clientCode();

  const sheetPrice =
    row.location === "lviv"
      ? cellNumber(row.price)
      : (context.pricesByNumber.get(context.number) ?? cellNumber(row.price));
  let price: number | null = null;
  let priceSource: PlannedOrder["priceSource"] = "none";
  if (sheetPrice !== null && sheetPrice > 0) {
    price = sheetPrice;
    priceSource = "sheet";
  } else if (context.clientPrice(clientCode) !== null) {
    price = context.clientPrice(clientCode);
    priceSource = "client";
    problem("warning", "price_from_client");
  } else {
    price = listPrice(iceTypeCode, date);
    priceSource = price === null ? "none" : "list";
    problem("warning", price === null ? "price_missing" : "price_from_list");
  }

  let orderStatus: PlannedOrder["status"] = "closed";
  if (status.kind === "planned") {
    orderStatus = price === null ? "draft" : "confirmed";
    if (price === null) problem("warning", "planned_without_price");
  }

  const delivery = cellText(row.delivery);
  const deliveryMethod = parseDeliveryMethod(delivery) ?? "other";

  const box = planBox(row, problem);

  const payment = planPayment(row.location, parseLegacyPayment(row.payment));
  const internal = [`Перенесено з таблиці: ${row.sheet}, рядок ${row.rowNumber}.`];
  if (payment.kind === "note") internal.push(payment.text);
  if (box.note) internal.push(box.note);

  const kgMade = parseKg(row.kgMade);
  const cash = payment.kind === "cash" ? payment.amount : null;
  const total = price === null ? null : Math.round(kg * price * 100) / 100;
  if (cash !== null && total !== null && cash > total) {
    problem("warning", "cash_over_total", `${cash} при сумі ${total}`);
  }
  return {
    number: context.number,
    location: row.location,
    date,
    clientCode,
    status: orderStatus,
    kg,
    kgToProduce: kgMade ?? kg,
    iceTypeCode,
    price,
    priceSource,
    deliveryMethod,
    npKind:
      deliveryMethod === "np"
        ? classifyAddress(delivery) === "np_address"
          ? "courier"
          : "warehouse"
        : null,
    deliveryText: delivery || null,
    recipientPhone: extractPhones(delivery).phones[0] ?? null,
    boxTypeCode: box.typeCode,
    boxCount: box.count,
    boxOwnership: box.ownership,
    comment: cellText(row.comment) || null,
    internalComment: internal.join("\n"),
    // Поза чернетками спосіб оплати має бути визначений (D263): без готівки це рахунок ФОП.
    paymentKind: payment.kind === "cash" ? "cash" : orderStatus === "draft" ? "unknown" : "fop",
    cash,
    paid:
      payment.kind === "paid_mark" ||
      (orderStatus === "closed" && cash !== null && total !== null && cash >= total),
    sheet: row.sheet,
    rowNumber: row.rowNumber,
  };
}

/** Кількість боксів: ціле додатне, інакше 1 (у рядку з тарою щонайменше один бокс). */
function boxCountOf(value: unknown): { count: number; assumed: boolean } {
  const number = cellNumber(value);
  return number !== null && Number.isInteger(number) && number > 0 && number <= 10_000
    ? { count: number, assumed: false }
    : { count: 1, assumed: true };
}

function planBox(
  row: OrderRow,
  problem: (level: Problem["level"], kind: ProblemKind, detail?: string) => void,
) {
  const box = parseBoxType(row.boxType);
  if (box.kind === "empty") {
    return { typeCode: null, count: 0, ownership: "ours" as const, note: null };
  }
  const { count, assumed } = boxCountOf(row.boxCount);
  if (assumed) problem("warning", "box_count_assumed");
  if (box.kind === "unknown") problem("warning", "box_type_unknown", box.text);

  const typeCode =
    box.kind === "ours" ? box.boxTypeCode : box.kind === "client" ? "client_box" : LEGACY_BOX_TYPE;
  // ТЗ §10.2: «Видано» це проданий бокс; «У клієнта» і «Повернено» наші.
  const ownership =
    box.kind === "client"
      ? ("client" as const)
      : box.kind === "sale" || parseBoxStatus(row.boxStatus) === "issued"
        ? ("sold" as const)
        : ("ours" as const);
  return {
    typeCode,
    count,
    ownership,
    note:
      box.kind === "unknown" || box.kind === "sale"
        ? `Тара в таблиці: ${cellText(row.boxType)}`
        : null,
  };
}

// ---------- Борги боксів (D84, ТЗ §10.3) ----------

function planDebts(
  data: SourceData,
  numbers: Map<OrderRow, number>,
  resolveClient: (
    location: SourceLocation,
    rawCode: unknown,
    nameHint: string,
    ref: { sheet: string; rowNumber: number },
  ) => string | null,
  problems: Problem[],
): PlannedDebt[] {
  const debts = new Map<string, PlannedDebt>();
  const loggedNumbers = new Set<number>();
  const loggedDays = new Set<string>();

  const add = (
    location: SourceLocation,
    rawCode: unknown,
    boxCell: unknown,
    countCell: unknown,
    date: string | null,
    ref: { sheet: string; rowNumber: number },
    label: string,
  ) => {
    const box = parseBoxType(boxCell);
    // Бокс клієнта й продаж це не наш борг.
    if (box.kind === "client" || box.kind === "sale") return;
    const clientCode = resolveClient(location, rawCode, "", ref);
    if (!clientCode) {
      problems.push({ level: "error", kind: "debt_without_client", ...ref });
      return;
    }
    if (box.kind !== "ours") {
      problems.push({
        level: "warning",
        kind: "box_type_unknown",
        ...ref,
        detail: cellText(boxCell),
      });
    }
    const boxTypeCode = box.kind === "ours" ? box.boxTypeCode : LEGACY_BOX_TYPE;
    const key = `${clientCode}|${boxTypeCode}`;
    const debt = debts.get(key) ?? {
      clientCode,
      boxTypeCode,
      count: 0,
      sinceDate: null,
      sourceRow: "",
    };
    debt.count += boxCountOf(countCell).count;
    if (date && (!debt.sinceDate || date < debt.sinceDate)) debt.sinceDate = date;
    debt.sourceRow = [debt.sourceRow, label].filter(Boolean).join("; ").slice(0, SOURCE_NOTE_LIMIT);
    debts.set(key, debt);
  };

  for (const row of data.boxLog) {
    if (row.orderNumber !== null) loggedNumbers.add(row.orderNumber);
    const parsed = parseLegacyClientCode(row.code);
    if (parsed.kind === "code") loggedDays.add(`${row.location}|${parsed.code}|${row.date}`);
    if (parseBoxStatus(row.status) === "returned") continue;
    add(
      row.location,
      row.code,
      row.boxType,
      row.count,
      row.date,
      { sheet: row.sheet, rowNumber: row.rowNumber },
      `${row.sheet}, рядок ${row.rowNumber}`,
    );
  }

  // Замовлення «У клієнта», яких у «Box log» немає.
  for (const row of data.orders) {
    if (parseBoxStatus(row.boxStatus) !== "at_client") continue;
    const number = numbers.get(row);
    if (number !== undefined && loggedNumbers.has(number)) continue;
    const parsed = parseLegacyClientCode(row.code);
    if (parsed.kind === "code" && loggedDays.has(`${row.location}|${parsed.code}|${row.date}`)) {
      continue;
    }
    add(
      row.location,
      row.code,
      row.boxType,
      row.boxCount,
      row.date,
      { sheet: row.sheet, rowNumber: row.rowNumber },
      `${row.sheet}, рядок ${row.rowNumber}`,
    );
  }

  return [...debts.values()];
}
