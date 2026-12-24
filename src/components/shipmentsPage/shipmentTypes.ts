import type { ScanSheetsActionResult, ShipmentStepResult } from "@/app/(app)/shipments/actions";
import type { FormAction } from "../clientsPage/clientActions";

/** Дії екрана «ТТН на день»: екран отримує їх готовими (у каталозі `/ui-kit` це заглушка). */
export interface ShipmentDayActions {
  createStep: (orderId: string) => Promise<ShipmentStepResult>;
  /** «Дані отримувача» вікном; у каталозі `/ui-kit` немає, кнопку не показуємо. */
  saveRecipient?: FormAction;
  /** «Видалити ТТН» у меню рядка (D393); у каталозі `/ui-kit` немає, пункту не показуємо. */
  removeShipment?: FormAction;
  /** «Створити реєстр» з ТТН дня (D366); у каталозі `/ui-kit` немає, кнопку не показуємо. */
  createScanSheets?: (date: string) => Promise<ScanSheetsActionResult>;
}
