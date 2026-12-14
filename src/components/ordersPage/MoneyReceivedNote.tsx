import type { MoneyReceived } from "@/server/order-received";
import { cn } from "@/utils/cn";
import { formatMoney, formatNumber } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import Text from "../shared/texts/Text";

interface MoneyReceivedNoteProps {
  received: MoneyReceived;
  /** Сума замовлення: з нею порівнюємо часткову оплату. */
  total: string;
  className?: string;
}

/**
 * Позначка поруч зі статусом (D295): гроші вже є, а замовлення ще не «Оплачено». Словами, без
 * платника й призначення платежу.
 */
export default function MoneyReceivedNote({
  received,
  total,
  className = "",
}: MoneyReceivedNoteProps) {
  return (
    <Text as="span" className={cn("font-semibold", className)}>
      {received.full
        ? "гроші отримано"
        : `отримано ${formatNumber(parseDecimal(received.amount))} з ${formatMoney(parseDecimal(total))}`}
    </Text>
  );
}
