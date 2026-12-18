import type { DefaultPriceHistoryItem } from "@/server/prices";
import { formatIsoDate } from "@/utils/isoDate";
import { formatPrice, formatPricePerKg } from "@/utils/formatNumber";
import { effectivePriceFor, groupDefaultPrices } from "@/utils/priceView";
import type { FormAction } from "../clientsPage/clientActions";
import SectionTitle from "../shared/titles/SectionTitle";
import KpiCard, { priceTileGridClassName } from "../shared/cards/KpiCard";
import PlusIcon from "../shared/icons/PlusIcon";
import ModalButton from "../shared/modal/ModalButton";
import Notification from "../shared/notification/Notification";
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
  /**
   * Вид льоду, якого продали найбільше за 30 днів: його картка темна, як головна в прототипі
   * (D344). Немає продажів чи прав на замовлення — усі картки світлі.
   */
  mainIceTypeName?: string | null;
  /** Сьогоднішня дата `YYYY-MM-DD`. */
  today: string;
  /** Прайс змінює лише власник (D44), решта дивиться. */
  canEdit: boolean;
  action: FormAction;
  /** Бокси на продаж: ціни з історією й дія зміни ціни (D175). */
  boxTypes: { id: string; name: string }[];
  boxPrices: BoxPriceHistoryItem[];
  boxAction: FormAction;
  /** Оренда бокса за одну відправку: ціни за видом бокса з історією (D363). Дія та сама. */
  boxRentPrices?: BoxPriceHistoryItem[];
  boxDepositPrices?: BoxPriceHistoryItem[];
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
  mainIceTypeName = null,
  today,
  canEdit,
  action,
  boxTypes,
  boxPrices,
  boxAction,
  boxRentPrices,
  boxDepositPrices,
  products,
  productPrices,
  productAction,
  createProductAction,
  updateProductAction,
}: PricesPageContentProps) {
  return (
    <div className="flex flex-col gap-6">
      <Notification title="Одна ціна для всіх локацій">
        Клієнту можна задати свою ціну в його картці.
      </Notification>
      {canEdit ? null : <Notification variant="info">Прайс змінює власник.</Notification>}

      {/* Розділи з одиницею в назві, як у прототипі (D333). */}
      <section aria-labelledby="ice-prices" className="flex flex-col gap-4">
        <SectionTitle id="ice-prices">Лід, ₴ за кг</SectionTitle>
        <ul aria-label="Ціни на лід" className={priceTileGridClassName}>
          {iceTypes.map((iceType) => {
            const own = prices.filter((price) => price.iceTypeId === iceType.id);
            const effective = effectivePriceFor(iceType.id, [], own, today);
            const isMain = iceType.name === mainIceTypeName;
            return (
              <li key={iceType.id}>
                <KpiCard
                  actionsLayout="price"
                  accent={isMain}
                  className="h-full"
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
                      label="Нова ціна від дати"
                      buttonVariant={isMain ? "outline" : "accent"}
                      icon={<PlusIcon className="size-4" />}
                      title={`Нова ціна: ${iceType.name}`}
                      className="min-w-0 flex-1 basis-44"
                    >
                      <PriceChangeForm action={action} fixedIceTypeId={iceType.id} today={today} />
                    </ModalButton>
                  ) : null}
                  <ModalButton
                    label="Історія"
                    title={`Історія цін: ${iceType.name}`}
                    buttonVariant="ghost"
                    buttonSize="sm"
                    className={isMain ? "text-white hover:bg-white/10" : undefined}
                  >
                    <PriceHistory groups={groupDefaultPrices(own)} today={today} />
                  </ModalButton>
                </KpiCard>
              </li>
            );
          })}
        </ul>
      </section>
      <BoxPricesSection
        boxTypes={boxTypes}
        prices={boxPrices}
        today={today}
        canEdit={canEdit}
        action={boxAction}
      />
      {boxRentPrices ? (
        <BoxPricesSection
          productCode="box_rent"
          boxTypes={boxTypes}
          prices={boxRentPrices}
          today={today}
          canEdit={canEdit}
          action={boxAction}
        />
      ) : null}
      {boxDepositPrices ? (
        <BoxPricesSection
          productCode="box_deposit"
          boxTypes={boxTypes}
          prices={boxDepositPrices}
          today={today}
          canEdit={canEdit}
          action={boxAction}
        />
      ) : null}
      <ProductsSection
        priceCards={products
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
        products={products}
        canEdit={canEdit}
        createAction={createProductAction}
        updateAction={updateProductAction}
      />
    </div>
  );
}
