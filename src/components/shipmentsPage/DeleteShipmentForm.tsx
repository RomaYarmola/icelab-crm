"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";

/**
 * Вікно «Видалити ТТН» з меню «⋯» у «Накладних» (D393): та сама дія, що й на картці замовлення.
 * Якщо Нова Пошта відмовила (посилку вже передали), її текст лишається у вікні.
 */
export default function DeleteShipmentForm({
  action,
  orderId,
}: {
  action: FormAction;
  orderId: string;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="id" value={orderId} />
      <Text variant="muted">
        Накладна видалиться в Новій Пошті й у CRM. Замовлення лишиться у списку без ТТН, нову можна
        створити будь-коли. Якщо відправляти не будете, перенесіть дату замовлення або скасуйте
        його.
      </Text>
      <FormMessage state={state} />
      <MainButton type="submit" variant="danger" isLoading={isPending} loadingText="Видаляємо…">
        Видалити ТТН
      </MainButton>
    </Form>
  );
}
