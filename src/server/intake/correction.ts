import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/constants/constants";
import { DELIVERY_METHOD_LABELS, PAYMENT_KIND_LABELS } from "@/constants/orders";
import {
  clientAddresses,
  clients,
  iceTypes,
  intakeDraftCards,
  intakeMessages,
  locations,
  orders,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { withoutMethodName } from "@/utils/delivery";
import { formatIsoDate } from "@/utils/isoDate";
import { getPublicUrl } from "../box-labels";
import { ValidationError } from "../errors";
import { type AppUser, ForbiddenError } from "../guards";
import { loadOrderIceLines } from "../order-ice";
import { type UpdateOrderInput, updateOrder } from "../orders";
import {
  callClaude,
  ClaudeError,
  type ClaudeRequest,
  type ClaudeResponse,
  estimateCostUsd,
} from "./claude";
import { composeDeliveryText, MIN_CONFIDENCE } from "./draft";
import { reconcileIceType } from "./ice-from-text";
import { addUsage, authorOf, isOverDailyLimit, type ProcessDeps } from "./process";
import { buildClaudeRequest, kyivDay, loadClientLines, loadDictionaries } from "./prompt";
import { pickSavedAddress, placeIsOnlyLabel } from "./saved-address";
import { checkParseResult, type ParseResult } from "./schema";

/**
 * Поправка до замовлення з групи Telegram (D406): «корект 360» у відповідь на заявку чи картку бота
 * або зміна самого повідомлення після підтвердження. Модель віддає лише те, що поправка називає, а
 * що саме зміниться, показує пробний запис: справжній `updateOrder` у транзакції, яку відкочуємо.
 * Саме замовлення міняє тільки кнопка «Застосувати» (`correction-callback.ts`).
 *
 * Поправка зберігається в `intake_messages.parse_result.correction`. У рядку відповіді `order_id`
 * порожній: за ним CRM шукає текст самої заявки.
 */

/** Нові значення, які назвала поправка. Чого в ній немає, того не чіпаємо. */
export type CorrectionChange = Pick<
  UpdateOrderInput,
  | "kgSold"
  | "kgToProduce"
  | "orderDate"
  | "iceTypeId"
  | "timeWindow"
  | "deliveryMethod"
  | "addressId"
  | "deliveryText"
  | "recipientName"
  | "recipientPhone"
  | "paymentKind"
> & {
  /** Дописати до коментаря: наявний не затираємо. */
  addComment?: string;
};

export type Snapshot = Record<(typeof SNAPSHOT_FIELDS)[number], string>;

export type Correction = {
  /** `reply`: окреме повідомлення «корект…»; `edit`: змінили саму заявку. */
  kind: "reply" | "edit";
  orderId: string;
  /** Для `edit`: текст заявки, який уже враховано в замовленні. */
  baseText?: string;
  change?: CorrectionChange;
  notes?: string[];
  /** Яким було замовлення, коли показали картку: інакше кнопка спершу покаже нові цифри. */
  before?: Snapshot;
  card?: { chatId: number; messageId: number };
  /** Скільки разів Telegram не прийняв картку (D436). */
  attempts?: number;
};

type Message = typeof intakeMessages.$inferSelect;
type Order = typeof orders.$inferSelect;

export const correctionOf = (message: Pick<Message, "parseResult">): Correction | null =>
  (message.parseResult as { correction?: Correction } | null)?.correction ?? null;

/** Решта розбору (для самої заявки) лишається поруч із поправкою. */
export const withCorrection = (message: Pick<Message, "parseResult">, correction: Correction) => ({
  ...((message.parseResult as Record<string, unknown> | null) ?? {}),
  correction,
});

// ---------------------------------------------------------------------------------------------
// Чи це поправка й до якого замовлення
// ---------------------------------------------------------------------------------------------

/** «Корект- 360», «коректив», «корекція», «поправка», «виправте»; «коректно» ні. */
const KEYWORD = /^[^\p{L}\p{N}]*(?:корр?ект(?!н)|корр?екц|поправк|виправ)/iu;

export const isCorrectionText = (text: string): boolean => KEYWORD.test(text);

export const CORRECTION_HINT =
  "Не знаю, яке замовлення виправити. Відповідайте (Reply) на саму заявку чи моє повідомлення про неї або допишіть номер: «корект № 100354: 360 кг».";

export type ReplyRef = { messageId: number; text: string; isBot: boolean };

const numberIn = (text: string): number | null => {
  const match = /№\s*(\d{4,9})(?!\d)/u.exec(text);
  return match ? Number(match[1]) : null;
};

export type CorrectionTarget =
  | { kind: "order"; order: Order }
  | { kind: "several"; numbers: (number | null)[] }
  | { kind: "none" };

/** Замовлення, до якого поправка: номер у тексті, заявка чи картка, на яку відповіли. */
export async function findCorrectionTarget(
  db: AnyPgDatabase,
  chatId: number,
  text: string,
  replyTo: ReplyRef | null,
): Promise<CorrectionTarget> {
  const byNumber = async (number: number | null): Promise<CorrectionTarget> => {
    if (number === null) return { kind: "none" };
    const [order] = await db.select().from(orders).where(eq(orders.number, number));
    return order ? { kind: "order", order } : { kind: "none" };
  };
  const named = numberIn(text);
  if (named !== null) return byNumber(named);
  if (!replyTo) return { kind: "none" };

  const [card] = await db
    .select({ order: orders })
    .from(intakeDraftCards)
    .innerJoin(orders, eq(orders.id, intakeDraftCards.orderId))
    .where(
      and(
        eq(intakeDraftCards.telegramChatId, chatId),
        eq(intakeDraftCards.telegramMessageId, replyTo.messageId),
      ),
    );
  if (card) return { kind: "order", order: card.order };

  // Кілька днів в одній заявці (D159): яке з замовлень, з відповіді на неї не видно.
  const fromMessage = await db
    .select()
    .from(orders)
    .where(and(eq(orders.telegramChatId, chatId), eq(orders.telegramMessageId, replyTo.messageId)))
    .orderBy(orders.orderDate, orders.number);
  const live = fromMessage.filter((o) => !o.deletedAt && o.status !== "cancelled");
  if (live.length > 1) return { kind: "several", numbers: live.map((o) => o.number) };
  const only = live[0] ?? fromMessage[0];
  if (only) return { kind: "order", order: only };

  // Відповідь на попередню поправку: те саме замовлення.
  const [message] = await db
    .select()
    .from(intakeMessages)
    .where(
      and(
        eq(intakeMessages.telegramChatId, chatId),
        eq(intakeMessages.telegramMessageId, replyTo.messageId),
      ),
    );
  const previous = message ? correctionOf(message) : null;
  if (previous) {
    const [order] = await db.select().from(orders).where(eq(orders.id, previous.orderId));
    if (order) return { kind: "order", order };
  }
  return byNumber(replyTo.isBot ? numberIn(replyTo.text) : null);
}

export const correctionButtons = (messageId: string) => [
  [
    { text: "Застосувати", callbackData: `cor:${messageId}:apply` },
    { text: "Не змінювати", callbackData: `cor:${messageId}:skip` },
  ],
];

export function parseCorrectionData(
  data: string | undefined,
): { messageId: string; action: "apply" | "skip" } | null {
  const match = /^cor:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):(apply|skip)$/i.exec(
    data ?? "",
  );
  return match ? { messageId: match[1]!, action: match[2] as "apply" | "skip" } : null;
}

/** Поправляти можна, доки не запаковано (D58, D384). */
export const isCorrectable = (order: Pick<Order, "status" | "deletedAt">): boolean =>
  !order.deletedAt &&
  (order.status === "draft" || order.status === "confirmed" || order.status === "in_production");

/** Чому поправку не застосувати: словами для групи. */
export async function notCorrectableText(
  db: AnyPgDatabase,
  order: Pick<Order, "id" | "number" | "status" | "deletedAt">,
): Promise<string> {
  const base = await getPublicUrl(db);
  const number = order.number ?? "—";
  if (order.deletedAt) return `Чернетку № ${number} уже відхилено: поправку не застосовано.`;
  const state = ORDER_STATUS_LABELS[order.status as OrderStatus].toLowerCase();
  return `Замовлення № ${number} уже має статус «${state}»: поправку не застосовано. Замовлення в CRM: ${base}/orders/${order.id}`;
}

// ---------------------------------------------------------------------------------------------
// Знімок замовлення і пробна зміна
// ---------------------------------------------------------------------------------------------

const SNAPSHOT_FIELDS = [
  "ice",
  "kg",
  "produce",
  "date",
  "delivery",
  "window",
  "recipient",
  "payment",
  "comment",
] as const;

const LABELS: Record<(typeof SNAPSHOT_FIELDS)[number], string> = {
  ice: "Тип льоду",
  kg: "Кілограми",
  produce: "Виготовити",
  date: "Дата",
  delivery: "Доставка",
  window: "Час",
  recipient: "Отримувач",
  payment: "Оплата",
  comment: "Коментар",
};

const kgText = (kg: number) =>
  `${kg.toLocaleString("uk-UA", { maximumFractionDigits: 3 })} кг`.replace(/\u00a0/g, " ");

async function snapshotOf(db: AnyPgDatabase, orderId: string): Promise<Snapshot> {
  const [row] = await db
    .select({ order: orders, ice: iceTypes.name, address: clientAddresses })
    .from(orders)
    .leftJoin(iceTypes, eq(iceTypes.id, orders.iceTypeId))
    .leftJoin(clientAddresses, eq(clientAddresses.id, orders.addressId))
    .where(eq(orders.id, orderId));
  const { order, ice, address } = row!;
  const method = DELIVERY_METHOD_LABELS[order.deliveryMethod];
  const place = [
    address
      ? [address.label, address.cityText, address.addressText].filter(Boolean).join(", ")
      : "",
    withoutMethodName(method, order.deliveryText),
  ].filter(Boolean);
  return {
    ice: ice ?? "",
    kg: kgText(Number(order.kgSold)),
    produce: kgText(Number(order.kgToProduce)),
    date: formatIsoDate(order.orderDate),
    delivery: [method.toLowerCase(), ...place].join(", "),
    window: order.timeWindow ?? "",
    recipient: [order.recipientName, order.recipientPhone].filter(Boolean).join(", "),
    payment: PAYMENT_KIND_LABELS[order.paymentKind],
    comment: order.comment ?? "",
  };
}

/** Рядки «було, стане». «Виготовити» показуємо, лише коли воно не те саме, що кілограми. */
export function diffLines(before: Snapshot, after: Snapshot): string[] {
  const lines: string[] = [];
  for (const field of SNAPSHOT_FIELDS) {
    if (field === "produce") {
      const follows = before.produce === before.kg && after.produce === after.kg;
      if (follows) continue;
      // Виправлене вручну «виготовити» за кілограмами не йде (D53): цех має це побачити.
      if (before.produce === after.produce) {
        if (before.kg !== after.kg) lines.push(`Виготовити: лишається ${after.produce}`);
        continue;
      }
    }
    if (before[field] === after[field]) continue;
    const was = before[field] || "не вказано";
    lines.push(`${LABELS[field]}: було ${was}, стане ${after[field] || "не вказано"}`);
  }
  return lines;
}

class Rollback extends Error {}

const toPatch = ({ addComment, ...rest }: CorrectionChange, order: Order): UpdateOrderInput => ({
  ...rest,
  ...(addComment ? { comment: [order.comment, addComment].filter(Boolean).join("\n") } : {}),
});

/** Записує поправку звичайною зміною замовлення з усіма її правилами. */
export async function applyChange(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  change: CorrectionChange,
  options: { note?: string; now?: Date } = {},
): Promise<{ before: Snapshot; after: Snapshot }> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order || !isCorrectable(order)) throw new ValidationError("Замовлення вже не змінити.");
  const before = await snapshotOf(db, orderId);
  await updateOrder(db, actor, orderId, toPatch(change, order), { manual: true, ...options });
  return { before, after: await snapshotOf(db, orderId) };
}

/** Та сама зміна без запису: показує, що вийде, і ловить помилки ще до кнопки. */
export async function previewChange(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  change: CorrectionChange,
  now?: Date,
): Promise<{ before: Snapshot; after: Snapshot }> {
  let result: { before: Snapshot; after: Snapshot } | null = null;
  try {
    await db.transaction(async (tx) => {
      result = await applyChange(tx as unknown as AnyPgDatabase, actor, orderId, change, { now });
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return result!;
}

export const isRuleError = (error: unknown): error is Error =>
  error instanceof ValidationError || error instanceof ForbiddenError;

// ---------------------------------------------------------------------------------------------
// Розбір поправки
// ---------------------------------------------------------------------------------------------

const CORRECTION_RULES = `Поверни лише те, що поправка прямо змінює, з новими значеннями. Усе, чого вона не називає, став null (списки порожні, client.code null): нинішнє замовлення не переписуй.
- kg_sold: нова загальна кількість. «360», «360 на загал», «всього 360», «360 замість 320» це 360. «Ще 40», «+40», «додати 40» це нинішні кілограми плюс 40, «мінус 20», «на 20 менше» це нинішні мінус 20.
- kg_to_produce лише коли прямо сказано, скільки виготовити чи класти.
- Дату без місяця («на 29») рахуй від дня повідомлення.
- comment лише коли просять щось дописати чи передати, а не пояснення самої поправки.
- unclear лише коли не зрозуміло, що саме змінити.`;

export function buildCorrectionRequest(
  context: Parameters<typeof buildClaudeRequest>[0] & {
    current: Snapshot;
    baseText?: string;
  },
): ClaudeRequest {
  const { current, baseText, text } = context;
  const request = buildClaudeRequest(context);
  const quote = (value: string) => `"""\n${value}\n"""`;
  const now = [
    `Кілограми: ${current.kg}`,
    `Виготовити: ${current.produce}`,
    `Тип льоду: ${current.ice || "не вказано"}`,
    `Дата: ${current.date}`,
    `Доставка: ${current.delivery}`,
    `Час: ${current.window || "не вказано"}`,
    `Оплата: ${current.payment}`,
  ].join("\n");
  const message =
    baseText === undefined
      ? `Поправка:\n${quote(text)}`
      : `Менеджер змінив текст заявки. Поправка це різниця між текстами.\nБуло:\n${quote(baseText)}\nСтало:\n${quote(text)}`;
  // Правила заявок (кешований блок) ті самі: уточнення йде лише в повідомленні.
  const head = request.user.split("\nПовідомлення:\n")[0]!;
  return {
    ...request,
    user: `${head}\nЦе не нова заявка, а поправка до наявного замовлення.\nЗараз у замовленні:\n${now}\n\n${message}\n\n${CORRECTION_RULES}`,
  };
}

/** Із розбору поправки в зміну замовлення. `inCrm`: що названо, але через бота не міняємо. */
export async function changeFromParse(
  db: AnyPgDatabase,
  parsed: ParseResult,
  context: {
    order: Order;
    clientCode: string;
    severalIce: boolean;
    text: string;
    iceTypes: { id: string; code: string }[];
  },
): Promise<{ change: CorrectionChange; inCrm: string[] }> {
  const { order, severalIce } = context;
  const change: CorrectionChange = {};
  const inCrm: string[] = [];

  const named = parsed.client.confidence >= MIN_CONFIDENCE ? parsed.client.code : null;
  if (named && named !== context.clientCode) inCrm.push("клієнта");

  const namesIce =
    parsed.kg_sold !== null || parsed.kg_to_produce != null || parsed.ice_type !== null;
  if ((severalIce && namesIce) || parsed.extra_ice?.length) {
    inCrm.push("кілька видів льоду");
  } else {
    if (parsed.kg_sold !== null && parsed.kg_sold > 0) change.kgSold = parsed.kg_sold;
    if (parsed.kg_to_produce != null && parsed.kg_to_produce > 0)
      change.kgToProduce = parsed.kg_to_produce.toFixed(3);
    if (parsed.ice_type) {
      const ice = context.iceTypes.find((type) => type.code === parsed.ice_type);
      if (ice) change.iceTypeId = ice.id;
      else inCrm.push("тип льоду");
    }
  }
  if (parsed.order_date) change.orderDate = parsed.order_date;
  if (parsed.additional_days?.length) inCrm.push("інші дні");
  if (parsed.payment_hint) change.paymentKind = parsed.payment_hint;
  if (parsed.comment) change.addComment = parsed.comment;

  const { delivery } = parsed;
  if (delivery.time_window) change.timeWindow = delivery.time_window;
  if (delivery.recipient_name) change.recipientName = delivery.recipient_name;
  if (delivery.recipient_phone) change.recipientPhone = delivery.recipient_phone;
  const method = delivery.method ?? order.deliveryMethod;
  const methodChanged = method !== order.deliveryMethod;
  const place = Boolean(delivery.address || delivery.city || delivery.np_warehouse_number);
  if (method === "np" || delivery.np_warehouse_number) {
    // Відділення й отримувача Нової Пошти обирають у формі: там їх перевіряє довідник (D260).
    if (methodChanged || place) inCrm.push("доставку Новою Поштою");
  } else if (method === "our_delivery" && (methodChanged || place)) {
    const saved = await pickSavedAddress(db, order.clientId, context.text);
    const onlyLabel =
      saved && delivery.address ? placeIsOnlyLabel(delivery.address, saved.label) : false;
    if (methodChanged) change.deliveryMethod = method;
    change.addressId = saved?.id ?? null;
    change.deliveryText = place
      ? composeDeliveryText(onlyLabel ? { ...delivery, address: null } : delivery)
      : null;
  } else if (methodChanged) {
    change.deliveryMethod = method;
    change.addressId = null;
    change.deliveryText = null;
  } else if (place) inCrm.push("адресу");

  if (parsed.box.type_code || parsed.box.count !== null || parsed.box_sales?.length)
    inCrm.push("бокси");
  if (parsed.extra_products?.length) inCrm.push("інші товари");
  if (parsed.price_per_kg != null || parsed.delivery_price != null) inCrm.push("ціну");
  return { change, inCrm };
}

// ---------------------------------------------------------------------------------------------
// Обробка
// ---------------------------------------------------------------------------------------------

export type CorrectionOutcome =
  | { status: "noop"; reason: string }
  /** Поправку не застосувати або в ній нічого не змінюється: лише відповідь у групу. */
  | { status: "declined"; text: string }
  | {
      status: "proposed";
      orderId: string;
      text: string;
      /** Картка попередньої поправки з того самого повідомлення: її кнопки вже не діють. */
      staleCard: Correction["card"] | null;
    };

/** Текст картки: замовлення, рядки «було, стане» і що лишилось зробити в CRM. */
export async function correctionText(
  db: AnyPgDatabase,
  orderId: string,
  lines: string[],
  notes: string[] = [],
): Promise<string> {
  const [row] = await db
    .select({ number: orders.number, date: orders.orderDate, client: clients.name })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .where(eq(orders.id, orderId));
  return [
    `Поправка до № ${row?.number ?? "—"}: ${row?.client ?? ""}, ${row ? formatIsoDate(row.date) : ""}.`,
    ...lines,
    ...notes,
  ].join("\n");
}

/**
 * Розбирає поправку зі статусом «нове» і готує картку. Замовлення тут не змінюється. Як і заявку
 * (`processIntakeMessage`), повідомлення беремо з блокуванням: два виклики не покажуть двох карток.
 */
export async function processCorrection(
  db: AnyPgDatabase,
  messageId: string,
  deps: ProcessDeps = {},
): Promise<CorrectionOutcome> {
  const now = deps.now ?? new Date();
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as AnyPgDatabase;
    const [message] = await tx
      .select()
      .from(intakeMessages)
      .where(and(eq(intakeMessages.id, messageId), eq(intakeMessages.parseStatus, "new")))
      .for("update", { skipLocked: true });
    const correction = message ? correctionOf(message) : null;
    if (!message || !correction) return { status: "noop", reason: "поправку вже оброблено" };

    const base = await getPublicUrl(txDb);
    const save = (values: Partial<typeof intakeMessages.$inferInsert>) =>
      tx.update(intakeMessages).set(values).where(eq(intakeMessages.id, message.id));
    const fresh: Correction = {
      kind: correction.kind,
      orderId: correction.orderId,
      ...(correction.baseText !== undefined ? { baseText: correction.baseText } : {}),
      ...(correction.attempts ? { attempts: correction.attempts } : {}),
    };
    /** Без картки: текст заявки вважаємо врахованим, лише коли змінювати нічого. */
    const decline = async (
      text: string,
      options: { reason: string; failed?: boolean; seen?: boolean },
      extra: Partial<typeof intakeMessages.$inferInsert> = {},
    ): Promise<CorrectionOutcome> => {
      const next =
        options.seen && fresh.kind === "edit" ? { ...fresh, baseText: message.text } : fresh;
      await save({
        ...extra,
        parseStatus: options.failed ? "failed" : "parsed",
        parseError: options.reason,
        parseResult: withCorrection(message, next),
      });
      return { status: "declined", text };
    };

    const author = await authorOf(txDb, message.telegramUserId);
    if (!author) {
      await save({ parseStatus: "skipped", skipReason: "відправник не менеджер" });
      return { status: "noop", reason: "відправник не менеджер" };
    }
    const [row] = await tx
      .select({ order: orders, clientCode: clients.code, locationName: locations.name })
      .from(orders)
      .innerJoin(clients, eq(clients.id, orders.clientId))
      .innerJoin(locations, eq(locations.id, orders.locationId))
      .where(eq(orders.id, correction.orderId));
    if (!row) return decline("Замовлення не знайдено.", { reason: "замовлення не знайдено" });
    const { order } = row;
    if (!isCorrectable(order))
      return decline(await notCorrectableText(txDb, order), {
        reason: "замовлення вже не змінити",
      });
    const number = order.number ?? "—";
    const editUrl = `${base}/orders/${order.id}/edit`;
    if (await isOverDailyLimit(txDb, now)) {
      return decline(
        `Ліміт розбору на сьогодні вичерпано: поправку до № ${number} внесіть у CRM: ${editUrl}`,
        { reason: "денний ліміт розбору" },
      );
    }

    const dictionaries = await loadDictionaries(txDb);
    const request = buildCorrectionRequest({
      locationName: row.locationName,
      messageDay: kyivDay(message.createdAt),
      text: message.text,
      clients: await loadClientLines(txDb, order.locationId),
      boxTypes: dictionaries.boxTypes,
      iceTypes: dictionaries.iceTypes,
      products: dictionaries.products,
      current: await snapshotOf(txDb, order.id),
      baseText: correction.baseText,
    });
    let parsed: ParseResult;
    let response: ClaudeResponse | null = null;
    try {
      const ask = deps.claude ?? ((r: ClaudeRequest) => callClaude(txDb, r));
      let check = null as ReturnType<typeof checkParseResult> | null;
      // Один повтор, як і для заявок (D163).
      for (let attempt = 1; attempt <= 2 && !check?.success; attempt += 1) {
        const next = await ask(request);
        response = response ? { ...next, usage: addUsage(response.usage, next.usage) } : next;
        check = checkParseResult(next.result);
      }
      if (!check?.success) throw new ClaudeError("Claude повернув некоректні поля.");
      parsed = check.data;
    } catch (error) {
      if (!(error instanceof ClaudeError)) throw error;
      return decline(`Не вдалось розібрати поправку до № ${number}. Внесіть її в CRM: ${editUrl}`, {
        reason: error.message,
        failed: true,
      });
    }
    // Тип льоду з тексту (D304) лише для відповіді: у зміненій заявці він міг бути й раніше.
    if (correction.kind === "reply")
      parsed = reconcileIceType(message.text, parsed, dictionaries.iceTypes);

    const usage = response!.usage;
    const spent = {
      tokensIn:
        (message.tokensIn ?? 0) +
        usage.inputTokens +
        usage.cacheReadTokens +
        usage.cacheWriteTokens,
      tokensOut: (message.tokensOut ?? 0) + usage.outputTokens,
      costUsd: (Number(message.costUsd ?? 0) + estimateCostUsd(usage)).toFixed(5),
    };

    const { change, inCrm } = await changeFromParse(txDb, parsed, {
      order,
      clientCode: row.clientCode,
      severalIce: (await loadOrderIceLines(txDb, order)).length > 1,
      text: message.text,
      iceTypes: dictionaries.iceTypes,
    });
    const notes = [
      ...(parsed.unclear.length > 0 ? [`Неясно: ${parsed.unclear.join("; ")}`] : []),
      ...(inCrm.length > 0
        ? [`Через бота не змінюю: ${inCrm.join(", ")}. Змініть у CRM: ${editUrl}`]
        : []),
    ];

    // Після підтвердження ціну за кг сам прайс уже не міняє (D60): кажемо про це.
    if (change.iceTypeId && change.iceTypeId !== order.iceTypeId && order.status !== "draft")
      notes.push("Ціна за кг лишається попередньою: якщо для цього льоду інша, змініть її в CRM.");

    let lines: string[] = [];
    let before: Snapshot | undefined;
    if (Object.keys(change).length > 0) {
      try {
        const preview = await previewChange(txDb, author, order.id, change, now);
        before = preview.before;
        lines = diffLines(preview.before, preview.after);
      } catch (error) {
        if (!isRuleError(error)) throw error;
        return decline(
          `Поправку до № ${number} не застосувати: ${error.message} Замовлення в CRM: ${editUrl}`,
          { reason: error.message },
          spent,
        );
      }
    }
    if (lines.length === 0) {
      const text =
        notes.length > 0
          ? await correctionText(txDb, order.id, [], notes)
          : `Замовлення № ${number}: змін не бачу. Напишіть, що саме змінити, наприклад «корект 360 кг», або змініть у CRM: ${editUrl}`;
      return decline(text, { reason: "поправка нічого не змінює", seen: true }, spent);
    }
    await save({
      ...spent,
      parseStatus: "parsed",
      parseError: null,
      parseResult: withCorrection(message, { ...fresh, change, notes, before }),
    });
    return {
      status: "proposed",
      orderId: order.id,
      text: await correctionText(txDb, order.id, lines, notes),
      staleCard: correction.card ?? null,
    };
  });
}

/** Чи є в заявки інші чинні замовлення (кілька днів): тоді різницю текстів до одного не прив'язати. */
export async function hasSiblings(db: AnyPgDatabase, message: Message, orderId: string) {
  if (message.telegramChatId === null || message.telegramMessageId === null) return false;
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.telegramChatId, message.telegramChatId),
        eq(orders.telegramMessageId, message.telegramMessageId),
        ne(orders.id, orderId),
        ne(orders.status, "cancelled"),
        isNull(orders.deletedAt),
      ),
    )
    .orderBy(desc(orders.orderDate))
    .limit(1);
  return row !== undefined;
}
