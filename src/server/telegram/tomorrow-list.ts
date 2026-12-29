import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { clientAddresses, clients, locations, orders, settings } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import type { OrderDeliveryMethod, OrderStatus } from "@/constants/constants";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import { formatIsoDate } from "@/utils/isoDate";
import { kyivDay } from "../intake/prompt";
import { getTelegramToken, sendMessage } from "./client";
import { claimDay } from "./day-claim";
import { reportError } from "../error-log";
import { splitText } from "./split-text";
import { getTelegramSettings } from "./settings";
import { withoutMethodName } from "@/utils/delivery";
import { describePlaceText } from "../production-rules";

/**
 * Список замовлень на завтра для Києва (B11, D160): щодня о 18:00 за київським часом у топік «Київ»
 * групи; Київ обговорює його в групі, раніше таблицю надсилали вручну. Адреса розкладу викликається
 * часто, а надсилання відбувається один раз на день і не раніше часу `report.tomorrow_list_time`.
 */

const TIME_KEY = "report.tomorrow_list_time";
const STATE_KEY = "tomorrow_list";
export const DEFAULT_TOMORROW_LIST_TIME = "18:00";

export async function getTomorrowListTime(db: AnyPgDatabase): Promise<string> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, TIME_KEY));
  const value = typeof row?.value === "string" ? row.value.trim() : "";
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : DEFAULT_TOMORROW_LIST_TIME;
}

const kyivTime = (now: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);

/** Наступний день за київським календарем. */
export function nextKyivDay(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export type DayOrder = {
  id: string;
  clientId: string;
  recipientPhone: string | null;
  total: string;
  paymentKind: "cash" | "fop" | "company" | "unknown" | null;
  status: OrderStatus;
  clientName: string;
  kg: number;
  timeWindow: string | null;
  deliveryMethod: keyof typeof DELIVERY_METHOD_LABELS;
  npDeliveryKind?: "warehouse" | "courier" | null;
  deliveryText: string | null;
  /** Збережена адреса клієнта, вибрана в замовленні: для Нової Пошти й власної доставки головніша за текст (D300). */
  address?: {
    cityText: string | null;
    addressText: string | null;
    npWarehouseNumber: string | null;
  } | null;
};

export type DayOrders = { rows: DayOrder[]; drafts: number };

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Замовлення Києва на день для списку о 18:00. */
export async function collectTomorrow(db: AnyPgDatabase, day: string): Promise<DayOrders> {
  const [kyiv] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(eq(locations.code, "kyiv"));
  return kyiv ? collectDayOrders(db, kyiv.id, day) : { rows: [], drafts: 0 };
}

/** Підтверджені й далі замовлення локації на день (за часом), плюс кількість чернеток. */
export async function collectDayOrders(
  db: AnyPgDatabase,
  locationId: string,
  day: string,
  method?: OrderDeliveryMethod,
): Promise<DayOrders> {
  const base = and(
    eq(orders.locationId, locationId),
    method ? eq(orders.deliveryMethod, method) : undefined,
    eq(orders.orderDate, day),
    isNull(orders.deletedAt),
  );
  const rows = await db
    .select({
      id: orders.id,
      clientId: clients.id,
      recipientPhone: orders.recipientPhone,
      total: orders.total,
      paymentKind: orders.paymentKind,
      status: orders.status,
      clientName: clients.name,
      kg: orders.kgSold,
      timeWindow: orders.timeWindow,
      deliveryMethod: orders.deliveryMethod,
      npDeliveryKind: orders.npDeliveryKind,
      deliveryText: orders.deliveryText,
      addressCity: clientAddresses.cityText,
      addressText: clientAddresses.addressText,
      addressWarehouse: clientAddresses.npWarehouseNumber,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .leftJoin(clientAddresses, eq(clientAddresses.id, orders.addressId))
    .where(and(base, sql`${orders.status} not in ('draft', 'cancelled')`))
    .orderBy(sql`${orders.timeWindow} asc nulls last`, asc(clients.name));
  const [draftRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(base, eq(orders.status, "draft")));
  return {
    rows: rows.map(({ addressCity, addressText, addressWarehouse, ...row }) => ({
      ...row,
      kg: num(row.kg),
      address:
        addressCity === null && addressText === null && addressWarehouse === null
          ? null
          : { cityText: addressCity, addressText, npWarehouseNumber: addressWarehouse },
    })),
    drafts: draftRow?.n ?? 0,
  };
}

const NP_DELIVERY_KIND_SHORT = { warehouse: "відділення", courier: "кур'єр" } as const;

const fmt = (value: number) => value.toLocaleString("uk-UA", { maximumFractionDigits: 2 });

/** Одне замовлення рядком: клієнт, кг, час, а для доставки ще адреса чи район. */
export function dayOrderText(row: DayOrder): string {
  const where =
    row.deliveryMethod === "pickup"
      ? "самовивіз"
      : [
          row.deliveryMethod === "np" && row.npDeliveryKind
            ? `${DELIVERY_METHOD_LABELS.np} (${NP_DELIVERY_KIND_SHORT[row.npDeliveryKind]})`
            : DELIVERY_METHOD_LABELS[row.deliveryMethod],
          withoutMethodName(
            DELIVERY_METHOD_LABELS[row.deliveryMethod],
            describePlaceText({
              deliveryMethod: row.deliveryMethod,
              deliveryText: row.deliveryText,
              address: row.address ?? null,
            }),
          ),
        ]
          .filter(Boolean)
          .join(", ");
  // Перенос рядка в імені чи адресі не повинен розривати рядок списку.
  return [row.clientName, `${fmt(row.kg)} кг`, row.timeWindow, where]
    .filter(Boolean)
    .join(" · ")
    .replace(/\s*\n\s*/g, " ");
}

export function totalText(data: DayOrders): string {
  const total = data.rows.reduce((sum, row) => sum + row.kg, 0);
  return `Разом: ${data.rows.length} замовл., ${fmt(total)} кг.`;
}

/** Рядок про чернетки; порожньо, коли їх немає. */
export const draftsLine = (data: DayOrders): string[] =>
  data.drafts > 0 ? [`Чекають підтвердження: ${data.drafts}.`] : [];

/** Текст списку на завтра для групи: без сум і телефонів, бо група бачить його вся. */
export function formatTomorrowList(day: string, data: DayOrders): string {
  const lines = [`Замовлення на завтра, ${formatIsoDate(day)}, Київ`, ""];
  if (data.rows.length === 0) {
    lines.push("Підтверджених замовлень поки немає.");
  } else {
    lines.push(...data.rows.map((row, index) => `${index + 1}. ${dayOrderText(row)}`));
    lines.push("", totalText(data));
  }
  lines.push(...draftsLine(data));
  return lines.join("\n");
}

export type TomorrowListResult =
  | { sent: true; day: string }
  | { sent: false; reason: "not_yet" | "already" | "no_topic" | "no_token" | "failed" };

export type TomorrowListDeps = {
  now?: Date;
  send?: (chatId: number, threadId: number, text: string) => Promise<unknown>;
};

export async function runTomorrowList(
  db: AnyPgDatabase,
  deps: TomorrowListDeps = {},
): Promise<TomorrowListResult> {
  const now = deps.now ?? new Date();
  if (kyivTime(now) < (await getTomorrowListTime(db))) return { sent: false, reason: "not_yet" };

  const { groupChatId, topicKyiv } = await getTelegramSettings(db);
  if (!groupChatId || !topicKyiv) return { sent: false, reason: "no_topic" };
  const send =
    deps.send ??
    (getTelegramToken()
      ? (chatId: number, threadId: number, text: string) =>
          sendMessage(db, { chatId, threadId, text })
      : null);
  if (!send) return { sent: false, reason: "no_token" };

  const today = kyivDay(now);
  const claim = await claimDay(db, STATE_KEY, now, today);
  if (!claim) return { sent: false, reason: "already" };

  let sentParts = 0;
  try {
    const day = nextKyivDay(today);
    const text = formatTomorrowList(day, await collectTomorrow(db, day));
    for (const part of splitText(text)) {
      await send(groupChatId, topicKyiv, part);
      sentParts += 1;
    }
    return { sent: true, day };
  } catch (error) {
    await reportError({ source: "route", error });
    // Початок уже в групі: повтор надіслав би його вдруге.
    if (sentParts === 0) await claim.release();
    return { sent: false, reason: "failed" };
  }
}
