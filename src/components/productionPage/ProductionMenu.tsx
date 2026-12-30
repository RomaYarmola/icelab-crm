"use client";

import { PRODUCTION_BUTTON_LABELS } from "@/constants/production";
import type { ProductionCard } from "@/server/production";
import { mapSearchUrl } from "@/utils/mapLinks";
import { parseDecimal } from "@/utils/orderMath";
import { formatKgPlain } from "@/utils/productionView";
import HistoryIcon from "../shared/icons/HistoryIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import PencilIcon from "../shared/icons/PencilIcon";
import PinIcon from "../shared/icons/PinIcon";
import ScanIcon from "../shared/icons/ScanIcon";
import RowMenu, { type RowMenuItem } from "../shared/rowList/RowMenu";
import OrderTransitionForm from "../ordersPage/OrderTransitionForm";
import ProductionEditForm from "./ProductionEditForm";
import type { ProductionActions } from "./productionTypes";

interface ProductionMenuProps {
  card: ProductionCard;
  /** Цех і старший локації працюють з карткою. */
  canWork: boolean;
  /** Старший локації: змінити кг і коментар, повернути в роботу. */
  canEdit: boolean;
  /** Показати «Карта» (у картці й таблиці). */
  showMap?: boolean;
  /**
   * Показати «Сканувати бокси»: у таблиці, де окремої кнопки немає (D387), і в картці, коли всі
   * бокси вже відскановано й велика кнопка зникла (D399).
   */
  showScan?: boolean;
  actions: ProductionActions;
}

/**
 * Меню «⋯» картки й рядка цеху (D343), як у прототипі: «Відкрити замовлення», «Карта», «Змінити кг
 * чи коментар» і для запакованого «Повернути в роботу» з причиною. Цех (без права на замовлення)
 * не бачить «Відкрити замовлення».
 */
export default function ProductionMenu({
  card,
  canWork,
  canEdit,
  showMap = false,
  showScan = false,
  actions,
}: ProductionMenuProps) {
  const several = card.iceLines.length > 1;
  const items: RowMenuItem[] = [];
  // Роль «Виробництво» замовлень не відкриває (лише кнопки цеху); старший локації й власник можуть.
  if (canEdit || !canWork) {
    items.push({ label: "Відкрити замовлення", icon: <OrdersIcon />, href: `/orders/${card.id}` });
  }
  if (showScan && canWork && card.status !== "packed" && card.boxesNeeded > 0) {
    // Усі бокси вже видано: пункт потрібен, щоб виправити помилковий скан (D399), тож веде у
    // звичайний сканер із «Поверненням»; сканер із замовлення лише видає (D456).
    const isAllIssued = card.boxesIssued >= card.boxesNeeded;
    items.push({
      label: "Сканувати бокси",
      icon: <ScanIcon />,
      href: isAllIssued ? "/scan" : `/scan?order=${card.id}`,
    });
  }
  if (showMap && card.mapQuery) {
    items.push({ label: "Карта", icon: <PinIcon />, href: mapSearchUrl(card.mapQuery) });
  }
  if (canWork && canEdit) {
    items.push({
      label: "Змінити кг чи коментар",
      icon: <PencilIcon />,
      modal: {
        title: "Змінити кг чи коментар",
        subtitle: `${card.clientName} · № ${card.number ?? "—"}`,
        content: (
          <ProductionEditForm
            orderId={card.id}
            kgToProduce={formatKgPlain(parseDecimal(card.kgToProduce))}
            lines={
              several
                ? card.iceLines.map((line) => ({
                    iceTypeId: line.iceTypeId ?? "",
                    name: line.iceTypeName ?? "Лід",
                    kgToProduce: formatKgPlain(parseDecimal(line.kgToProduce)),
                  }))
                : undefined
            }
            comment={card.comment}
            action={actions.updateOrder}
          />
        ),
      },
    });
    if (card.status === "packed") {
      items.push({
        label: PRODUCTION_BUTTON_LABELS.back,
        icon: <HistoryIcon />,
        hasSeparator: true,
        modal: {
          title: PRODUCTION_BUTTON_LABELS.back,
          subtitle: `${card.clientName} · № ${card.number ?? "—"}`,
          content: (
            <OrderTransitionForm
              orderId={card.id}
              to="confirmed"
              action={actions.transition}
              label={PRODUCTION_BUTTON_LABELS.back}
              needsNote
              noteLabel="Чому повертаєте в роботу"
              isBare
            />
          ),
        },
      });
    }
  }
  return <RowMenu items={items} />;
}
