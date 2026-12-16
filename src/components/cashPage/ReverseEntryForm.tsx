"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import ModalButton from "../shared/modal/ModalButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface ReverseEntryFormProps {
  entryId: string;
  action: FormAction;
}

/**
 * Сторно помилкового запису (D69): лише власник і лише з причиною. Запис не видаляється: він
 * лишається в журналі, позначений скасованим, і в підсумках не рахується.
 */
export default function ReverseEntryForm({ entryId, action }: ReverseEntryFormProps) {
  return (
    <ModalButton
      label="Сторно"
      title="Сторно запису готівки"
      buttonVariant="danger"
      buttonSize="sm"
      className="self-start"
    >
      <ReverseForm entryId={entryId} action={action} />
    </ModalButton>
  );
}

/** Форма у вікні: стан живе всередині, тож кожне відкриття починається з чистої форми (D320). */
function ReverseForm({ entryId, action }: ReverseEntryFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);

  return (
    <Form action={formAction}>
      <input type="hidden" name="entryId" value={entryId} />
      <CustomizedInput
        name="reason"
        label="Причина сторно"
        as="textarea"
        defaultValue={state.values?.reason ?? ""}
        required
      />
      <FormMessage state={state} />
      <MainButton type="submit" variant="outline" isLoading={isPending} loadingText="Зберігаємо…">
        Сторнувати запис
      </MainButton>
    </Form>
  );
}
