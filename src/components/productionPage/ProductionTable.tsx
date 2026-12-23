import type { ReactNode } from "react";
import type { ProductionCard } from "@/server/production";
import { cn } from "@/utils/cn";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import DataTable, { type TableColumn } from "../shared/table/DataTable";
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
import SettledTag from "./SettledTag";
import type { ProductionActions } from "./productionTypes";

export interface ProductionTableProps {
  /** Замовлення вже в порядку, вибраному на пристрої. */
  cards: ProductionCard[];
  isHighlighted: (card: ProductionCard) => boolean;
  /** Хрестик «×» у мітці «Нове» (D347). */
  onDismissNew?: (card: ProductionCard) => void;
  /** Показувати локацію (коли черга охоплює кілька локацій). */
  showLocation: boolean;
  canWork: boolean;
  canEdit: boolean;
  actions: ProductionActions;
}

/**
 * Черга цеху таблицею (D383, D387): кілограми рівно одна під одною, клієнт, доставка, тара й
 * коментар, статус із кнопкою кроку. На звичайному екрані ще меню «⋯»; на стіні все крупніше й
 * кнопка велика (D388). Порядок задає кнопка порядку на екрані, тому колонки не сортуються. Коли місця менше за
 * 896 px, на звичайному екрані стоїть `ProductionMobileTable`.
 */
export default function ProductionTable({
  cards,
  isHighlighted,
  onDismissNew,
  showLocation,
  canWork,
  canEdit,
  actions,
  wall,
}: ProductionTableProps & { wall: boolean }) {
  // З перенесенням: обрізаний коментар чи адресу не дочитати.
  const cell = (content: ReactNode) => (
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-col items-start break-words whitespace-normal",
        wall ? "gap-1 py-3 text-lead" : "gap-0.5 py-2 text-caption",
      )}
    >
      {content}
    </div>
  );
  const columns: TableColumn<ProductionCard>[] = [
    {
      key: "produce",
      header: "Виготовити",
      widthClassName: wall ? "w-56" : "w-46",
      cell: (card) =>
        cell(
          iceOf(card).map((line) => (
            <span
              key={line.iceTypeId ?? "ice"}
              className="flex max-w-full flex-wrap items-center gap-x-2"
            >
              <KgValue
                kg={line.kgToProduce}
                className={wall ? "min-w-24 text-wall-title" : "min-w-18 text-h2"}
              />
              {line.iceTypeName ? <Tag variant="blue">{line.iceTypeName}</Tag> : null}
              <CellNote>{soldNote(line)}</CellNote>
            </span>
          )),
        ),
    },
    {
      key: "client",
      header: "Клієнт",
      cell: (card) =>
        cell(
          <>
            <span className={cn("max-w-full font-bold", !wall && "text-body")}>
              {card.clientName}
            </span>
            <CellNote>{orderCaption(card, showLocation)}</CellNote>
            {isHighlighted(card) ? (
              <NewTag card={card} onDismiss={onDismissNew && (() => onDismissNew(card))} />
            ) : null}
          </>,
        ),
    },
    {
      key: "delivery",
      header: "Доставка",
      cell: (card) =>
        cell(
          <>
            <DeliveryMethod card={card} />
            <DeliveryDetails card={card} isLink={!wall} />
          </>,
        ),
    },
    {
      key: "boxes",
      header: "Тара й коментар",
      cell: (card) => cell(<BoxesAndComment card={card} />),
    },
    {
      key: "status",
      header: "Статус",
      widthClassName: wall ? "w-56" : "w-62",
      cell: (card) => (
        // Кнопка кроку під статусом, а не окремою колонкою: так адресі й коментарю більше місця.
        <div className="flex items-center justify-between gap-2 whitespace-normal">
          {cell(
            <>
              <StatusChip status={card.status} />
              <SettledTag settled={card.settled} />
              {canWork ? (
                <div className={wall ? "mt-1 w-full" : "mt-1"}>
                  <ProductionCardActions
                    card={card}
                    canEdit={canEdit}
                    action={actions.transition}
                    compact={!wall}
                  />
                </div>
              ) : null}
            </>,
          )}
          {wall ? null : (
            <ProductionMenu
              card={card}
              canWork={canWork}
              canEdit={canEdit}
              showMap
              showScan
              actions={actions}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <DataTable
      label="Замовлення цеху"
      columns={columns}
      groups={[{ key: "queue", rows: cards }]}
      getRowKey={(card) => card.id}
      isRowHighlighted={isHighlighted}
    />
  );
}
