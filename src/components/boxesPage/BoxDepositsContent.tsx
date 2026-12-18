import type { OpenDeposit } from "@/server/deposits";
import { formatMoney } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import StatSummary from "../shared/cards/StatSummary";
import EmptyState from "../shared/emptyState/EmptyState";
import BoxIcon from "../shared/icons/BoxIcon";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import Text from "../shared/texts/Text";
import BoxesTabs from "./BoxesTabs";

interface BoxDepositsContentProps {
  items: OpenDeposit[];
  total: string;
  showRegistry: boolean;
}

/**
 * «Бокси → Застави» (D365): застави за орендовані бокси, які ще в нас. Повертає менеджер, коли
 * клієнт віддасть бокси; у картці замовлення позначає «Заставу повернено» чи «Бокс не повернули».
 */
export default function BoxDepositsContent({
  items,
  total,
  showRegistry,
}: BoxDepositsContentProps) {
  return (
    <div className="flex flex-col gap-5">
      <BoxesTabs active="deposits" showRegistry={showRegistry} showDeposits />
      {items.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title="Застав до повернення немає"
          description="Тут з'являться замовлення з орендованими боксами, за які взяли заставу."
        />
      ) : (
        <>
          <StatSummary
            items={[
              { label: "Замовлень", value: items.length },
              { label: "Разом застав", value: formatMoney(Number(total)) },
            ]}
          />
          <Text variant="muted">
            Застава в нас, доки клієнт не поверне бокси. Повернули — віддайте заставу й позначте в
            замовленні; не повернули — позначте «Бокс не повернули», тоді застава стає ціною бокса.
          </Text>
          <RowList label="Застави" storageKey="box-deposits">
            {items.map((item) => (
              <RowItem
                key={item.orderId}
                avatar={<BoxIcon className="size-4.5" />}
                title={item.clientName}
                code={item.clientCode}
                href={`/orders/${item.orderId}`}
                lines={[
                  `№ ${item.orderNumber ?? "—"} · ${formatIsoDate(item.orderDate)}${
                    item.boxesText ? ` · ${item.boxesText}` : ""
                  }`,
                ]}
                end={{ value: formatMoney(Number(item.amount)), caption: "застава" }}
              />
            ))}
          </RowList>
        </>
      )}
    </div>
  );
}
