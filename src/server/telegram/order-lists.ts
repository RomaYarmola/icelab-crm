import { and, asc, eq } from "drizzle-orm";
import { orderStatusLabel } from "@/constants/constants";
import { locations } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { formatMoney } from "@/utils/formatNumber";
import { addDays, formatIsoDate, todayIso } from "@/utils/isoDate";
import { kopecksToUah } from "../cash-rules";
import { loadCashSummary } from "../cash-settlement";
import { loadClientPhones } from "../client-phones";
import { isLocationBound, type UserRole } from "../permissions";
import type { SendMessageParams } from "./client";
import { BOT_MENU, type BotDay, type ListScope } from "./menu";
import {
  collectDayOrders,
  type DayOrder,
  dayOrderText,
  draftsLine,
  totalText,
} from "./tomorrow-list";

/**
 * Списки замовлень дня за кнопкою в особистому чаті (D401): усі або лише власна доставка. Для
 * самовивозу й власної доставки з телефоном і готівкою, яку ще треба взяти (водій на виробництві може
 * сам віддати самовивіз), для Нової Пошти без них (D407), на сьогодні ще й зі статусами. Дані
 * беремо з бази в мить натискання. Старший локації, виробництво й водій бачать свою локацію, решта
 * всі, кожне місто окремим повідомленням.
 */

/** Межа Telegram 4096 символів; лишаємо запас. */
const MAX_TEXT = 4000;

const TITLES: Record<ListScope, string> = { all: "Замовлення", deliveries: "Доставки" };
const EMPTY: Record<ListScope, string> = {
  all: "Підтверджених замовлень немає.",
  deliveries: "Доставок немає.",
};
const DAYS: Record<BotDay, string> = { today: "сьогодні", tomorrow: "завтра" };

const isDone = (status: DayOrder["status"]) =>
  status === "shipped" || status === "paid" || status === "closed";

const statusIcon = (status: DayOrder["status"]) =>
  isDone(status) ? "✅" : status === "packed" ? "📦" : "⏳";

export type ListOrder = DayOrder & {
  phone: string | null;
  /** Телефон із контактів клієнта, бо в замовленні його немає. */
  isClientPhone: boolean;
  /** Скільки готівки ще не прийнято, гривні; 0, коли брати нічого. */
  cashDue: number;
};

/** Додає до замовлень телефон і залишок готівки. */
async function withDetails(db: AnyPgDatabase, rows: DayOrder[]): Promise<ListOrder[]> {
  const phones = await loadClientPhones(
    db,
    rows.filter((row) => meetsClient(row) && !row.recipientPhone).map((row) => row.clientId),
  );
  const result: ListOrder[] = [];
  for (const row of rows) {
    const clientPhone = row.recipientPhone ? null : (phones.get(row.clientId)?.phone ?? null);
    let cashDue = 0;
    if (row.paymentKind === "cash" && meetsClient(row)) {
      const summary = await loadCashSummary(db, row);
      if (!summary.paid && summary.remaining > 0) cashDue = Number(kopecksToUah(summary.remaining));
    }
    result.push({
      ...row,
      phone: row.recipientPhone || clientPhone,
      isClientPhone: clientPhone !== null,
      cashDue,
    });
  }
  return result;
}

/** Клієнта зустрічаємо самі: для Нової Пошти ні телефон, ні гроші в списку не потрібні (D407). */
const meetsClient = (row: DayOrder) =>
  row.deliveryMethod === "pickup" || row.deliveryMethod === "our_delivery";

/** «готівка: взяти 875 ₴»; сума лише коли готівку ще треба прийняти, інша оплата без рядка (D407). */
function cashText(row: ListOrder): string | null {
  if (row.paymentKind !== "cash" || Number(row.total) <= 0) return null;
  if (row.cashDue === 0) return "готівка: уже внесено";
  return `готівка: ${isDone(row.status) ? "ще не внесено" : "взяти"} ${formatMoney(row.cashDue)}`;
}

/** Другий рядок замовлення: телефон і готівка. `null`, коли показувати нічого. */
function detailsText(row: ListOrder): string | null {
  if (!meetsClient(row)) return null;
  const phone = row.phone
    ? `📞 ${row.phone}${row.isClientPhone ? " (контакт клієнта)" : ""}`
    : "📞 не вказано";
  const cash = cashText(row);
  return cash ? `${phone} · 💵 ${cash}` : phone;
}

/** Список: замовлення одним чи двома рядками, між ними порожній. На сьогодні першим стоїть статус. */
export function formatOrderList(
  day: BotDay,
  scope: ListScope,
  date: string,
  city: string,
  data: { rows: ListOrder[]; drafts: number },
): string {
  const blocks = [`${TITLES[scope]} на ${DAYS[day]}, ${formatIsoDate(date)}, ${city}`];
  if (data.rows.length === 0) blocks.push(EMPTY[scope]);
  data.rows.forEach((row, index) => {
    // «Оплачено» й «Закрито» про гроші; тут важливо, що замовлення вже в клієнта чи в дорозі.
    const status = orderStatusLabel(
      isDone(row.status) ? "shipped" : row.status,
      row.deliveryMethod,
    );
    blocks.push(
      [
        `${index + 1}. ${day === "today" ? `${statusIcon(row.status)} ${status} · ` : ""}${dayOrderText(row)}`,
        detailsText(row),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  });
  const summary: string[] = [];
  if (data.rows.length > 0) {
    summary.push(totalText(data));
    if (day === "today") {
      const done = data.rows.filter((row) => isDone(row.status)).length;
      summary.push(`Виконано: ${done} з ${data.rows.length}.`);
    }
  }
  summary.push(...draftsLine(data));
  if (summary.length > 0) blocks.push(summary.join("\n"));
  return blocks.join("\n\n");
}

/** Ділить довгий список між замовленнями, щоб Telegram його прийняв. */
export function splitText(text: string, max: number = MAX_TEXT): string[] {
  const parts: string[] = [];
  let current = "";
  for (const block of text.split("\n\n")) {
    const next = current === "" ? block : `${current}\n\n${block}`;
    if (next.length > max && current !== "") {
      parts.push(current);
      current = block;
    } else {
      current = next;
    }
  }
  if (current !== "") parts.push(current);
  return parts;
}

type Viewer = { role: UserRole; locationId: string | null };

/** Локації, замовлення яких бачить людина. */
async function visibleLocations(db: AnyPgDatabase, viewer: Viewer) {
  const ownOnly = isLocationBound(viewer.role);
  if (ownOnly && !viewer.locationId) return [];
  return db
    .select({ id: locations.id, name: locations.name })
    .from(locations)
    .where(
      and(eq(locations.isActive, true), ownOnly ? eq(locations.id, viewer.locationId!) : undefined),
    )
    .orderBy(asc(locations.name));
}

export async function sendOrderLists(
  db: AnyPgDatabase,
  viewer: Viewer,
  request: { chatId: number; day: BotDay; scope: ListScope },
  send: (params: SendMessageParams) => Promise<unknown>,
  now: Date = new Date(),
): Promise<void> {
  const { chatId, day, scope } = request;
  const date = day === "today" ? todayIso(now) : addDays(todayIso(now), 1);
  const places = await visibleLocations(db, viewer);
  if (places.length === 0) {
    await send({
      chatId,
      text: "Вашу локацію не вказано в CRM. Зверніться до власника.",
      menu: BOT_MENU,
    });
    return;
  }
  for (const place of places) {
    const data = await collectDayOrders(
      db,
      place.id,
      date,
      scope === "deliveries" ? "our_delivery" : undefined,
    );
    const rows = await withDetails(db, data.rows);
    const text = formatOrderList(day, scope, date, place.name, { ...data, rows });
    for (const part of splitText(text)) await send({ chatId, text: part, menu: BOT_MENU });
  }
}
