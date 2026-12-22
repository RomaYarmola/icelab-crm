import type { ReactNode } from "react";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { ProductionCard } from "@/server/production";
import { withoutMethodName } from "@/utils/delivery";
import { parseDecimal } from "@/utils/orderMath";
import { formatPhone } from "@/utils/phone";
import { describeBoxes, formatKgPlain } from "@/utils/productionView";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import DataTable, { type TableColumn } from "../shared/table/DataTable";
import SettledTag from "./SettledTag";

interface ProductionWallTableProps {
  /** Замовлення вже в порядку, вибраному на пристрої. */
  cards: ProductionCard[];
  isHighlighted: (card: ProductionCard) => boolean;
  /** Показувати локацію (коли черга охоплює кілька локацій). */
  showLocation: boolean;
}

/** Комірка таблиці на стіні: крупніше й з перенесенням, бо обрізаний коментар чи адресу не дочитати. */
function WallCell({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 py-3 text-lead break-words whitespace-normal">
      {children}
    </div>
  );
}

/** Другорядний рядок комірки. Порожнього рядка немає. */
function WallNote({ children }: { children: ReactNode }) {
  return children ? <span className="max-w-full text-grey-text">{children}</span> : null;
}

function iceOf(card: ProductionCard) {
  // Кілька видів льоду (D269): кожен окремим рядком, як у картці.
  if (card.iceLines.length > 1) return card.iceLines;
  const { iceTypeId, iceTypeName, kgSold, kgToProduce } = card;
  const hasIce = parseDecimal(kgToProduce) > 0 || parseDecimal(kgSold) > 0 || Boolean(iceTypeName);
  return hasIce ? [{ iceTypeId, iceTypeName, kgSold, kgToProduce }] : [];
}

/**
 * Черга цеху таблицею в режимі «на стіні» (D383): більше замовлень на екрані без прокрутки. Ті самі
 * дані, що в `ProductionCard`, лише перегляд. Порядок задає кнопка порядку на екрані, тому колонки
 * не сортуються. Вужче за 1024 px (телефон, планшет вертикально) лишаються картки.
 */
export default function ProductionWallTable({
  cards,
  isHighlighted,
  showLocation,
}: ProductionWallTableProps) {
  const columns: TableColumn<ProductionCard>[] = [
    {
      key: "client",
      header: "Клієнт",
      cell: (card) => (
        <WallCell>
          <span className="max-w-full font-bold">{card.clientName}</span>
          <WallNote>
            {[card.clientCode, `№ ${card.number ?? "—"}`, showLocation ? card.locationName : null]
              .filter(Boolean)
              .join(" · ")}
          </WallNote>
          {isHighlighted(card) ? <Tag variant="green">Нове</Tag> : null}
        </WallCell>
      ),
    },
    {
      key: "produce",
      header: "Виготовити",
      widthClassName: "w-44",
      cell: (card) => (
        <WallCell>
          {iceOf(card).map((line) => (
            <span key={line.iceTypeId ?? "ice"} className="flex flex-wrap items-center gap-x-2">
              <span className="text-wall-title tabular-nums">
                {formatKgPlain(parseDecimal(line.kgToProduce))}
                <small className="ml-1 text-unit font-semibold text-grey-text">кг</small>
              </span>
              {line.iceTypeName ? <Tag variant="blue">{line.iceTypeName}</Tag> : null}
              {parseDecimal(line.kgSold) !== parseDecimal(line.kgToProduce) ? (
                <WallNote>продано {formatKgPlain(parseDecimal(line.kgSold))} кг</WallNote>
              ) : null}
            </span>
          ))}
        </WallCell>
      ),
    },
    {
      key: "delivery",
      header: "Доставка",
      cell: (card) => {
        const method = DELIVERY_METHOD_LABELS[card.deliveryMethod];
        const where =
          card.deliveryMethod === "pickup"
            ? card.deliveryPlace
            : withoutMethodName(method, card.deliveryPlace);
        return (
          <WallCell>
            <span className="max-w-full">
              <span className="font-semibold">{method}</span>
              {card.timeWindow ? (
                <>
                  {" · "}
                  <span className="whitespace-nowrap">{card.timeWindow}</span>
                </>
              ) : null}
            </span>
            <WallNote>{where === method ? null : where}</WallNote>
            <WallNote>{card.recipientName}</WallNote>
            {card.recipientPhone ? (
              <WallNote>
                <span className="whitespace-nowrap">{formatPhone(card.recipientPhone)}</span>
              </WallNote>
            ) : null}
          </WallCell>
        );
      },
    },
    {
      key: "boxes",
      header: "Тара й коментар",
      cell: (card) => (
        <WallCell>
          <WallNote>{describeBoxes(card)}</WallNote>
          <WallNote>
            {card.boxSales.length > 0
              ? `На продаж: ${card.boxSales.map((sale) => `${sale.name} × ${sale.count}`).join(", ")}`
              : null}
          </WallNote>
          {card.workshopProducts.map((product) => (
            <WallNote key={product.name}>
              {product.name}: {parseDecimal(String(product.qty))} {product.unit}
            </WallNote>
          ))}
          <WallNote>
            {card.boxesNeeded > 0 ? `Бокси: ${card.boxesIssued} з ${card.boxesNeeded}` : null}
          </WallNote>
          {card.comment ? (
            <span className="max-w-full rounded-lg bg-amber-soft px-2 py-1 font-semibold">
              {card.comment}
            </span>
          ) : null}
        </WallCell>
      ),
    },
    {
      key: "status",
      header: "Статус",
      widthClassName: "w-56",
      cell: (card) => (
        <WallCell>
          <StatusChip status={card.status} />
          <SettledTag settled={card.settled} />
        </WallCell>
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
