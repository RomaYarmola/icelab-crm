"use client";

import { useActionState } from "react";
import type { ShipmentDayRow } from "@/server/np/shipment-day";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

/**
 * Вікно «Дані отримувача» з екрана накладних (D321): ім'я й телефон одержувача замовлення. Адресу
 * підбирають на картці клієнта («Підібрати адресу»).
 */
export default function RecipientForm({
  action,
  row,
}: {
  action: FormAction;
  row: ShipmentDayRow;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="id" value={row.orderId} />
      <CustomizedInput
        name="recipientName"
        label="Отримувач"
        autoComplete="off"
        defaultValue={state.values?.recipientName ?? row.recipientName ?? ""}
      />
      <CustomizedInput
        name="recipientPhone"
        label="Телефон отримувача"
        inputMode="tel"
        autoComplete="off"
        required
        placeholder="+380 __ ___ __ __"
        defaultValue={state.values?.recipientPhone ?? row.recipientPhone ?? ""}
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти
      </MainButton>
    </Form>
  );
}
