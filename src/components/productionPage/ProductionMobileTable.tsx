import { cn } from "@/utils/cn";
import { getCardClassName } from "../shared/cards/cardStyles";
import StatusChip from "../shared/chips/StatusChip";
import ProductionCardActions from "./ProductionCardActions";
import {
  BoxesAndComment,
  CellNote,
  DeliveryDetails,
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
 * праворуч клієнт, доставка, тара й коментар, унизу рядка статус і кнопка кроку. Без прокрутки вбік.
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
  return (
    <ul
      aria-label="Замовлення цеху"
      className={getCardClassName({ className: "overflow-hidden px-0 py-0" })}
    >
      {cards.map((card) => (
        <li
          key={card.id}
          className={cn(
            "grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-x-3 border-grey-border py-3 pr-3 pl-2 not-first:border-t",
            isHighlighted(card) && "bg-green-soft shadow-[inset_4px_0_0_var(--color-green)]",
          )}
        >
          <div className="flex flex-col items-end gap-1 text-right text-small">
            {iceOf(card).map((line) => (
              <span key={line.iceTypeId ?? "ice"} className="flex max-w-full flex-col items-end">
                <KgValue kg={line.kgToProduce} className="text-h2 text-navy" />
                <span className="max-w-full font-semibold break-words text-blue">
                  {line.iceTypeName}
                </span>
                <CellNote>{soldNote(line)}</CellNote>
              </span>
            ))}
          </div>
          <div className="flex min-w-0 flex-col items-start gap-0.5 text-caption break-words">
            <span className="max-w-full text-h3 text-navy">{card.clientName}</span>
            <CellNote>{orderCaption(card, showLocation)}</CellNote>
            <DeliveryMethod card={card} />
            <DeliveryDetails card={card} isLink />
            <BoxesAndComment card={card} />
          </div>
          <ProductionMenu
            card={card}
            canWork={canWork}
            canEdit={canEdit}
            showMap
            showScan
            actions={actions}
          />
          <div className="col-span-2 col-start-2 mt-2 flex flex-wrap items-center gap-1.5 text-caption">
            {isHighlighted(card) ? (
              <NewTag card={card} onDismiss={onDismissNew && (() => onDismissNew(card))} />
            ) : null}
            <StatusChip status={card.status} />
            <SettledTag settled={card.settled} />
            {canWork ? (
              <span className="ml-auto">
                <ProductionCardActions
                  card={card}
                  canEdit={canEdit}
                  action={actions.transition}
                  compact
                />
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
