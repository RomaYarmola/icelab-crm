"use client";

import { useActionState, useState } from "react";
import type { PlanFact } from "@/server/sales-plan";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import SegmentedControl from "../shared/chips/SegmentedControl";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";
import { MONTH_NAMES } from "./planFactFormat";

type Plans = NonNullable<PlanFact["plans"]>;

function LocationPlanForm({
  action,
  year,
  plan,
}: {
  action: FormAction;
  year: number;
  plan: Plans[number];
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="locationId" value={plan.locationId} />
      <div className="grid gap-3 sm:grid-cols-3">
        {MONTH_NAMES.map((name, index) => (
          <CustomizedInput
            key={name}
            name={`kg${index}`}
            label={name}
            unit="кг"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={state.values?.[`kg${index}`] ?? plan.kg[index]?.toString() ?? ""}
          />
        ))}
      </div>
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти план
      </MainButton>
    </Form>
  );
}

/**
 * Вікно «План продажів» (D322): власник вносить кг на кожен місяць року для кожної локації.
 * Порожнє поле означає «плану немає»; зміни видно в журналі змін.
 */
export default function SalesPlanForm({
  action,
  year,
  plans,
}: {
  action: FormAction;
  year: number;
  plans: Plans;
}) {
  const [selected, setSelected] = useState(plans[0]?.locationId ?? "");
  const current = plans.find((plan) => plan.locationId === selected) ?? plans[0];
  if (!current) return <Text variant="muted">Немає активних локацій.</Text>;
  return (
    <div className="flex flex-col gap-3">
      {plans.length > 1 ? (
        <SegmentedControl
          label="Локація"
          options={plans.map((plan) => ({ value: plan.locationId, label: plan.name }))}
          value={current.locationId}
          onChange={setSelected}
          className="self-start"
        />
      ) : null}
      <Text variant="muted">Порожнє поле: плану на місяць немає.</Text>
      <LocationPlanForm
        key={`${year}:${current.locationId}`}
        action={action}
        year={year}
        plan={current}
      />
    </div>
  );
}
