"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";

export type BoxStatusChange = "lose" | "find" | "retire";

const COPY: Record<
  BoxStatusChange,
  { summary: string; warning: string; submit: string; pending: string; noteLabel: string }
> = {
  lose: {
    summary: "Позначити втраченим",
    warning:
      "Бокс перестане числитись боргом клієнта. Якщо він знайдеться, його повертають на склад кнопкою «Знайдено».",
    submit: "Так, бокс втрачено",
    pending: "Зберігаємо…",
    noteLabel: "Примітка (необов'язково)",
  },
  find: {
    summary: "Знайдено",
    warning: "Бокс повернеться на склад своєї локації й знову буде доступний для видачі.",
    submit: "Так, бокс знайдено",
    pending: "Зберігаємо…",
    noteLabel: "Примітка (необов'язково)",
  },
  retire: {
    summary: "Списати",
    warning:
      "Списання не можна скасувати: бокс більше не повернеться в роботу й не з'явиться на складі.",
    submit: "Так, списати назавжди",
    pending: "Списуємо…",
    noteLabel: "Причина (необов'язково)",
  },
};

interface BoxStatusFormProps {
  action: FormAction;
  code: string;
  change: BoxStatusChange;
}

/** Дія з боксом у два кроки: розкрити, прочитати наслідок, підтвердити (ТЗ 5.2, D106). */
export default function BoxStatusForm({ action, code, change }: BoxStatusFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const copy = COPY[change];
  return (
    <Disclosure summary={copy.summary}>
      <Form action={formAction}>
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="boxAction" value={change} />
        <Text variant="muted">{copy.warning}</Text>
        <CustomizedInput
          name="note"
          label={copy.noteLabel}
          autoComplete="off"
          defaultValue={state.status === "error" ? (state.values?.note ?? "") : ""}
        />
        <FormMessage state={state} />
        <MainButton
          type="submit"
          variant="outline"
          isLoading={isPending}
          loadingText={copy.pending}
        >
          {copy.submit}
        </MainButton>
      </Form>
    </Disclosure>
  );
}
