/** Підписи Нової Пошти (B10): статуси накладної й платник. Без залежностей: потрібні й екранам. */

export const SHIPMENT_STATUS_LABELS = {
  draft: "Чернетка",
  created: "Створена",
  sent: "Відправлена",
  arrived: "У відділенні",
  received: "Отримана",
  returning: "Повертається",
  returned: "Повернена",
  refused: "Відмова одержувача",
  error: "Помилка",
} as const;

export type ShipmentStatus = keyof typeof SHIPMENT_STATUS_LABELS;

export const NP_PAYER_LABELS = {
  Sender: "Відправник",
  Recipient: "Одержувач",
  ThirdPerson: "Третя особа",
} as const;

/** Скільки викликів Нової Пошти й коли очищаємо журнал викликів: 90 днів (ТЗ §8.7). */
export const INTEGRATION_LOG_RETENTION_DAYS = 90;

/** Статуси замовлень, для яких створюють і передають ТТН: екран «Накладні» й реєстри беруть ті самі. */
export const SHIPMENT_ORDER_STATUSES = [
  "confirmed",
  "in_production",
  "packed",
  "shipped",
  "paid",
  "closed",
] as const;

/** Замовлення змінили після створення ТТН (D425): `changes` це «адреса», «отримувач» тощо. */
export const ttnChangesText = (changes: string[]): string =>
  `Після створення ТТН у замовленні змінили: ${changes.join(", ")}. Видаліть ТТН і створіть нову.`;
