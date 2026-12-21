import Link from "next/link";
import { INLINE_HINTS } from "@/constants/hints";
import type { AuditPage } from "@/server/audit";
import type { OrderCardView } from "@/server/order-views";
import type { TransitionOption } from "@/server/order-rules";
import { formatIsoDate } from "@/utils/isoDate";
import type { OrderBox } from "@/server/boxes";
import EntityHistory from "../auditPage/EntityHistory";
import OrderBoxes from "../boxesPage/OrderBoxes";
import type { ShipmentCard } from "@/server/np/shipments";
import DeleteRecordForm from "../clientsPage/DeleteRecordForm";
import StatusChip from "../shared/chips/StatusChip";
import ButtonLink from "../shared/buttons/ButtonLink";
import ListBackLink from "../shared/links/ListBackLink";
import MainLink from "../shared/links/MainLink";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import MoneyReceivedNote from "./MoneyReceivedNote";
import type { OrderPaymentLinkResult } from "@/app/(app)/orders/payment-link-actions";
import type { OrderPaymentLinkView } from "@/server/payment-links";
import type { OrderCardActions } from "./orderActions";
import OrderHistory from "./OrderHistory";
import OrderPaymentLink from "./OrderPaymentLink";
import OrderPayments, { type OrderPaymentView } from "./OrderPayments";
import OrderShipment, { type ShipmentActions } from "./OrderShipment";
import OrderDeposit from "./OrderDeposit";
import OrderItemsList from "./OrderItemsList";
import OrderPaymentKindForm from "./OrderPaymentKindForm";
import OrderPriceForm from "./OrderPriceForm";
import OrderSchedule, { type OrderScheduleProps } from "./OrderSchedule";
import OrderSummary from "./OrderSummary";
import OrderTransitions from "./OrderTransitions";

interface OrderCardContentProps {
  order: OrderCardView;
  /** Кнопки переходів, доступні ролі (D51). */
  transitions: TransitionOption[];
  permissions: {
    /** Власник змінює ціну підтвердженого замовлення (D52). */
    canOverridePrice: boolean;
    /** Власник і менеджер видаляють чернетку (D58). */
    canDeleteDraft: boolean;
    /** Роль може змінювати щось у замовленні (кнопка «Змінити»). */
    canEdit: boolean;
    /** Власник дозаповнює спосіб оплати замовлення з «Не вказано» (D258). */
    canSetPaymentKind?: boolean;
    /** Власник і менеджер позначають, чим закінчилась застава (D365). */
    canSettleDeposit?: boolean;
  };
  actions: OrderCardActions;
  /** Посилання «Готівка» на екран готівки (ролі, що читають готівку, по готівкових замовленнях). */
  cashHref?: string | null;
  /** Історія змін замовлення (D91): лише ролі, що бачать гроші (власник, менеджер, бухгалтер). */
  changeHistory?: AuditPage | null;
  /** Бокси замовлення з кодами (ролі, що бачать бокси) і дія «Продати бокс» (власник, старший локації). */
  boxes?: OrderBox[] | null;
  /** Блок «Нова Пошта» (B10): лише ролі з правом на накладні й замовлення зі способом «Нова Пошта». */
  shipment?: { card: ShipmentCard; actions: ShipmentActions } | null;
  /** Платежі з банку (B13): лише власник і бухгалтер, для безготівкових замовлень. */
  bankPayments?: OrderPaymentView[] | null;
  /** Посилання на оплату (D375): неоплачене замовлення ФОП, право `order_payment_link`. */
  paymentLink?: {
    payment: OrderPaymentLinkView;
    action: (orderId: string) => Promise<OrderPaymentLinkResult>;
  } | null;
  /** Замовлення щойно створено чи змінено: показуємо підтвердження. */
  notice?: "created" | "saved";
  /** Повтор щотижня (D292): лише власник і менеджер. */
  schedule?: OrderScheduleProps | null;
}

/**
 * Картка замовлення: заголовок зі статусом, кнопки переходів, основні дані, позиції із сумою,
 * історія статусів. Гроші (ціни, суми, зміни ціни) є лише в ролей, яким їх віддав сервер.
 */
export default function OrderCardContent({
  order,
  transitions,
  permissions,
  actions,
  cashHref,
  changeHistory,
  boxes,
  shipment,
  bankPayments,
  paymentLink,
  notice,
  schedule,
}: OrderCardContentProps) {
  const isCancelled = order.status === "cancelled";
  const canChangePrice =
    permissions.canOverridePrice &&
    order.pricePerKgSnapshot != null &&
    !isCancelled &&
    order.status !== "closed";

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <ListBackLink list="orders">Замовлення</ListBackLink>

      {notice === "created" && order.status === "draft" ? (
        <Notification variant="success">Замовлення створено як чернетку.</Notification>
      ) : null}
      {notice === "saved" ? <Notification variant="success">Зміни збережено.</Notification> : null}
      {isCancelled ? (
        <Notification variant="warning">
          Замовлення скасовано{order.cancelReason ? `: ${order.cancelReason}` : ""}.{" "}
          {order.duplicateOf ? (
            <>
              Це дубль{" "}
              <Link href={`/orders/${order.duplicateOf}`} className="font-semibold underline">
                першого замовлення
              </Link>
              .
            </>
          ) : null}
        </Notification>
      ) : null}

      <section aria-labelledby="order-title" className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <SectionTitle id="order-title" className="min-w-0 break-words">
            Замовлення № {order.number ?? "—"}
          </SectionTitle>
          <StatusChip
            status={order.status}
            deliveryMethod={order.deliveryMethod}
            className="shrink-0"
          />
        </div>
        <Text variant="muted">
          <MainLink href={`/clients/${order.clientId}`}>
            {order.clientCode} · {order.clientName}
          </MainLink>
          {" · "}
          {formatIsoDate(order.orderDate)}
        </Text>
        {order.moneyReceived && order.total !== undefined ? (
          <MoneyReceivedNote received={order.moneyReceived} total={order.total} />
        ) : null}
      </section>

      {paymentLink ? (
        // Ключ за сумою: після зміни ціни старе посилання не лишається на екрані.
        <OrderPaymentLink
          key={paymentLink.payment.remaining}
          orderId={order.id}
          payment={paymentLink.payment}
          action={paymentLink.action}
        />
      ) : null}
      <OrderTransitions
        orderId={order.id}
        options={transitions}
        deliveryMethod={order.deliveryMethod}
        action={actions.transition}
      />
      {cashHref ? (
        <ButtonLink href={cashHref} variant="outline" fullWidth>
          Готівка
        </ButtonLink>
      ) : null}
      {permissions.canEdit ? (
        <ButtonLink href={`/orders/${order.id}/edit`} variant="outline" fullWidth>
          Змінити замовлення
        </ButtonLink>
      ) : null}
      {schedule ? (
        <OrderSchedule
          orderId={order.id}
          orderDate={order.orderDate}
          status={order.status}
          {...schedule}
        />
      ) : null}

      <OrderSummary order={order} />

      <OrderItemsList
        items={order.items}
        total={order.total}
        lockedPrice={order.pricePerKgSnapshot}
        priceChanges={order.priceChanges}
      />
      {order.deposit ? (
        <OrderDeposit
          orderId={order.id}
          deposit={order.deposit}
          action={permissions.canSettleDeposit ? (actions.setDepositOutcome ?? null) : null}
        />
      ) : null}
      {boxes ? <OrderBoxes boxes={boxes} /> : null}
      {shipment ? (
        <OrderShipment orderId={order.id} card={shipment.card} actions={shipment.actions} />
      ) : null}
      {bankPayments ? <OrderPayments payments={bankPayments} /> : null}
      {canChangePrice ? (
        <OrderPriceForm
          orderId={order.id}
          lines={order.iceLines.flatMap((line) =>
            line.itemId ? [{ itemId: line.itemId, name: line.iceTypeName ?? "Лід" }] : [],
          )}
          action={actions.changePrice}
        />
      ) : null}
      {permissions.canSetPaymentKind && actions.setPaymentKind ? (
        <OrderPaymentKindForm orderId={order.id} action={actions.setPaymentKind} />
      ) : null}

      <OrderHistory history={order.history} deliveryMethod={order.deliveryMethod} />
      {changeHistory ? (
        <EntityHistory
          page={changeHistory}
          titleId="order-change-history"
          description={INLINE_HINTS.orderChangeHistory}
        />
      ) : null}

      {permissions.canDeleteDraft ? (
        <DeleteRecordForm
          action={actions.remove}
          id={order.id}
          summary="Видалити чернетку"
          warning="Чернетку буде видалено зі списку. Підтверджені замовлення не видаляють, а скасовують."
        />
      ) : null}
    </div>
  );
}
