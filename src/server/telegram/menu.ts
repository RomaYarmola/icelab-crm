/**
 * Постійні кнопки під полем вводу й команди бота, однакові для всіх ролей (D395, D401). Перший ряд:
 * доставки (тим, хто возить, картками з діями, решті списком). Далі всі замовлення дня.
 */

export type BotDay = "today" | "tomorrow";
/** Який список просять: лише власна доставка чи всі замовлення. */
export type ListScope = "deliveries" | "all";

export const TODAY_BUTTON = "🚚 Сьогодні";
export const TOMORROW_BUTTON = "📅 Завтра";
export const ALL_TODAY_BUTTON = "📋 Всі замовлення на сьогодні";
export const ALL_TOMORROW_BUTTON = "📋 Всі замовлення на завтра";

/** Списки окремими рядами: довгий підпис у пів екрана обрізається. */
export const BOT_MENU = [
  [TODAY_BUTTON, TOMORROW_BUTTON],
  [ALL_TODAY_BUTTON],
  [ALL_TOMORROW_BUTTON],
];

export const BOT_COMMANDS = [
  { command: "today", description: "Доставки на сьогодні" },
  { command: "tomorrow", description: "Доставки на завтра" },
  { command: "orders_today", description: "Всі замовлення на сьогодні" },
  { command: "orders_tomorrow", description: "Всі замовлення на завтра" },
];

/** Що роблять кнопки внизу, словами для привітання. */
export const MENU_HINT =
  "Оберіть кнопку внизу: доставки або всі замовлення, на сьогодні чи на завтра.";

export const commandOf = (text: string) => /^\/(\w+)(?:@\w+)?/.exec(text)?.[1]?.toLowerCase();

/** Який день доставок просить повідомлення: кнопкою, командою чи старим текстом «Мої доставки». */
export function deliveryDayOf(text: string): BotDay | null {
  const command = commandOf(text);
  if (command === "today" || text === TODAY_BUTTON || text === "Мої доставки") return "today";
  if (command === "tomorrow" || text === TOMORROW_BUTTON) return "tomorrow";
  return null;
}

/** Який день списку всіх замовлень просить повідомлення. */
export function orderListDayOf(text: string): BotDay | null {
  const command = commandOf(text);
  if (command === "orders_today" || text === ALL_TODAY_BUTTON) return "today";
  if (command === "orders_tomorrow" || text === ALL_TOMORROW_BUTTON) return "tomorrow";
  return null;
}
