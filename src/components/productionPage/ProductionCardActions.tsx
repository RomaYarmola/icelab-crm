"use client";

import { orderStatusLabel } from "@/constants/constants";
import { PRODUCTION_BUTTON_LABELS } from "@/constants/production";
import type { ProductionCard } from "@/server/production";
import type { FormAction } from "../clientsPage/clientActions";
import OrderTransitionForm from "../ordersPage/OrderTransitionForm";

interface ProductionCardActionsProps {
  card: Pick<ProductionCard, "id" | "status" | "deliveryMethod">;
  /** Старший локації й власник: «Видано» й «Доставлено» для запакованого (D385, D392). */
  canEdit: boolean;
  action: FormAction;
  /** Невеликі кнопки за шириною підпису: рядок у вигляді «список» (D318). */
  compact?: boolean;
  /** Кругла галочка без підпису: картка на телефоні (D404). */
  isIcon?: boolean;
}

/**
 * Чи завершують замовлення з цього екрана: запакований самовивіз (D385) і власна доставка (D392).
 * Нову Пошту позначає трекінг.
 */
function canHandOver(
  card: Pick<ProductionCard, "status" | "deliveryMethod">,
  canEdit: boolean,
): boolean {
  return (
    canEdit &&
    card.status === "packed" &&
    (card.deliveryMethod === "pickup" || card.deliveryMethod === "our_delivery")
  );
}

/**
 * Головна кнопка картки цеху: «Запаковано» на всю ширину, один дотик (D384).
 * Запакований самовивіз має «Видано» (D385), власна доставка «Доставлено» (D392), щоб не відкривати замовлення.
 * «Повернути в роботу» запакованого лежить у меню «⋯» (`ProductionMenu`, D73, D343). Це звичайний
 * перехід статусу, права й правила перевіряє сервер.
 */
export default function ProductionCardActions({
  card,
  canEdit,
  action,
  compact = false,
  isIcon = false,
}: ProductionCardActionsProps) {
  // «У виробництві» лишилось лише в замовлень, що отримали його до D384.
  if (card.status === "confirmed" || card.status === "in_production") {
    return (
      <OrderTransitionForm
        orderId={card.id}
        to="packed"
        action={action}
        label={PRODUCTION_BUTTON_LABELS.done}
        needsNote={false}
        variant="fill"
        size={compact ? "sm" : "lg"}
        fullWidth={!compact}
        isIcon={isIcon}
      />
    );
  }
  if (canHandOver(card, canEdit)) {
    return (
      <OrderTransitionForm
        orderId={card.id}
        to="shipped"
        action={action}
        label={orderStatusLabel("shipped", card.deliveryMethod)}
        needsNote={false}
        variant="outline"
        size={compact ? "sm" : "lg"}
        fullWidth={!compact}
        isIcon={isIcon}
      />
    );
  }
  return null;
}
