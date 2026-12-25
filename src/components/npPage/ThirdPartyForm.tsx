"use client";

import { useActionState, useState, useTransition } from "react";
import type { NpOption } from "@/server/np/settings";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import MainButton from "../shared/buttons/MainButton";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import type { NpActions } from "./npTypes";

interface ThirdPartyFormProps {
  locationId: string;
  currentName: string | null;
  actions: Pick<NpActions, "loadThirdParties" | "saveThirdParty">;
}

/**
 * Третя особа локації (D400): компанія, яка платить Новій Пошті замість відправника й одержувача.
 * Обираємо лише з того, що дозволяє кабінет; порожній список означає, що послугу ще не ввімкнено.
 */
export default function ThirdPartyForm({ locationId, currentName, actions }: ThirdPartyFormProps) {
  const [state, formAction, isSaving] = useActionState(actions.saveThirdParty, INITIAL_FORM_STATE);
  const [isLoading, startLoading] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<NpOption[] | null>(null);
  const [ref, setRef] = useState("");

  function load() {
    setError(null);
    startLoading(async () => {
      const result = await actions.loadThirdParties();
      if (result.ok) setOptions(result.data);
      else setError(result.message);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Text variant="muted">
        {currentName
          ? `Зараз платить: ${currentName}.`
          : "Компанія, яка платить за доставку замість відправника й одержувача."}
      </Text>
      {error ? <Notification variant="error">{error}</Notification> : null}
      {options === null ? (
        <MainButton
          variant="outline"
          onClick={load}
          isLoading={isLoading}
          loadingText="Завантажуємо…"
        >
          Завантажити компанії з Нової Пошти
        </MainButton>
      ) : options.length === 0 ? (
        <Notification variant="warning" title="У кабінеті немає жодної третьої особи">
          Попросіть менеджера Нової Пошти ввімкнути для вашого договору оплату третьою особою й
          додати компанію-платника. Після цього вона з’явиться тут.
        </Notification>
      ) : null}
      {options?.length || currentName ? (
        <Form action={formAction}>
          <input type="hidden" name="locationId" value={locationId} />
          <input
            type="hidden"
            name="thirdPartyName"
            value={options?.find((option) => option.ref === ref)?.name ?? ""}
          />
          {options?.length ? (
            <CustomizedSelect
              name="thirdPartyRef"
              label="Хто платить"
              options={[
                { value: "", label: currentName ? "Без третьої особи" : "Оберіть" },
                ...options.map((option) => ({ value: option.ref, label: option.name })),
              ]}
              value={ref}
              onChange={(event) => setRef(event.target.value)}
              required={!currentName}
            />
          ) : (
            <input type="hidden" name="thirdPartyRef" value="" />
          )}
          <FormMessage state={state} />
          <MainButton
            type="submit"
            variant={ref ? "fill" : "outline"}
            isLoading={isSaving}
            loadingText="Зберігаємо…"
            disabled={!ref && !currentName}
          >
            {ref || !currentName ? "Зберегти третю особу" : "Прибрати третю особу"}
          </MainButton>
        </Form>
      ) : null}
    </div>
  );
}
