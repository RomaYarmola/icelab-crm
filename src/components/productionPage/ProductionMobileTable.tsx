import type { ProductionCard } from "@/server/production";
import { cn } from "@/utils/cn";
import { getCardClassName } from "../shared/cards/cardStyles";
import StatusChip from "../shared/chips/StatusChip";
import IceTypeTag, { isFineIce } from "./IceTypeTag";
import ProductionCardActions from "./ProductionCardActions";
import {
  CardComment,
  CellNote,
  CompactDetails,
  deliveryWhere,
  DeliveryMethod,
  iceOf,
  KgValue,
  NewTag,
  orderCaption,
  soldNote,
} from "./ProductionCells";
import ProductionMenu from "./ProductionMenu";
import type { ProductionTableProps } from "./ProductionTable";
import SettledTag from "./SettledTag";

/**
 * Черга цеху таблицею на телефоні й вузькому планшеті (D387): ліворуч стовпчик кілограмів,
 * поруч клієнт і доставка, під ними на всю ширину отримувач, тара, коментар і мітки одним рядком.
 * Праворуч угорі «⋯», унизу крок замовлення круглою галочкою (D404): окремого рядка вона не займає,
 * тож на екрані телефона вміщається чотири замовлення. Без прокрутки вбік.
 */
export default function ProductionMobileTable({
  cards,
  isHighlighted,
  onDismissNew,
  showLocation,
  canWork,
  canEdit,
  actions,
}: ProductionTableProps) {
  // «Нове», статус і гроші разом ширші за місце поруч з галочкою: тоді рядок міток під нею, на всю
  // ширину картки, щоб лишився одним рядком.
  const hasAllTags = (card: ProductionCard) => isHighlighted(card) && card.settled !== null;
  const tagsOf = (card: ProductionCard) => (
    <div className="flex flex-wrap items-center gap-1">
      {isHighlighted(card) ? (
        <NewTag card={card} size="sm" onDismiss={onDismissNew && (() => onDismissNew(card))} />
      ) : null}
      <StatusChip status={card.status} size="sm" />
      <SettledTag settled={card.settled} size="sm" />
    </div>
  );

  return (
    <ul
      aria-label="Замовлення цеху"
      className={getCardClassName({ className: "overflow-hidden px-0 py-0" })}
    >
      {cards.map((card) => (
        <li
          key={card.id}
          className={cn(
            "grid grid-cols-[3.75rem_minmax(0,1fr)_auto] gap-x-2 gap-y-px border-grey-border py-1.5 pr-2 pl-2 text-small not-first:border-t",
            isHighlighted(card) && "bg-green-soft shadow-[inset_4px_0_0_var(--color-green)]",
          )}
        >
          <div className="flex flex-col items-end gap-0.5 text-right">
            {iceOf(card).map((line) => (
              <span key={line.iceTypeId ?? "ice"} className="flex max-w-full flex-col items-end">
                <KgValue kg={line.kgToProduce} className="text-h2 text-navy" />
                {isFineIce(line.iceTypeName) ? (
                  <IceTypeTag name={line.iceTypeName} size="sm" />
                ) : (
                  <span className="max-w-full font-semibold break-words text-blue">
                    {line.iceTypeName}
                  </span>
                )}
                <CellNote>{soldNote(line)}</CellNote>
              </span>
            ))}
          </div>
          <div className="flex min-w-0 flex-col items-start gap-px break-words">
            <span className="max-w-full text-h3 text-navy">{card.clientName}</span>
            <CellNote>{orderCaption(card, showLocation)}</CellNote>
            <DeliveryMethod card={card} />
            <CellNote>{deliveryWhere(card)}</CellNote>
          </div>
          <div className="row-span-2 flex flex-col items-end justify-between gap-2">
            <ProductionMenu
              card={card}
              canWork={canWork}
              canEdit={canEdit}
              showMap
              showScan
              actions={actions}
            />
            {canWork ? (
              <ProductionCardActions
                card={card}
                canEdit={canEdit}
                action={actions.transition}
                isIcon
              />
            ) : null}
          </div>
          <div className="col-span-2 flex min-w-0 flex-col items-start gap-1 break-words">
            <CompactDetails card={card} />
            <CardComment card={card} className="py-0.5" />
            {hasAllTags(card) ? null : tagsOf(card)}
          </div>
          {hasAllTags(card) ? <div className="col-span-3 pt-1">{tagsOf(card)}</div> : null}
        </li>
      ))}
    </ul>
  );
}
