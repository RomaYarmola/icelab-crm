import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  changeOrderPriceAction,
  deleteDraftOrderAction,
  setDepositOutcomeAction,
  setPaymentKindAction,
  transitionOrderAction,
} from "@/app/(app)/orders/actions";
import {
  applyToFollowingAction,
  changeScheduleDaysAction,
  createScheduleAction,
  deleteScheduleAction,
  setSchedulePausedAction,
} from "@/app/(app)/orders/schedule-actions";
import { orderPaymentLinkAction } from "@/app/(app)/orders/payment-link-actions";
import OrderCardContent from "@/components/ordersPage/OrderCardContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { canDeleteDraft, editPolicy, transitionOptions } from "@/server/order-rules";
import {
  createShipmentAction,
  deleteShipmentAction,
  previewShipmentPriceAction,
  refreshShipmentAction,
} from "@/app/(app)/orders/shipment-actions";
import { getShipmentCard } from "@/server/np/shipments";
import { listOrderBoxes } from "@/server/boxes";
import { getSchedule } from "@/server/order-schedules";
import { getOrder } from "@/server/orders";
import { can } from "@/server/permissions";
import { listEntityHistory } from "@/server/audit";
import { getOrderPaymentLink } from "@/server/payment-links";
import { listOrderPayments } from "@/server/payment-views";
import { cashLinkFor } from "@/utils/cashLink";
import { todayIso } from "@/utils/isoDate";

export const metadata: Metadata = { title: "Замовлення" };

/**
 * Картка замовлення. Доступ до розділу закриває layout, права на дані перевіряє `getOrder`: чуже
 * замовлення для ролі з локацією це «не знайдено» (404), а не «заборонено».
 */
export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; saved?: string }>;
}) {
  const { id } = await params;
  // Некоректний ідентифікатор не доходить до бази: тип uuid кинув би помилку замість «не знайдено».
  if (!z.uuid().safeParse(id).success) notFound();

  const user = await requireUser();
  const [order, query] = await Promise.all([getOrder(getDb(), user, id), searchParams]);
  if (!order) notFound();

  const policy = editPolicy(order.status, user.role);
  // Історія змін (D91): лише ролям, що бачать гроші; старший локації й виробництво її не отримують.
  const changeHistory = can(user.role, "order_money", "read")
    ? await listEntityHistory(getDb(), user, { kind: "order", id })
    : null;
  // Бокси замовлення (B9): ролі, що бачать бокси; продати бокс можуть власник і старший локації.
  const boxes = can(user.role, "box_debts_stock", "read")
    ? await listOrderBoxes(getDb(), id)
    : null;
  // Накладна Нової Пошти (B10): власник, менеджер і старший локації (своєї локації).
  const shipmentCard = await getShipmentCard(getDb(), user, id);

  // Платежі з банку (B13): власник і бухгалтер, лише для безготівкових замовлень.
  const bankPayments =
    can(user, "bank_payments", "read") &&
    (order.paymentKind === "fop" || order.paymentKind === "company")
      ? await listOrderPayments(getDb(), user, id)
      : null;

  // Посилання на оплату (D375): одразу після створення й доки замовлення не оплачене.
  const payment = await getOrderPaymentLink(getDb(), user, id);

  // Повтор щотижня (D292): графіки ведуть власник і менеджер.
  const isOffice = user.role === "owner" || user.role === "manager";
  const schedule = isOffice
    ? {
        summary: await getSchedule(getDb(), user, order.scheduleId),
        today: todayIso(),
        actions: {
          create: createScheduleAction,
          applyFollowing: applyToFollowingAction,
          changeDays: changeScheduleDaysAction,
          setPaused: setSchedulePausedAction,
          remove: deleteScheduleAction,
        },
      }
    : null;

  return (
    <OrderCardContent
      order={order}
      schedule={schedule}
      transitions={transitionOptions(order.status, user.role, {
        wasShipped: order.shippedAt !== null,
      })}
      permissions={{
        canOverridePrice: can(user.role, "order_price_override", "write"),
        canDeleteDraft: canDeleteDraft(order.status, user.role),
        canEdit:
          policy.core !== "none" || policy.produce || policy.comment || policy.internalComment,
        canSetPaymentKind: user.role === "owner" && order.paymentKind === "unknown",
        canSettleDeposit:
          (user.role === "owner" || user.role === "manager") && order.status !== "cancelled",
      }}
      cashHref={cashLinkFor(user.role, order)}
      changeHistory={changeHistory}
      boxes={boxes}
      bankPayments={bankPayments}
      paymentLink={payment ? { payment, action: orderPaymentLinkAction } : null}
      shipment={
        shipmentCard
          ? {
              card: shipmentCard,
              actions: {
                create: createShipmentAction,
                price: previewShipmentPriceAction,
                remove: deleteShipmentAction,
                refresh: refreshShipmentAction,
              },
            }
          : null
      }
      notice={query.created ? "created" : query.saved ? "saved" : undefined}
      actions={{
        transition: transitionOrderAction,
        changePrice: changeOrderPriceAction,
        remove: deleteDraftOrderAction,
        setPaymentKind: setPaymentKindAction,
        setDepositOutcome: setDepositOutcomeAction,
      }}
    />
  );
}
