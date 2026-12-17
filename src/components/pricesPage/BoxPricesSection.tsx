"use client";

import { useActionState } from "react";
import type { BoxPriceHistoryItem } from "@/server/product-prices";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { formatMoney, formatPrice } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { describePeriod, isActiveOn, isUpcoming } from "@/utils/priceView";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import KpiCard, { priceTileGridClassName } from "../shared/cards/KpiCard";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import PlusIcon from "../shared/icons/PlusIcon";
import ModalButton from "../shared/modal/ModalButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface BoxPricesSectionProps {
  /** Типи боксів, які продаємо (без боксів клієнтів). */
  boxTypes: { id: string; name: string }[];
  prices: BoxPriceHistoryItem[];
  today: string;
  canEdit: boolean;
  action: FormAction;
}

const asPrice = (row: BoxPriceHistoryItem) => ({
  pricePerKg: row.pricePerUnit,
  validFrom: row.validFrom,
  validTo: row.validTo,
});

function BoxPriceForm({
  action,
  boxTypeId,
  today,
}: {
  action: FormAction;
  boxTypeId: string;
  today: string;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values = { pricePerUnit: "", validFrom: today, ...state.values };
  return (
    <Form action={formAction}>
      <input type="hidden" name="boxTypeId" value={boxTypeId} />
      <CustomizedInput
        name="pricePerUnit"
        label="Ціна, ₴/шт"
        inputMode="decimal"
        autoComplete="off"
        placeholder="500"
        defaultValue={values.pricePerUnit}
        required
      />
      <CustomizedInput
        name="validFrom"
        type="date"
        label="Діє з дати"
        defaultValue={values.validFrom}
        hint="Стара ціна закриється днем раніше, історія збережеться. Можна вказати майбутню дату."
        required
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти ціну
      </MainButton>
    </Form>
  );
}

/** Ціни на бокси, які продаємо окремо (D174, D175): чинна ціна, майбутня, історія й нова ціна від дати. */
export default function BoxPricesSection({
  boxTypes,
  prices,
  today,
  canEdit,
  action,
}: BoxPricesSectionProps) {
  return (
    <section aria-labelledby="box-prices" className="flex flex-col gap-4">
      <SectionTitle id="box-prices">Бокси на продаж, ₴ за штуку</SectionTitle>
      <ul aria-label="Ціни на бокси" className={priceTileGridClassName}>
        {boxTypes.map((type) => {
          const own = prices.filter((price) => price.boxTypeId === type.id);
          const current = own.find((price) => isActiveOn(asPrice(price), today));
          const upcoming = own
            .filter((price) => isUpcoming(asPrice(price), today))
            .sort((a, b) => a.validFrom.localeCompare(b.validFrom))[0];
          return (
            <li key={type.id}>
              <KpiCard
                actionsLayout="price"
                label={type.name}
                value={current ? formatPrice(current.pricePerUnit) : "—"}
                unit={current ? "₴/шт" : undefined}
                sub={
                  current
                    ? `Діє з ${formatIsoDate(current.validFrom)}${
                        upcoming
                          ? ` · з ${formatIsoDate(upcoming.validFrom)}: ${formatMoney(Number(upcoming.pricePerUnit))}/шт`
                          : ""
                      }`
                    : "Немає ціни"
                }
              >
                {canEdit ? (
                  <ModalButton
                    label="Нова ціна від дати"
                    buttonVariant="accent"
                    icon={<PlusIcon className="size-4" />}
                    title={`Нова ціна: ${type.name}`}
                    className="min-w-0 flex-1 basis-44"
                  >
                    <BoxPriceForm action={action} boxTypeId={type.id} today={today} />
                  </ModalButton>
                ) : null}
                <ModalButton
                  label="Історія"
                  title={`Історія цін: ${type.name}`}
                  buttonVariant="ghost"
                  buttonSize="sm"
                >
                  {own.length === 0 ? (
                    <Text variant="muted">Цін ще немає.</Text>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {own.map((row) => (
                        <li
                          key={row.id}
                          className="flex flex-wrap items-baseline justify-between gap-x-3"
                        >
                          <Text as="span" variant="label">
                            {formatMoney(Number(row.pricePerUnit))}/шт
                          </Text>
                          <Text as="span" variant="muted">
                            {describePeriod(asPrice(row), today)}
                          </Text>
                        </li>
                      ))}
                    </ul>
                  )}
                </ModalButton>
              </KpiCard>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
