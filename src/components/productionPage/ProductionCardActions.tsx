"use client";

import { PRODUCTION_BUTTON_LABELS } from "@/constants/production";
import type { OrderStatus } from "@/constants/constants";
import type { FormAction } from "../clientsPage/clientActions";
import OrderTransitionForm from "../ordersPage/OrderTransitionForm";

interface ProductionCardActionsProps {
  orderId: string;
  status: OrderStatus;
  action: FormAction;
  /** Невеликі кнопки за шириною підпису: рядок у вигляді «список» (D318). */
  compact?: boolean;
}

/**
 * Головна кнопка картки цеху: «Запаковано» на всю ширину, один дотик (D384).
 * «Повернути в роботу» запакованого лежить у меню «⋯» (`ProductionMenu`, D73, D343). Це звичайний
 * перехід статусу, права й правила перевіряє сервер.
 */
export default function ProductionCardActions({
  orderId,
  status,
  action,
  compact = false,
}: ProductionCardActionsProps) {
  // «У виробництві» лишилось лише в замовлень, що отримали його до D384.
  if (status === "confirmed" || status === "in_production") {
    return (
      <OrderTransitionForm
        orderId={orderId}
        to="packed"
        action={action}
        label={PRODUCTION_BUTTON_LABELS.done}
        needsNote={false}
        variant="fill"
        size={compact ? "sm" : "lg"}
        fullWidth={!compact}
      />
    );
  }
  return null;
}
