"use client";

import { useActionState } from "react";
import type { BoxPriceHistoryItem, BoxPriceProduct } from "@/server/product-prices";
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
  /** Продаж боксів (D175) чи оренда бокса за одну відправку (D363). */
  productCode?: BoxPriceProduct;
  /** Типи боксів, які продаємо чи даємо в оренду (без боксів клієнтів). */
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

const TEXTS: Record<
  BoxPriceProduct,
  { id: string; title: string; list: string; placeholder: string }
> = {
  box: {
    id: "box-prices",
    title: "Бокси на продаж, ₴ за штуку",
    list: "Ціни на бокси",
    placeholder: "500",
  },
  box_rent: {
    id: "box-rent-prices",
    title: "Оренда бокса, ₴ за відправку",
    list: "Ціни оренди боксів",
    placeholder: "200",
  },
  box_deposit: {
    id: "box-deposit-prices",
    title: "Застава за бокс в оренді, ₴ за штуку",
    list: "Застава за бокси",
    placeholder: "300",
  },
};

function BoxPriceForm({
  action,
  productCode,
  boxTypeId,
  today,
}: {
  action: FormAction;
  productCode: BoxPriceProduct;
  boxTypeId: string;
  today: string;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values = { pricePerUnit: "", validFrom: today, ...state.values };
  return (
    <Form action={formAction}>
      <input type="hidden" name="productCode" value={productCode} />
      <input type="hidden" name="boxTypeId" value={boxTypeId} />
      <CustomizedInput
        name="pricePerUnit"
        label="Ціна, ₴/шт"
        inputMode="decimal"
        autoComplete="off"
        placeholder={TEXTS[productCode].placeholder}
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

/**
 * Ціни на бокси за видом: продаж окремо (D174, D175) чи оренда за одну відправку (D363). Чинна ціна,
 * майбутня, історія й нова ціна від дати.
 */
export default function BoxPricesSection({
  productCode = "box",
  boxTypes,
  prices,
  today,
  canEdit,
  action,
}: BoxPricesSectionProps) {
  return (
    <section aria-labelledby={TEXTS[productCode].id} className="flex flex-col gap-4">
      <SectionTitle id={TEXTS[productCode].id}>{TEXTS[productCode].title}</SectionTitle>
      <ul aria-label={TEXTS[productCode].list} className={priceTileGridClassName}>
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
                    <BoxPriceForm
                      action={action}
                      productCode={productCode}
                      boxTypeId={type.id}
                      today={today}
                    />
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
