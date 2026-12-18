"use client";

import { useActionState } from "react";
import type { OrderDepositView } from "@/server/order-views";
import { formatMoney } from "@/utils/formatNumber";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { formatIsoDate } from "@/utils/isoDate";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import Card from "../shared/cards/Card";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface OrderDepositProps {
  orderId: string;
  deposit: OrderDepositView;
  /** Власник і менеджер позначають, чим закінчилась застава; `null` — лише перегляд. */
  action: FormAction | null;
}

const OUTCOME_TEXT = {
  returned: "Заставу повернено клієнту",
  kept: "Бокс не повернули: застава лишилась нам як ціна бокса",
} as const;

/**
 * Застава за орендовані бокси (D365): сума, чи вона ще в нас, і позначки «Заставу повернено» та
 * «Бокс не повернули». Хибну позначку можна скасувати.
 */
export default function OrderDeposit({ orderId, deposit, action }: OrderDepositProps) {
  const [state, formAction, isPending] = useActionState(
    action ?? (async () => INITIAL_FORM_STATE),
    INITIAL_FORM_STATE,
  );
  const amount = formatMoney(Number(deposit.amount));
  return (
    <section aria-labelledby="order-deposit" className="flex flex-col gap-3">
      <SectionTitle id="order-deposit">Застава</SectionTitle>
      <Card className="flex flex-col gap-1">
        <Text variant="lead" className="font-bold">
          {amount}
        </Text>
        <Text variant="muted">
          {deposit.outcome
            ? `${OUTCOME_TEXT[deposit.outcome]}${deposit.settledOn ? `, ${formatIsoDate(deposit.settledOn)}` : ""}.`
            : "Застава в нас, доки клієнт не поверне бокси. У виручку не йде."}
        </Text>
        {deposit.note ? <Text variant="muted">{deposit.note}</Text> : null}
      </Card>
      {action ? (
        <Disclosure
          key={deposit.outcome ?? "open"}
          summary={deposit.outcome ? "Скасувати позначку застави" : "Закрити заставу"}
        >
          <Form action={formAction}>
            <input type="hidden" name="id" value={orderId} />
            {deposit.outcome ? (
              <>
                <Text variant="muted">
                  Застава знову рахуватиметься як така, що в нас, і її можна буде позначити заново.
                </Text>
                <input type="hidden" name="outcome" value="" />
                <FormMessage state={state} />
                <MainButton
                  type="submit"
                  variant="outline"
                  isLoading={isPending}
                  loadingText="Скасовуємо…"
                >
                  Скасувати позначку
                </MainButton>
              </>
            ) : (
              <>
                <CustomizedInput
                  name="note"
                  label="Примітка"
                  autoComplete="off"
                  placeholder="Наприклад, переказ на картку"
                  defaultValue={state.values?.note ?? ""}
                />
                <FormMessage state={state} />
                <MainButton
                  type="submit"
                  name="outcome"
                  value="returned"
                  isLoading={isPending}
                  loadingText="Зберігаємо…"
                >
                  Заставу повернено
                </MainButton>
                <MainButton
                  type="submit"
                  name="outcome"
                  value="kept"
                  variant="outline"
                  disabled={isPending}
                >
                  Бокс не повернули
                </MainButton>
                <Text variant="muted">
                  «Бокс не повернули»: застава лишається нам і йде у виручку як продаж бокса, клієнт
                  нічого не доплачує.
                </Text>
              </>
            )}
          </Form>
        </Disclosure>
      ) : null}
    </section>
  );
}
