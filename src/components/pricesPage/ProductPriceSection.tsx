"use client";

import { useActionState } from "react";
import type { ProductPriceHistoryItem } from "@/server/product-prices";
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

interface ProductPriceSectionProps {
  /** Код товару без типів (рідкий азот: `nitrogen`). */
  productCode: string;
  title: string;
  /** Одиниця в підписах: «кг» чи «шт». */
  unit: string;
  prices: ProductPriceHistoryItem[];
  today: string;
  canEdit: boolean;
  action: FormAction;
}

const asPrice = (row: ProductPriceHistoryItem) => ({
  pricePerKg: row.pricePerUnit,
  validFrom: row.validFrom,
  validTo: row.validTo,
});

function PriceForm({
  action,
  productCode,
  unit,
  today,
}: {
  action: FormAction;
  productCode: string;
  unit: string;
  today: string;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values = { pricePerUnit: "", validFrom: today, ...state.values };
  return (
    <Form action={formAction}>
      <input type="hidden" name="productCode" value={productCode} />
      <CustomizedInput
        name="pricePerUnit"
        label={`Ціна, ₴/${unit}`}
        inputMode="decimal"
        autoComplete="off"
        placeholder="90"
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

/** Ціна товару без типів (рідкий азот, D176): чинна, майбутня, історія й нова ціна від дати. */
export default function ProductPriceSection({
  productCode,
  title,
  unit,
  prices,
  today,
  canEdit,
  action,
}: ProductPriceSectionProps) {
  const current = prices.find((price) => isActiveOn(asPrice(price), today));
  const upcoming = prices
    .filter((price) => isUpcoming(asPrice(price), today))
    .sort((a, b) => a.validFrom.localeCompare(b.validFrom))[0];
  return (
    <section aria-labelledby={`price-${productCode}`} className="flex flex-col gap-4">
      <SectionTitle id={`price-${productCode}`}>{title}</SectionTitle>
      <ul aria-label="Ціна" className={priceTileGridClassName}>
        <li>
          <KpiCard
            label={`Ціна за ${unit}`}
            value={current ? formatPrice(current.pricePerUnit) : "—"}
            unit={current ? `₴/${unit}` : undefined}
            sub={
              current
                ? `Діє з ${formatIsoDate(current.validFrom)}${
                    upcoming
                      ? ` · з ${formatIsoDate(upcoming.validFrom)}: ${formatMoney(Number(upcoming.pricePerUnit))}/${unit}`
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
                title={`Нова ціна за ${unit}`}
                buttonSize="sm"
              >
                <PriceForm action={action} productCode={productCode} unit={unit} today={today} />
              </ModalButton>
            ) : null}
            <ModalButton
              label="Історія"
              title={`Історія цін за ${unit}`}
              buttonVariant="ghost"
              buttonSize="sm"
            >
              {prices.length === 0 ? (
                <Text variant="muted">Цін ще немає.</Text>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {prices.map((row) => (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-baseline justify-between gap-x-3"
                    >
                      <Text as="span" variant="label">
                        {formatMoney(Number(row.pricePerUnit))}/{unit}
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
      </ul>
    </section>
  );
}
