import type { DefaultPriceHistoryItem } from "@/server/prices";
import { formatIsoDate } from "@/utils/isoDate";
import { formatPrice, formatPricePerKg } from "@/utils/formatNumber";
import { effectivePriceFor, groupDefaultPrices } from "@/utils/priceView";
import type { FormAction } from "../clientsPage/clientActions";
import KpiCard, { priceTileGridClassName } from "../shared/cards/KpiCard";
import ModalButton from "../shared/modal/ModalButton";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import type { BoxPriceHistoryItem, ProductPriceHistoryItem } from "@/server/product-prices";
import type { ProductView } from "@/server/products";
import ProductPriceSection from "./ProductPriceSection";
import ProductsSection from "./ProductsSection";
import BoxPricesSection from "./BoxPricesSection";
import PriceChangeForm from "./PriceChangeForm";
import PriceHistory from "./PriceHistory";

interface PricesPageContentProps {
  /** Уся історія прайсу за типами льоду. */
  prices: DefaultPriceHistoryItem[];
  iceTypes: { id: string; name: string }[];
  /** Сьогоднішня дата `YYYY-MM-DD`. */
  today: string;
  /** Прайс змінює лише власник (D44), решта дивиться. */
  canEdit: boolean;
  action: FormAction;
  /** Бокси на продаж: ціни з історією й дія зміни ціни (D175). */
  boxTypes: { id: string; name: string }[];
  boxPrices: BoxPriceHistoryItem[];
  boxAction: FormAction;
  /** Довідник товарів і ціни товарів без типів (рідкий азот та інші, D174, D176). */
  products: ProductView[];
  productPrices: Record<string, ProductPriceHistoryItem[]>;
  productAction: FormAction;
  createProductAction: FormAction;
  updateProductAction: FormAction;
}

/**
 * Екран «Прайс»: ціни за замовчуванням за типами льоду. Вони однакові для всіх клієнтів і діють,
 * поки в клієнта немає своєї ціни (D26). Власник міняє ціну «від дати», решта бачить чинні ціни
 * й історію.
 */
export default function PricesPageContent({
  prices,
  iceTypes,
  today,
  canEdit,
  action,
  boxTypes,
  boxPrices,
  boxAction,
  products,
  productPrices,
  productAction,
  createProductAction,
  updateProductAction,
}: PricesPageContentProps) {
  return (
    <div className="flex flex-col gap-6">
      <Text variant="muted" className="max-w-xl">
        Ціна за кілограм для кожного типу льоду. Вона однакова для всіх клієнтів, поки в клієнта
        немає своєї ціни.
      </Text>
      {canEdit ? null : <Notification variant="info">Прайс змінює власник.</Notification>}

      <ul aria-label="Ціни на лід" className={priceTileGridClassName}>
        {iceTypes.map((iceType) => {
          const own = prices.filter((price) => price.iceTypeId === iceType.id);
          const effective = effectivePriceFor(iceType.id, [], own, today);
          return (
            <li key={iceType.id}>
              <KpiCard
                label={iceType.name}
                value={effective.current ? formatPrice(effective.current.pricePerKg) : "—"}
                unit={effective.current ? "₴/кг" : undefined}
                sub={
                  effective.current
                    ? `Діє з ${formatIsoDate(effective.current.validFrom)}${
                        effective.upcoming
                          ? ` · з ${formatIsoDate(effective.upcoming.validFrom)}: ${formatPricePerKg(effective.upcoming.pricePerKg)}`
                          : ""
                      }`
                    : "Немає ціни"
                }
              >
                {canEdit ? (
                  <ModalButton
                    label="Нова ціна"
                    title={`Нова ціна: ${iceType.name}`}
                    buttonSize="sm"
                  >
                    <PriceChangeForm action={action} fixedIceTypeId={iceType.id} today={today} />
                  </ModalButton>
                ) : null}
                <ModalButton
                  label="Історія"
                  title={`Історія цін: ${iceType.name}`}
                  buttonVariant="ghost"
                  buttonSize="sm"
                >
                  <PriceHistory groups={groupDefaultPrices(own)} today={today} />
                </ModalButton>
              </KpiCard>
            </li>
          );
        })}
      </ul>
      <BoxPricesSection
        boxTypes={boxTypes}
        prices={boxPrices}
        today={today}
        canEdit={canEdit}
        action={boxAction}
      />
      {products
        .filter((product) => product.kind === "other" && product.isActive)
        .map((product) => (
          <ProductPriceSection
            key={product.code}
            productCode={product.code}
            title={product.name}
            unit={product.unit}
            prices={productPrices[product.code] ?? []}
            today={today}
            canEdit={canEdit}
            action={productAction}
          />
        ))}
      <ProductsSection
        products={products}
        canEdit={canEdit}
        createAction={createProductAction}
        updateAction={updateProductAction}
      />
    </div>
  );
}
