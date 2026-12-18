import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  clientAddressesAction,
  clientContactAction,
  clientRentPriceAction,
  clientOwnBoxesAction,
  createOrderAction,
  findDuplicateOrdersAction,
  orderPricingAction,
  repeatLastOrderAction,
  searchClientsForOrderAction,
} from "@/app/(app)/orders/actions";
import OrderFormContent from "@/components/ordersPage/OrderFormContent";
import { buildCreateDefaults } from "@/components/ordersPage/orderFormDefaults";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getClientFormOptions } from "@/server/client-options";
import { getClient } from "@/server/clients";
import { getLocationFilter } from "@/server/location-filter";
import { listActiveLocations } from "@/server/locations";
import { paymentKindForClient } from "@/constants/orders";
import { minOrderDate } from "@/server/order-manual-rules";
import { getOrderFormPrices, lastSourceIdOf } from "@/server/order-form";
import { can } from "@/server/permissions";
import { addDays, isIsoDate, todayIso } from "@/utils/isoDate";

export const metadata: Metadata = { title: "Нове замовлення" };

/**
 * Створення замовлення. Лише власник і менеджер: решту повертаємо до списку. Клієнта можна вибрати
 * наперед (`?client=`), дату теж (`?date=`). Локація за замовчуванням: вибрана в шапці, інакше перша.
 */
export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; date?: string }>;
}) {
  const user = await requireUser();
  if (!can(user.role, "orders", "write") || (user.role !== "owner" && user.role !== "manager")) {
    redirect("/orders");
  }

  const db = getDb();
  const [query, options, locations, locationFilter, prices] = await Promise.all([
    searchParams,
    getClientFormOptions(db, user),
    listActiveLocations(db),
    getLocationFilter(),
    getOrderFormPrices(db, user),
  ]);

  const clientId = z.uuid().safeParse(query.client).success ? query.client! : null;
  const preselected = clientId ? await getClient(db, user, clientId) : null;
  // Дата за замовчуванням завтра (ТЗ 6.3, D260), джерело як в останньому замовленні цього менеджера.
  const tomorrow = addDays(todayIso(), 1);
  const sourceId = await lastSourceIdOf(
    db,
    user,
    options.sources.map((source) => source.id),
  );
  const client = preselected && !preselected.isDeleted ? preselected : null;
  const locationId = locationFilter.selectedId ?? user.locationId ?? locations[0]?.id ?? "";

  return (
    <OrderFormContent
      mode="create"
      options={{
        locations,
        iceTypes: options.iceTypes,
        sources: options.sources,
        boxTypes: options.boxTypes,
        ...prices,
      }}
      defaults={buildCreateDefaults({
        date: query.date && isIsoDate(query.date) ? query.date : tomorrow,
        locationId,
        sourceId,
        paymentKind: paymentKindForClient(client ?? {}),
      })}
      initialClient={
        client
          ? {
              id: client.id,
              code: client.code,
              name: client.name,
              legalType: client.legalType,
              usualPaymentKind: client.usualPaymentKind,
            }
          : null
      }
      minDate={minOrderDate(user.role)}
      canSeeInternal
      canSeeMoney
      actions={{
        submit: createOrderAction,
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
