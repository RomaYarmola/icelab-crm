import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { ProductionCard as ProductionCardData } from "@/server/production";
import { withoutMethodName } from "@/utils/delivery";
import { parseDecimal } from "@/utils/orderMath";
import { describeBoxes, formatKgPlain } from "@/utils/productionView";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import RowItem from "../shared/rowList/RowItem";
import ProductionCardActions, { canHandOver } from "./ProductionCardActions";
import ProductionMenu from "./ProductionMenu";
import SettledTag from "./SettledTag";
import type { ProductionActions } from "./productionTypes";

interface ProductionRowProps {
  card: ProductionCardData;
  highlighted: boolean;
  /** Хрестик «×» у мітці «Нове» (D347): знімає позначку з цього замовлення. */
  onDismissNew?: () => void;
  canWork: boolean;
  canEdit: boolean;
  showLocation: boolean;
  actions: ProductionActions;
}

/**
 * Замовлення цеху рядком (D318, вигляд «список» на комп'ютері, як у прототипі): скільки
 * виготовити крупно ліворуч, клієнт, лід, тара, куди й коли, коментар і головна кнопка. Ті самі
 * дані, що в `ProductionCard`; на телефоні завжди картки, на стіні своя таблиця (D383).
 */
export default function ProductionRow({
  card,
  highlighted,
  onDismissNew,
  canWork,
  canEdit,
  showLocation,
  actions,
}: ProductionRowProps) {
  const packed = card.status === "packed";
  const handOver = canWork && canHandOver(card, canEdit);
  const toProduce = parseDecimal(card.kgToProduce);
  const several = card.iceLines.length > 1;
  const method = DELIVERY_METHOD_LABELS[card.deliveryMethod];
  const place =
    card.deliveryMethod === "pickup"
      ? card.deliveryPlace
      : [method, withoutMethodName(method, card.deliveryPlace)].filter(Boolean).join(": ");
  const ice = several
    ? card.iceLines
        .map(
          (line) =>
            `${line.iceTypeName ?? "Лід"} ${formatKgPlain(parseDecimal(line.kgToProduce))} кг`,
        )
        .join(", ")
    : card.iceTypeName;
  const boxes = describeBoxes(card);
  const extras = [
    ...card.boxSales.map((sale) => `${sale.name} × ${sale.count}`),
    ...card.workshopProducts.map(
      (product) => `${product.name} ${parseDecimal(String(product.qty))} ${product.unit}`,
    ),
  ];

  return (
    <RowItem
      // Самовивіз, який ще треба видати, не блідий: інакше кнопка схожа на вимкнену.
      isMuted={packed && !handOver}
      isPicked={highlighted}
      lead={
        <>
          {formatKgPlain(toProduce)}
          <span className="ml-1 text-small font-semibold text-grey-text">кг</span>
        </>
      }
      title={card.clientName}
      code={card.clientCode}
      lines={[
        [`№ ${card.number ?? "—"}`, ice, boxes ? `тара: ${boxes}` : null, ...extras]
          .filter(Boolean)
          .join(" · "),
        [place, card.timeWindow, showLocation ? card.locationName : null]
          .filter(Boolean)
          .join(" · "),
        ...(card.comment ? [`«${card.comment}»`] : []),
      ]}
      side={
        <>
          {highlighted ? (
            <Tag
              variant="blue"
              onDismiss={onDismissNew}
              dismissLabel={`Прибрати «Нове»: ${card.clientName}`}
            >
              Нове
            </Tag>
          ) : null}
          <SettledTag settled={card.settled} />
          <StatusChip status={card.status} />
        </>
      }
      action={
        canWork && (!packed || handOver) ? (
          <ProductionCardActions
            card={card}
            canEdit={canEdit}
            action={actions.transition}
            compact
          />
        ) : null
      }
      menu={<ProductionMenu card={card} canWork={canWork} canEdit={canEdit} actions={actions} />}
    />
  );
}
