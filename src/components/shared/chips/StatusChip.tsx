import { type OrderDeliveryMethod, OrderStatus, orderStatusLabel } from "@/constants/constants";
import { cn } from "@/utils/cn";

interface StatusChipProps {
  status: OrderStatus;
  /** Спосіб доставки: для «Відправлено» дає «Доставлено» чи «Видано» (D367). */
  deliveryMethod?: OrderDeliveryMethod | null;
  /** `sm`: дрібніша, в один рядок з іншими мітками на телефоні (D404), як `Tag size="sm"`. */
  size?: "md" | "sm";
  className?: string;
}

/** Класи записані повністю, щоб Tailwind їх знайшов. Кольори: --color-status-* у globals.css. */
const statusClasses: Record<OrderStatus, string> = {
  draft: "bg-status-draft text-status-draft-text ring-1 ring-grey-field ring-inset",
  confirmed: "bg-status-confirmed text-status-confirmed-text",
  in_production: "bg-status-in-production text-status-in-production-text",
  packed: "bg-status-packed text-status-packed-text",
  shipped: "bg-status-shipped text-status-shipped-text",
  paid: "bg-status-paid text-status-paid-text",
  closed: "bg-status-closed text-status-closed-text",
  cancelled: "bg-status-cancelled text-status-cancelled-text line-through",
};

/** Статус замовлення: «таблетка» з крапкою. Завжди підписаний словом, не лише кольором (вимога ТЗ). */
export default function StatusChip({
  status,
  deliveryMethod,
  size = "md",
  className = "",
}: StatusChipProps) {
  return (
    <span
      className={cn(
        "inline-flex h-6.5 items-center gap-1.75 rounded-full pr-2.75 pl-2.5 align-middle text-small font-semibold whitespace-nowrap before:size-1.5 before:shrink-0 before:rounded-full before:bg-current",
        size === "sm" && "h-5 gap-1 pr-2 pl-1.75 text-nav",
        statusClasses[status],
        className,
      )}
    >
      {orderStatusLabel(status, deliveryMethod)}
    </span>
  );
}
