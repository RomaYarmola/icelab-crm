import type { ReactNode } from "react";
import { PAYMENT_MATCH_STATUS_LABELS, PAYMENT_RULE_LABELS } from "@/server/audit-labels";
import type { PaymentView } from "@/server/payment-views";
import { formatDateTime } from "@/utils/formatDate";
import { formatMoney } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import Tag, { type TagVariant } from "../shared/chips/Tag";
import PaymentsIcon from "../shared/icons/PaymentsIcon";
import RowItem from "../shared/rowList/RowItem";

interface PaymentCardProps {
  payment: PaymentView;
  /** Головна дія («Зіставити»): у рядку праворуч, у картці на всю ширину (D343). */
  action?: ReactNode;
  /** Кнопка «⋯» з рідкісними діями («Ігнорувати платіж», D343). */
  menu?: ReactNode;
  /** Форми під рядком на всю ширину (повернути, скасувати зіставлення). */
  children?: ReactNode;
}

const STATUS_VARIANTS: Record<PaymentView["matchStatus"], TagVariant> = {
  unmatched: "amber",
  auto: "green",
  manual: "green",
  ignored: "neutral",
};

/** Опис операції без «Від: <платник>», який лише повторює назву платника над ним. */
function describePurpose(description: string | null, counterName: string | null): string | null {
  if (!description) return null;
  const from = description.match(/^Від:\s*(.+)$/);
  if (from) return null;
  return counterName && description === counterName ? null : description;
}

/**
 * Платіж на екрані «Оплати» рядком спільного списку (D318): платник, дата, коментар, замовлення, на
 * які його розкладено, сума праворуч і статус зіставлення словом. Використовують і «Виписка», і
 * «Нерозпізнані».
 */
export default function PaymentCard({ payment, action, menu, children }: PaymentCardProps) {
  const unallocated = parseDecimal(payment.unallocated);
  const partial = payment.matches.length > 0 && unallocated > 0;
  // Як у прототипі (D326, D348): платник, одним рядком призначення, під ним дата й час. Опис
  // операції банку («Від: …») лише тоді, коли коментаря немає: зазвичай він повторює платника.
  const lines: ReactNode[] = [];
  const purpose = payment.comment || describePurpose(payment.description, payment.counterName);
  if (purpose) lines.push(purpose);
  lines.push(
    `${formatDateTime(payment.occurredAt)}${payment.importedVia === "file" ? " · з файла виписки" : ""}`,
  );
  for (const match of payment.matches) {
    lines.push(
      <>
        Замовлення № {match.orderNumber ?? "—"} · {match.clientName} ·{" "}
        <b className="font-semibold text-navy">{formatMoney(parseDecimal(match.amount))}</b> (
        {PAYMENT_RULE_LABELS[match.rule]})
      </>,
    );
  }
  if (payment.matchStatus === "ignored" && payment.ignoredReason) {
    lines.push(`Ігноровано: ${payment.ignoredReason}`);
  }

  return (
    <RowItem
      id={`payment-${payment.id}`}
      avatar={<PaymentsIcon className="size-4.5" />}
      title={payment.counterName ?? "Платник невідомий"}
      lines={lines}
      end={{ value: formatMoney(parseDecimal(payment.amount)) }}
      side={
        <>
          <Tag variant={STATUS_VARIANTS[payment.matchStatus]}>
            {PAYMENT_MATCH_STATUS_LABELS[payment.matchStatus]}
          </Tag>
          {partial ? <Tag variant="amber">Ще не розкладено: {formatMoney(unallocated)}</Tag> : null}
        </>
      }
      action={action}
      menu={menu}
      below={children}
    />
  );
}
