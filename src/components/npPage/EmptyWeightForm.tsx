"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import BoxIcon from "../shared/icons/BoxIcon";
import TickIcon from "../shared/icons/TickIcon";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface EmptyWeightFormProps {
  action: FormAction;
  /** Типи боксів і поточна вага, кг, або `null`. */
  boxTypes: { id: string; name: string; emptyWeightKg: string | null }[];
}

/**
 * Вага порожніх боксів (D127): додається до ваги посилки в накладній. Усі типи однією формою й
 * однією кнопкою «Зберегти вагу» під списком (D351), як у прототипі.
 */
export default function EmptyWeightForm({ action, boxTypes }: EmptyWeightFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction} className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-grey-border">
        {boxTypes.map((type) => {
          const current = type.emptyWeightKg === null ? "" : String(Number(type.emptyWeightKg));
          return (
            <li key={type.id} className="flex items-center gap-3 py-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ice text-blue">
                <BoxIcon className="size-4" />
              </span>
              <span className="min-w-0 flex-1 font-semibold break-words text-navy">
                {type.name}
              </span>
              <div className="w-28 shrink-0">
                <CustomizedInput
                  name={`weightKg:${type.id}`}
                  label={`Вага порожнього бокса «${type.name}»`}
                  isLabelHidden
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="1,5"
                  unit="кг"
                  defaultValue={
                    state.status === "error" ? (state.values?.[type.id] ?? current) : current
                  }
                />
              </div>
            </li>
          );
        })}
      </ul>
      <div>
        <MainButton
          type="submit"
          size="sm"
          fullWidth={false}
          isLoading={isPending}
          loadingText="Зберігаємо…"
          icon={<TickIcon className="size-4" />}
        >
          Зберегти вагу
        </MainButton>
      </div>
      <FormMessage state={state} />
    </Form>
  );
}
