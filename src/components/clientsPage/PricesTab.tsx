import type { ClientPriceHistoryItem, DefaultPriceHistoryItem } from "@/server/prices";
import { formatIsoDate } from "@/utils/isoDate";
import { formatMoney, formatPricePerKg } from "@/utils/formatNumber";
import {
  ANY_ICE_TYPE_LABEL,
  effectivePriceFor,
  groupClientPrices,
  type PriceSource,
} from "@/utils/priceView";
import PriceHistory from "../pricesPage/PriceHistory";
import Card from "../shared/cards/Card";
import Disclosure from "../shared/disclosure/Disclosure";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import SubTitle from "../shared/titles/SubTitle";
import ClientPriceForm from "./ClientPriceForm";
import ClientRentPriceForm from "./ClientRentPriceForm";
import type { FormAction } from "./clientActions";

interface PricesTabProps {
  clientId: string;
  /** Уся історія цін клієнта (за містами). */
  prices: ClientPriceHistoryItem[];
  /** Уся історія прайсу: ціна клієнта порівнюється з нею, а без індивідуальної діє прайс. */
  defaults: DefaultPriceHistoryItem[];
  /** Міста, для яких діє ціна клієнта (D308). */
  locations: { id: string; name: string }[];
  iceTypes: { id: string; name: string }[];
  /** Сьогоднішня дата `YYYY-MM-DD`. */
  today: string;
  /** Роль може міняти ціни клієнта (власник, менеджер), а клієнта не видалено. */
  canEdit: boolean;
  action: FormAction;
  /** Своя ціна оренди бокса (D363), `null` — за прайсом. */
  boxRentPrice?: string | null;
  /** Прайс оренди на сьогодні: вид бокса → ціна; `null`, якщо роль прайсу не бачить. */
  rentListPrices?: Record<string, string> | null;
  /** Застави з клієнта не беремо (D365). */
  noBoxDeposit?: boolean;
  /** Прайс застави на сьогодні: вид бокса → сума; `null`, якщо роль прайсу не бачить. */
  depositListPrices?: Record<string, string> | null;
  /** Наші бокси, які можна дати в оренду. */
  rentBoxTypes?: { id: string; name: string }[];
  rentAction?: FormAction;
}

const SOURCE_LABELS: Record<PriceSource, string> = {
  client: "Ціна клієнта",
  client_any_type: "Ціна клієнта для будь-якого типу",
  default: "За прайсом",
  none: "Ціни немає",
};

/**
 * Вкладка «Ціни» (лише для ролей з правом на ціни): що діє зараз для кожного типу льоду в кожному
 * місті, форма «нова ціна від дати» та історія. Правило вибору для міста: ціна клієнта на цей
 * тип, інакше його ціна для будь-якого типу, інакше прайс (D45, D308).
 */
export default function PricesTab({
  clientId,
  prices,
  defaults,
  locations,
  iceTypes,
  today,
  canEdit,
  action,
  boxRentPrice = null,
  rentListPrices = null,
  noBoxDeposit = false,
  depositListPrices = null,
  rentBoxTypes = [],
  rentAction,
}: PricesTabProps) {
  const listedRent = rentBoxTypes
    .filter((type) => rentListPrices?.[type.id])
    .map((type) => `${type.name}: ${formatMoney(Number(rentListPrices![type.id]))}`);
  const listedDeposit = rentBoxTypes
    .filter((type) => depositListPrices?.[type.id])
    .map((type) => `${type.name}: ${formatMoney(Number(depositListPrices![type.id]))}`);
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="current-prices" className="flex flex-col gap-3">
        <SectionTitle id="current-prices">Ціни зараз</SectionTitle>
        <ul className="grid gap-3 sm:grid-cols-2">
          {iceTypes.map((iceType) => {
            const inPriceList = effectivePriceFor(iceType.id, [], defaults, today).current;
            return (
              <Card as="li" key={iceType.id} className="flex flex-col gap-3">
                <SubTitle>{iceType.name}</SubTitle>
                {locations.map((location) => {
                  const effective = effectivePriceFor(
                    iceType.id,
                    prices.filter((price) => price.locationId === location.id),
                    defaults,
                    today,
                  );
                  const isOwnPrice =
                    effective.source === "client" || effective.source === "client_any_type";
                  return (
                    <div key={location.id} className="flex flex-col gap-1">
                      <Text variant="muted">{location.name}</Text>
                      <Text variant="lead" className="font-bold">
                        {effective.current ? formatPricePerKg(effective.current.pricePerKg) : "—"}
                      </Text>
                      <Text variant="muted">
                        {SOURCE_LABELS[effective.source]}
                        {isOwnPrice && effective.current
                          ? ` з ${formatIsoDate(effective.current.validFrom)}`
                          : ""}
                      </Text>
                      {isOwnPrice && inPriceList ? (
                        <Text variant="muted">
                          У прайсі: {formatPricePerKg(inPriceList.pricePerKg)}
                        </Text>
                      ) : null}
                      {effective.upcoming ? (
                        <Text>
                          З {formatIsoDate(effective.upcoming.validFrom)}:{" "}
                          {formatPricePerKg(effective.upcoming.pricePerKg)}
                        </Text>
                      ) : null}
                    </div>
                  );
                })}
              </Card>
            );
          })}
        </ul>
        <Text variant="muted">
          Якщо для міста в клієнта немає своєї ціни, береться ціна з прайсу. Своя ціна клієнта
          завжди сильніша. Місто береться із замовлення, з того, де його виготовляють.
        </Text>
      </section>

      {canEdit ? (
        <Disclosure
          // Після збереження історія змінюється: ключ повертає форму до початкового стану.
          key={prices.map((price) => price.id).join(",")}
          summary="Нова ціна від дати"
        >
          <ClientPriceForm
            action={action}
            clientId={clientId}
            iceTypeOptions={[
              { value: "", label: ANY_ICE_TYPE_LABEL },
              ...iceTypes.map((iceType) => ({ value: iceType.id, label: iceType.name })),
            ]}
            locations={locations}
            today={today}
          />
        </Disclosure>
      ) : (
        <Notification variant="info">Ціни клієнта змінює менеджер або власник.</Notification>
      )}

      <section aria-labelledby="rent-price" className="flex flex-col gap-3">
        <SectionTitle id="rent-price">Оренда бокса</SectionTitle>
        <Card className="flex flex-col gap-1">
          <Text variant="lead" className="font-bold">
            {boxRentPrice !== null ? `${formatMoney(Number(boxRentPrice))} за бокс` : "За прайсом"}
          </Text>
          <Text variant="muted">
            {boxRentPrice !== null
              ? "Своя ціна клієнта за одну відправку, для будь-якого бокса."
              : "Своєї ціни оренди немає: діє прайс оренди за видом бокса."}
          </Text>
          {listedRent.length > 0 ? (
            <Text variant="muted">У прайсі: {listedRent.join(", ")}</Text>
          ) : null}
          <Text variant="muted">
            {noBoxDeposit
              ? "Застави не беремо: домовленість із клієнтом."
              : listedDeposit.length > 0
                ? `Застава за бокс за прайсом: ${listedDeposit.join(", ")}.`
                : "Застава за бокс за прайсом застави."}
          </Text>
        </Card>
        {canEdit && rentAction ? (
          <Disclosure key={`${boxRentPrice ?? ""}|${noBoxDeposit}`} summary="Змінити умови оренди">
            <ClientRentPriceForm
              action={rentAction}
              clientId={clientId}
              current={boxRentPrice === null ? "" : String(Number(boxRentPrice))}
              noDeposit={noBoxDeposit}
            />
          </Disclosure>
        ) : null}
      </section>

      <Disclosure variant="plain" summary="Історія цін клієнта">
        <PriceHistory groups={groupClientPrices(prices)} today={today} />
      </Disclosure>
    </div>
  );
}
