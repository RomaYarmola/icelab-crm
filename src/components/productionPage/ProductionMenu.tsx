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
  /** Показати «Карта» (у картці; у рядку списку кнопок дзвінка й маршруту немає). */
  showMap?: boolean;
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
  actions,
}: ProductionMenuProps) {
  const several = card.iceLines.length > 1;
  const items: RowMenuItem[] = [];
  // Роль «Виробництво» замовлень не відкриває (лише кнопки цеху); старший локації й власник можуть.
  if (canEdit || !canWork) {
    items.push({ label: "Відкрити замовлення", icon: <OrdersIcon />, href: `/orders/${card.id}` });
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
              to="in_production"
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
