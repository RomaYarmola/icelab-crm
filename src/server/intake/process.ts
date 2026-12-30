import { and, eq, gte, isNotNull, ne, sql } from "drizzle-orm";
import { withActor } from "@/db/actor";
import { intakeMessages, locations, orders, profiles, settings } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { ValidationError } from "../errors";
import { createOrder, updateOrder } from "../orders";
import type { AppUser } from "../guards";
import {
  callClaude,
  ClaudeError,
  estimateCostUsd,
  type ClaudeRequest,
  type ClaudeResponse,
  type ClaudeUsage,
} from "./claude";
import { clientFromText } from "./client-code";
import type { Correction } from "./correction";
import { buildDraft, type DraftBuild, loadPreviousClient } from "./draft";
import { patchFromEdit } from "./edit";
import { reconcileIceType } from "./ice-from-text";
import { reconcileWarehouse } from "./np-warehouse";
import { buildClaudeRequest, kyivDay, loadClientLines, loadDictionaries } from "./prompt";
import { checkParseResult, type ParseResult } from "./schema";

/**
 * Обробка одного повідомлення-заявки (B11, ТЗ 8.3, D138, D145): розбір Claude, чернетка замовлення,
 * запис результату, токенів і вартості. Повідомлення береться з блокуванням (`FOR UPDATE SKIP LOCKED`),
 * тож двоє одночасних викликів (відповідь webhook і запасний розклад) не створять двох чернеток.
 * Змінене повідомлення, у якого чернетка вже є, оновлює її, а не створює нову; нова з'являється лише
 * для дня, якого правка додала (D271).
 */

/** Денний ліміт викликів Claude (ТЗ 8.3, допущення 500); змінюється налаштуванням `claude.daily_limit`. */
export const DEFAULT_DAILY_LIMIT = 500;
const LIMIT_KEY = "claude.daily_limit";
/** Чому правку повідомлення не застосовано: пишемо в саму заявку (D145). */
export const NOT_DRAFT_NOTE = "замовлення вже не чернетка, зміни не застосовано";
/** Позначка в «Неясно» чернетки, коли змінене повідомлення не розібрали через ліміт. */
export const LIMIT_EDIT_NOTE =
  "Повідомлення змінено, але денний ліміт розбору вичерпано: поля чернетки лишились попередні. Звірте їх із текстом заявки.";

export type ProcessOutcome =
  | {
      status: "drafted";
      orderId: string;
      number: number | null;
      draft: DraftBuild;
      updated: boolean;
      /** Інші дні з того ж повідомлення: окремі чернетки (D159). */
      extraOrderIds: string[];
    }
  | {
      status: "limit";
      orderId: string;
      number: number | null;
      /** Змінене повідомлення: чернетка вже була, і її поля не переписано. */
      edited: boolean;
    }
  | { status: "failed"; reason: string }
  | { status: "skipped"; reason: string }
  | {
      status: "noop";
      reason: string;
      /**
       * Правка чернетки, яку вже підтвердили чи відхилили (D433): стала поправкою і чекає розбору або
       * не застосована, про що треба сказати в групі.
       */
      edit?: "correction" | "not_applied";
    };

export type ProcessDeps = {
  /** Підміна виклику Claude (тести й оцінка). */
  claude?: (request: ClaudeRequest) => Promise<ClaudeResponse>;
  now?: Date;
};

/** Текст заявки, який уже враховано в чернетці, поки новий чекає розбору (D433). */
export const appliedTextOf = (
  message: Pick<typeof intakeMessages.$inferSelect, "parseResult">,
): string | null => (message.parseResult as { appliedText?: string } | null)?.appliedText ?? null;

/**
 * Правка чекала розбору, а чернетки вже немає. Підтверджене, ще не запаковане замовлення дістає її як
 * поправку з кнопкою (D406); решті правку не застосовуємо й кажемо про це (D272).
 */
async function settleLateEdit(
  db: AnyPgDatabase,
  message: typeof intakeMessages.$inferSelect,
  order: typeof orders.$inferSelect | undefined,
): Promise<ProcessOutcome> {
  const reason = "замовлення вже не чернетка";
  const save = (values: Partial<typeof intakeMessages.$inferInsert>) =>
    db.update(intakeMessages).set(values).where(eq(intakeMessages.id, message.id));
  const baseText = appliedTextOf(message);
  if (baseText === message.text) {
    await save({ parseStatus: "parsed", parseError: null });
    return { status: "noop", reason };
  }
  const isConfirmed = order?.status === "confirmed" || order?.status === "in_production";
  if (order && isConfirmed && !order.deletedAt && baseText !== null) {
    const others = await otherOrdersOf(db, message, order.id);
    if (!others.some((other) => !other.deletedAt && other.status !== "cancelled")) {
      const correction: Correction = { kind: "edit", orderId: order.id, baseText };
      await save({
        parseResult: { ...((message.parseResult as object | null) ?? {}), correction },
      });
      return { status: "noop", reason, edit: "correction" };
    }
  }
  await save({ parseStatus: "parsed", parseError: NOT_DRAFT_NOTE });
  return { status: "noop", reason, edit: "not_applied" };
}

const isOpenDraft = (order: typeof orders.$inferSelect | undefined): boolean =>
  order !== undefined && order.status === "draft" && !order.deletedAt;

async function dailyLimit(db: AnyPgDatabase): Promise<number> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, LIMIT_KEY));
  return typeof row?.value === "number" && row.value >= 0 ? row.value : DEFAULT_DAILY_LIMIT;
}

/** Скільки викликів Claude вже було сьогодні (за київським днем). */
async function callsToday(db: AnyPgDatabase, now: Date): Promise<number> {
  const day = kyivDay(now);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(intakeMessages)
    .where(
      and(
        isNotNull(intakeMessages.tokensIn),
        gte(sql`(${intakeMessages.updatedAt} at time zone 'Europe/Kyiv')::date`, sql`${day}::date`),
      ),
    );
  return row?.n ?? 0;
}

/** Чи вичерпано денний ліміт викликів Claude. */
export const isOverDailyLimit = async (db: AnyPgDatabase, now: Date): Promise<boolean> =>
  (await callsToday(db, now)) >= (await dailyLimit(db));

/** Автор чернетки: менеджер чи власник, що написав повідомлення (за прив'язаним Telegram). */
export async function authorOf(
  db: AnyPgDatabase,
  telegramUserId: number | null,
): Promise<AppUser | null> {
  if (telegramUserId === null) return null;
  const [row] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.telegramUserId, telegramUserId), eq(profiles.isActive, true)));
  if (!row || (row.role !== "owner" && row.role !== "manager")) return null;
  return {
    id: row.id,
    email: null,
    fullName: row.fullName,
    role: row.role,
    locationId: row.locationId,
    locationName: null,
  };
}

export function addUsage(a: ClaudeUsage, b: ClaudeUsage): ClaudeUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

const SEVERAL_ICE_DAYS_NOTE =
  "У повідомленні кілька видів льоду й кілька днів: перевірте види льоду в кожному дні.";

const SEVERAL_GOODS_DAYS_NOTE =
  "Бокси й товари на продаж додано лише в перше замовлення з повідомлення: перевірте, чи потрібні тут.";

const EMPTY_PARSE: ParseResult = {
  client: { code: null, name_guess: null, confidence: 0 },
  order_date: null,
  kg_sold: null,
  ice_type: null,
  box: { type_code: null, count: null, ownership: null },
  delivery: {
    method: null,
    city: null,
    np_warehouse_number: null,
    address: null,
    time_window: null,
    recipient_name: null,
    recipient_phone: null,
  },
  payment_hint: null,
  comment: null,
  unclear: [],
};

/**
 * Повідомлення змінили, коли ліміт розбору вже вичерпано. Порожній розбір стер би в чернетці
 * кілограми, лід і доставку, тому поля не чіпаємо, а в «Неясно» кажемо звірити їх із текстом.
 * Токени попереднього розбору лишаються: за ними рахується ліміт.
 */
async function keepDraftOnLimit(
  db: AnyPgDatabase,
  authorId: string,
  messageId: string,
  order: typeof orders.$inferSelect,
): Promise<ProcessOutcome> {
  const payload = order.draftPayload as { unclear?: string[] } | null;
  const unclear = (payload?.unclear ?? []).filter((line) => line !== LIMIT_EDIT_NOTE);
  await withActor(db, authorId, (tx) =>
    tx
      .update(orders)
      .set({ draftPayload: { ...payload, unclear: [...unclear, LIMIT_EDIT_NOTE] } })
      .where(eq(orders.id, order.id)),
  );
  await db
    .update(intakeMessages)
    .set({ parseStatus: "parsed", parseError: "денний ліміт розбору, зміни не застосовано" })
    .where(eq(intakeMessages.id, messageId));
  return { status: "limit", orderId: order.id, number: order.number, edited: true };
}

/** Інші замовлення з того самого повідомлення (кілька днів, D159), зокрема відхилені. */
export async function otherOrdersOf(
  db: AnyPgDatabase,
  message: typeof intakeMessages.$inferSelect,
  orderId: string,
) {
  if (message.telegramChatId === null || message.telegramMessageId === null) return [];
  return db
    .select({
      number: orders.number,
      orderDate: orders.orderDate,
      kgSold: orders.kgSold,
      status: orders.status,
      deletedAt: orders.deletedAt,
    })
    .from(orders)
    .where(
      and(
        eq(orders.telegramChatId, message.telegramChatId),
        eq(orders.telegramMessageId, message.telegramMessageId),
        ne(orders.id, orderId),
      ),
    )
    .orderBy(orders.orderDate, orders.number);
}

/**
 * Розбирає повідомлення зі статусом «нове» і створює чернетку замовлення (чи оновлює наявну).
 * Помилка Claude не губить заявку: повідомлення стає «не вдалося», і менеджер створить замовлення
 * в CRM сам. Після денного ліміту нова чернетка створюється порожньою з текстом заявки в коментарі,
 * а наявну змінене повідомлення не переписує.
 */
export async function processIntakeMessage(
  db: AnyPgDatabase,
  messageId: string,
  deps: ProcessDeps = {},
): Promise<ProcessOutcome> {
  const now = deps.now ?? new Date();
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as AnyPgDatabase;
    const [message] = await tx
      .select()
      .from(intakeMessages)
      .where(and(eq(intakeMessages.id, messageId), eq(intakeMessages.parseStatus, "new")))
      .for("update", { skipLocked: true });
    if (!message)
      return { status: "noop" as const, reason: "повідомлення вже оброблене чи обробляється" };
    if (!message.locationId || message.text.trim() === "") {
      await tx
        .update(intakeMessages)
        .set({ parseStatus: "skipped", skipReason: "немає тексту чи локації" })
        .where(eq(intakeMessages.id, message.id));
      return { status: "skipped" as const, reason: "немає тексту чи локації" };
    }
    const author = await authorOf(txDb, message.telegramUserId);
    if (!author) {
      await tx
        .update(intakeMessages)
        .set({ parseStatus: "skipped", skipReason: "відправник не менеджер" })
        .where(eq(intakeMessages.id, message.id));
      return { status: "skipped" as const, reason: "відправник не менеджер" };
    }

    const [location] = await tx
      .select()
      .from(locations)
      .where(eq(locations.id, message.locationId));
    // «Завтра» й типова дата рахуються від дня самого повідомлення (ТЗ 8.3), а не від дня, коли
    // його розбираємо повторно (правка, запасний розклад).
    const messageDay = kyivDay(message.createdAt);
    const dictionaries = await loadDictionaries(txDb);

    // Чернетку вже підтвердили чи відхилили: розбір заявки не потрібен.
    if (message.orderId) {
      const [order] = await tx.select().from(orders).where(eq(orders.id, message.orderId));
      if (!isOpenDraft(order)) return settleLateEdit(txDb, message, order);
    }

    // Ліміт викликів: чернетка порожня з текстом заявки (ТЗ 8.3), Claude не питаємо.
    let parsed: ParseResult;
    let response: ClaudeResponse | null = null;
    const limited = await isOverDailyLimit(txDb, now);
    if (limited) {
      parsed = {
        ...EMPTY_PARSE,
        comment: message.text.slice(0, 2000),
        unclear: ["Денний ліміт розбору вичерпано: заповніть замовлення вручну за текстом заявки."],
      };
    } else {
      try {
        const clients = await loadClientLines(txDb, message.locationId);
        const request = buildClaudeRequest({
          locationName: location?.name ?? "",
          messageDay,
          text: message.text,
          clients,
          boxTypes: dictionaries.boxTypes,
          iceTypes: dictionaries.iceTypes,
          products: dictionaries.products,
        });
        const ask = deps.claude ?? ((r: ClaudeRequest) => callClaude(txDb, r));
        // Відповідь без обов'язкових полів буває випадково (D163): один повтор, далі як помилка.
        let check = null as ReturnType<typeof checkParseResult> | null;
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          const next = await ask(request);
          response = response ? { ...next, usage: addUsage(response.usage, next.usage) } : next;
          check = checkParseResult(next.result);
          if (check.success) break;
        }
        if (!check?.success) throw new ClaudeError("Claude повернув некоректні поля.");
        // Тип льоду, названий у тексті, сильніший за помилку моделі (D304).
        parsed = {
          ...reconcileWarehouse(
            message.text,
            reconcileIceType(message.text, check.data, dictionaries.iceTypes),
          ),
          client: await clientFromText(txDb, message.text, check.data.client),
        };
      } catch (error) {
        if (!(error instanceof ClaudeError)) throw error;
        await tx
          .update(intakeMessages)
          .set({ parseStatus: "failed", parseError: error.message })
          .where(eq(intakeMessages.id, message.id));
        return { status: "failed" as const, reason: error.message };
      }
    }

    // Змінене повідомлення: оновлюємо чернетку, лише поки вона чернетка. Під час розбору її могли
    // підтвердити, а далі не дає блокування: інакше правка мовчки змінила б підтверджене.
    const [existing] = message.orderId
      ? await tx.select().from(orders).where(eq(orders.id, message.orderId)).for("update")
      : [];
    if (message.orderId && !isOpenDraft(existing)) return settleLateEdit(txDb, message, existing);
    if (limited && existing) return keepDraftOnLimit(txDb, author.id, message.id, existing);

    const previous = existing ? await loadPreviousClient(txDb, existing.id) : undefined;
    const context = {
      locationId: message.locationId,
      messageDay,
      dictionaries,
      text: message.text,
    };
    const draft = await buildDraft(txDb, parsed, { ...context, previous });
    const others = existing ? await otherOrdersOf(txDb, message, existing.id) : [];
    const base = (existing?.draftPayload as { parsed?: ParseResult } | null | undefined)?.parsed;
    let edit: ReturnType<typeof patchFromEdit> | null = null;
    if (existing) {
      edit = patchFromEdit({
        // Попередній розбір без тексту: адресу за назвою для нього не шукаємо (див. `botAddressId`).
        before: base
          ? { parsed: base, draft: await buildDraft(txDb, base, { ...context, text: undefined }) }
          : null,
        after: { parsed, draft },
        order: {
          clientId: existing.clientId,
          deliveryMethod: existing.deliveryMethod,
          isPlaceholder: previous?.draftClientId === null,
          botAddressId: (existing.draftPayload as { addressId?: string | null } | null)?.addressId,
          addressId: existing.addressId,
          recipientPhone: existing.recipientPhone,
        },
        others,
      });
      draft.unclear.push(...edit.notes);
    }
    const payload = {
      parsed,
      unclear: draft.unclear,
      isPlaceholder: draft.isPlaceholder,
      // Збережена адреса, яку бот узяв за назвою з тексту (D305).
      addressId: draft.input.addressId ?? null,
      npWarehouse: draft.npWarehouse,
      // Кого повідомлення назвало востаннє: розбір без упізнаного клієнта цього не стирає.
      namedClientId: draft.recognizedClientId ?? previous?.namedClientId ?? null,
    };
    const usage = response?.usage;

    let orderId = message.orderId;
    let number: number | null = null;
    let updated = false;
    if (orderId && existing && edit) {
      try {
        await updateOrder(txDb, author, orderId, edit.patch);
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        await tx
          .update(intakeMessages)
          .set({ parseStatus: "failed", parseError: error.message })
          .where(eq(intakeMessages.id, message.id));
        return { status: "failed" as const, reason: error.message };
      }
      number = existing.number;
      updated = true;
    } else {
      try {
        const created = await createOrder(txDb, author, draft.input);
        orderId = created.id;
        number = created.number;
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        await tx
          .update(intakeMessages)
          .set({ parseStatus: "failed", parseError: error.message })
          .where(eq(intakeMessages.id, message.id));
        return { status: "failed" as const, reason: error.message };
      }
    }

    await withActor(txDb, author.id, (inner) =>
      inner
        .update(orders)
        .set({
          telegramChatId: message.telegramChatId,
          telegramMessageId: message.telegramMessageId,
          draftPayload: payload,
        })
        .where(eq(orders.id, orderId!)),
    );
    // Кілька днів в одному повідомленні: кожен наступний день окремою чернеткою (D159). Змінене
    // повідомлення оновлює лише першу й створює тільки доданий день (D271): коли днів стало більше,
    // ніж замовлень із повідомлення, і такої дати ще не було.
    const extraOrderIds: string[] = [];
    if (!limited) {
      const days = parsed.additional_days ?? [];
      let room = days.length - others.length;
      const taken = new Set(
        updated
          ? [
              edit!.patch.orderDate ?? existing!.orderDate,
              ...others.map((o) => o.orderDate),
              ...(base?.additional_days ?? []).map((d) => d.order_date),
            ]
          : [],
      );
      // Доданий день дістає того самого клієнта, що й перша чернетка (його міг вибрати менеджер).
      const sameClient = updated
        ? {
            draftClientId: draft.isPlaceholder ? null : draft.clientId,
            namedClientId: payload.namedClientId,
          }
        : undefined;
      for (const day of days) {
        if (room <= 0) break;
        if (taken.has(day.order_date)) continue;
        room -= 1;
        const extra = await buildDraft(
          txDb,
          {
            ...parsed,
            order_date: day.order_date,
            kg_sold: day.kg_sold,
            delivery_price: null,
            // Кілограми наступного дня названі одним числом: інші види льоду туди не переносимо.
            extra_ice: [],
            // «Фактично», бокси й товари теж названі один раз: лишаються в першому замовленні.
            kg_to_produce: null,
            box_sales: [],
            extra_products: [],
            unclear: [
              ...parsed.unclear,
              ...(parsed.extra_ice?.length ? [SEVERAL_ICE_DAYS_NOTE] : []),
              ...(parsed.box_sales?.length || parsed.extra_products?.length
                ? [SEVERAL_GOODS_DAYS_NOTE]
                : []),
            ],
          },
          { ...context, previous: sameClient },
        );
        try {
          const createdExtra = await createOrder(txDb, author, extra.input);
          await withActor(txDb, author.id, (inner) =>
            inner
              .update(orders)
              .set({
                telegramChatId: message.telegramChatId,
                telegramMessageId: message.telegramMessageId,
                draftPayload: {
                  parsed,
                  unclear: extra.unclear,
                  isPlaceholder: extra.isPlaceholder,
                  addressId: extra.input.addressId ?? null,
                  npWarehouse: extra.npWarehouse,
                  siblingOf: orderId,
                },
              })
              .where(eq(orders.id, createdExtra.id)),
          );
          extraOrderIds.push(createdExtra.id);
        } catch (error) {
          if (!(error instanceof ValidationError)) throw error;
          // Не вдалось створити додатковий день: перший уже є, решту менеджер додасть сам.
        }
      }
    }
    await tx
      .update(intakeMessages)
      .set({
        parseStatus: "parsed",
        parseResult: payload,
        parseError: null,
        orderId,
        // Повторний розбір (правка повідомлення) коштує окремо: токени й вартість додаються.
        tokensIn: usage
          ? (message.tokensIn ?? 0) +
            usage.inputTokens +
            usage.cacheReadTokens +
            usage.cacheWriteTokens
          : message.tokensIn,
        tokensOut: usage ? (message.tokensOut ?? 0) + usage.outputTokens : message.tokensOut,
        costUsd: usage
          ? (Number(message.costUsd ?? 0) + estimateCostUsd(usage)).toFixed(5)
          : message.costUsd,
      })
      .where(eq(intakeMessages.id, message.id));

    if (limited) return { status: "limit" as const, orderId: orderId!, number, edited: false };
    return {
      status: "drafted" as const,
      orderId: orderId!,
      number,
      draft,
      updated,
      extraOrderIds,
    };
  });
}
