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

/** Хто платить за доставку у вікні «Створити N ТТН» (D440): один на всіх або «різні». */
export const payersText = (payers: (keyof typeof NP_PAYER_LABELS)[]): string => {
  const unique = [...new Set(payers)];
  if (unique.length > 1) return "платники доставки різні";
  return unique[0] ? `платник доставки: ${NP_PAYER_LABELS[unique[0]].toLowerCase()}` : "";
};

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
