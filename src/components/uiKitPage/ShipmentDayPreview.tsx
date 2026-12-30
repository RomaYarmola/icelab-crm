import ShipmentDayContent from "../shipmentsPage/ShipmentDayContent";
import type { ShipmentDayActions } from "../shipmentsPage/shipmentTypes";
import type { ShipmentDayRow } from "@/server/np/shipment-day";

const row = (i: number, overrides: Partial<ShipmentDayRow> = {}): ShipmentDayRow => ({
  orderId: `o${i}`,
  number: 3400 + i,
  clientId: `c${i}`,
  clientName: ["Кафе «Вогник»", "ФОП Іваненко", "Бар «Лід»", "ТОВ «Айс»", "Івент-агенція «Дим»"][
    i % 5
  ]!,
  locationName: "Київ",
  status: "confirmed",
  recipient: "Коваль Олена, +380501234567",
  recipientName: "Коваль Олена",
  recipientPhone: "+380501234567",
  needsPhone: false,
  addressText: "Київ, відділення № 5",
  weightKg: 36,
  weightLimited: false,
  ttnChanges: [],
  seats: 2,
  payer: "Recipient",
  blockers: [],
  needsAddress: false,
  shipment: null,
  selectable: true,
  ...overrides,
});

const ROWS: ShipmentDayRow[] = [
  row(0),
  row(1),
  row(2),
  row(3, {
    selectable: false,
    needsAddress: true,
    addressText: "Березівка, відділення № 3",
    blockers: [
      "Адреса потребує уточнення: підберіть місто й відділення в довіднику.",
      "Вкажіть телефон одержувача у форматі +380.",
    ],
    recipient: "Коваль Олена",
    recipientPhone: null,
    needsPhone: true,
  }),
  // Кілька з ТТН: видно вибір стікерів для друку (D455).
  ...[4, 5, 6].map((i) =>
    row(i, {
      selectable: false,
      status: "packed",
      shipment: {
        id: `s${i}`,
        status: "created",
        statusLabel: "Створена",
        ttnNumber: `2045000000000${i}`,
        errorText: null,
        scanSheetNumber: null,
        readyForScanSheet: true,
      },
    }),
  ),
];

/** «ТТН на день» з вигаданими даними для каталогу `/ui-kit`. */
export default function ShipmentDayPreview({ createStep, saveRecipient }: ShipmentDayActions) {
  return (
    <ShipmentDayContent
      day={{ date: "2026-11-17", rows: ROWS }}
      today="2026-11-17"
      actions={{ createStep, saveRecipient }}
    />
  );
}
