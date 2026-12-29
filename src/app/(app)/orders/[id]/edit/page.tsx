import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import {
  clientAddressesAction,
  clientContactAction,
  clientRentPriceAction,
  clientOwnBoxesAction,
  findDuplicateOrdersAction,
  orderPricingAction,
  repeatLastOrderAction,
  searchClientsForOrderAction,
  updateOrderAction,
} from "@/app/(app)/orders/actions";
import OrderFormContent from "@/components/ordersPage/OrderFormContent";
import { buildEditDefaults } from "@/components/ordersPage/orderFormDefaults";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getOrderFormPrices } from "@/server/order-form";
import { getClientFormOptions } from "@/server/client-options";
import { loadDraftWarehouse } from "@/server/intake/draft-warehouse";
import { loadDraftForNewClient } from "@/server/intake/new-client";
import { listActiveLocations } from "@/server/locations";
import { editPolicy } from "@/server/order-rules";
import { getEditProduceContext, getOrder } from "@/server/orders";
import { can } from "@/server/permissions";

export const metadata: Metadata = { title: "Змінити замовлення" };

/**
 * Зміна замовлення за правилами D58: що можна змінювати, залежить від статусу й ролі. Якщо роль
 * нічого змінювати не може (наприклад, замовлення закрите), повертаємо на картку.
 */
export default async function EditOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ client?: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const user = await requireUser();
  const db = getDb();
  const order = await getOrder(db, user, id);
  if (!order) notFound();

  const policy = editPolicy(order.status, user.role);
  if (policy.core === "none" && !policy.produce && !policy.comment && !policy.internalComment) {
    redirect(`/orders/${id}`);
  }

  const [options, locations, prices, produce] = await Promise.all([
    // Приховані значення довідників, що вже стоять у замовленні, лишаються у виборі (D247).
    getClientFormOptions(db, user, [
      order.iceTypeId,
      ...order.iceLines.map((line) => line.iceTypeId),
      order.sourceId,
      ...order.boxLines.map((line) => line.boxTypeId),
    ]),
    listActiveLocations(db),
    getOrderFormPrices(
      db,
      user,
      order.items.flatMap((item) => (item.productId ? [item.productId] : [])),
    ),
    getEditProduceContext(db, user, order.id),
  ]);
  // Чернетка з «Новим клієнтом»: його створюють із даних заявки (D294).
  const needsClient =
    order.status === "draft" &&
    can(user.role, "clients", "write") &&
    (await loadDraftForNewClient(db, user, id)).state === "ready";
  const clientCreated = (await searchParams)?.client === "created" && !needsClient;
  // Поточна ціна за кг для підказки: лише тим, хто бачить гроші (позиція «Лід» без ціни не прийшла б).
  const currentPrice =
    order.pricePerKgSnapshot ?? order.items.find((item) => item.kind === "ice")?.price ?? null;
  // Записані ціни інших видів льоду (D269): теж лише тим, хто бачить гроші.
  const currentIcePrices = Object.fromEntries(
    order.iceLines
      .slice(1)
      .flatMap((line) =>
        line.iceTypeId && line.price !== undefined ? [[line.iceTypeId, line.price]] : [],
      ),
  );

  return (
    <OrderFormContent
      mode="edit"
      orderId={order.id}
      orderNumber={order.number}
      options={{
        locations,
        iceTypes: options.iceTypes,
        sources: options.sources,
        boxTypes: options.boxTypes,
        ...prices,
      }}
      defaults={buildEditDefaults(order, prices.products)}
      initialClient={{ id: order.clientId, code: order.clientCode, name: order.clientName }}
      newClientHref={needsClient ? `/clients/new?draft=${order.id}` : undefined}
      notice={
        clientCreated
          ? "Клієнта створено й додано в чернетку. Перевірте решту полів і збережіть."
          : undefined
      }
      draftWarehouse={order.status === "draft" ? await loadDraftWarehouse(db, id) : null}
      policy={policy}
      currentPrice={currentPrice}
      currentIcePrices={currentIcePrices}
      produce={produce}
      canSeeInternal={order.internalComment !== undefined}
      canSeeMoney={can(user.role, "order_money", "read")}
      actions={{
        submit: updateOrderAction,
        searchClients: searchClientsForOrderAction,
        clientAddresses: clientAddressesAction,
        clientContact: clientContactAction,
        clientRentPrice: clientRentPriceAction,
        clientOwnBoxes: clientOwnBoxesAction,
        pricing: orderPricingAction,
        findDuplicates: findDuplicateOrdersAction,
        repeatLast: repeatLastOrderAction,
      }}
    />
  );
}
