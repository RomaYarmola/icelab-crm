"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { reportError } from "@/server/error-log";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { NpError } from "@/server/np/client";
import { createScanSheets, type ScanSheetView } from "@/server/np/scan-sheets";
import { createShipment } from "@/server/np/shipments";
import { getLocationFilter } from "@/server/location-filter";
import { readOptionalText, readText, runFormAction } from "@/server/form-state";
import { updateOrder } from "@/server/orders";
import { notifyOrderChange } from "@/server/production-signal";
import type { FormState } from "@/utils/formState";

/** Результат створення ТТН для одного замовлення в черзі масового створення. */
export type ShipmentStepResult =
  | { ok: true; orderId: string; shipmentId: string; ttnNumber: string; duplicate: boolean }
  | { ok: false; orderId: string; message: string };

/**
 * Створює ТТН для одного замовлення (D124): екран «ТТН на день» викликає це по черзі, не більше двох
 * замовлень одночасно, тож один запит завжди короткий. Помилка одного замовлення (текст Нової
 * Пошти) повертається як результат і не зупиняє решту. Платник береться з замовлення (D356).
 */
export async function createShipmentStepAction(orderId: string): Promise<ShipmentStepResult> {
  const actor = await requireUser();
  try {
    const result = await createShipment(getDb(), actor, { orderId });
    revalidatePath(`/orders/${orderId}`);
    return {
      ok: true,
      orderId,
      shipmentId: result.id,
      ttnNumber: result.ttnNumber,
      duplicate: result.duplicate,
    };
  } catch (error) {
    if (
      error instanceof NpError ||
      error instanceof ValidationError ||
      error instanceof ForbiddenError
    ) {
      return { ok: false, orderId, message: error.message };
    }
    await reportError({ source: "form_action", error });
    return { ok: false, orderId, message: "Щось пішло не так. Спробуйте ще раз." };
  }
}

/** Результат «Створити реєстр»: нові реєстри й те, що не ввійшло. */
export type ScanSheetsActionResult =
  { ok: true; created: ScanSheetView[]; errors: string[] } | { ok: false; message: string };

/**
 * «Створити реєстр» (D366): усі ТТН дня без реєстру, по реєстру на локацію; локація з вибору в
 * шапці (старший локації лише своя). PDF екран завантажує окремо, за номером реєстру.
 */
export async function createScanSheetsAction(date: string): Promise<ScanSheetsActionResult> {
  const actor = await requireUser();
  try {
    const location = await getLocationFilter();
    const result = await createScanSheets(getDb(), actor, {
      date,
      locationId: location.selectedId ?? undefined,
    });
    revalidatePath("/shipments");
    return { ok: true, ...result };
  } catch (error) {
    if (
      error instanceof NpError ||
      error instanceof ValidationError ||
      error instanceof ForbiddenError
    ) {
      return { ok: false, message: error.message };
    }
    await reportError({ source: "form_action", error });
    return { ok: false, message: "Щось пішло не так. Спробуйте ще раз." };
  }
}

/**
 * «Дані отримувача» з екрана накладних (D321): лише ім'я й телефон одержувача замовлення, тими ж
 * правилами, що й форма замовлення. Без переходу на картку: рядок оновлюється на місці.
 */
export async function saveRecipientAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireUser();
  return runFormAction(
    async () => {
      const id = readText(formData, "id");
      await updateOrder(
        getDb(),
        actor,
        id,
        {
          recipientName: readOptionalText(formData, "recipientName"),
          recipientPhone: readOptionalText(formData, "recipientPhone"),
        },
        { manual: true },
      );
      revalidatePath("/shipments");
      revalidatePath(`/orders/${id}`);
      notifyOrderChange(getDb(), id);
    },
    {
      success: "Дані отримувача збережено.",
      // Після помилки введене лишається в полях.
      values: {
        recipientName: String(formData.get("recipientName") ?? ""),
        recipientPhone: String(formData.get("recipientPhone") ?? ""),
      },
    },
  );
}
