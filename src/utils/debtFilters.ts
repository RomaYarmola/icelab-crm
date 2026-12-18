import type { ClientDebt } from "@/server/payment-views";
import { parseDecimal } from "./orderMath";

/**
 * Пошук і фільтри вкладки «Борги» в адресі сторінки, як у «Замовленнях»: посилання можна надіслати,
 * «Назад» повертає попередній вибір. Борги приходять цілком, тож фільтруємо на місці.
 */
export const DEBT_PARAMS = {
  search: "q",
  client: "debtClient",
  payment: "debtPay",
  delivery: "debtDelivery",
} as const;

export type DebtFilters = {
  search: string;
  clientId: string;
  paymentKind: string;
  deliveryMethod: string;
};

export function readDebtFilters(params: { get(name: string): string | null }): DebtFilters {
  return {
    search: (params.get(DEBT_PARAMS.search) ?? "").trim(),
    clientId: params.get(DEBT_PARAMS.client) ?? "",
    paymentKind: params.get(DEBT_PARAMS.payment) ?? "",
    deliveryMethod: params.get(DEBT_PARAMS.delivery) ?? "",
  };
}

/** Скільки фільтрів у вікні «Фільтри» увімкнено (пошук окремо). */
export function countDebtFilters(filters: DebtFilters): number {
  return [filters.clientId, filters.paymentKind, filters.deliveryMethod].filter(Boolean).length;
}

export function hasDebtSearch(filters: DebtFilters): boolean {
  return filters.search !== "" || countDebtFilters(filters) > 0;
}

/**
 * Боржники за пошуком і фільтрами. Пошук: назва чи код клієнта або номер замовлення. Фільтри
 * способу оплати й доставки залишають лише відповідні замовлення, і борг клієнта рахується з них.
 */
export function filterDebts(debts: ClientDebt[], filters: DebtFilters): ClientDebt[] {
  const query = filters.search.toLocaleLowerCase("uk");
  const result: ClientDebt[] = [];
  for (const debt of debts) {
    if (filters.clientId && debt.clientId !== filters.clientId) continue;
    const isClientMatch =
      query === "" ||
      debt.clientName.toLocaleLowerCase("uk").includes(query) ||
      debt.clientCode.toLocaleLowerCase("uk").includes(query);
    const orders = debt.orders.filter(
      (order) =>
        (!filters.paymentKind || order.paymentKind === filters.paymentKind) &&
        (!filters.deliveryMethod || order.deliveryMethod === filters.deliveryMethod) &&
        (isClientMatch || String(order.number ?? "").includes(query)),
    );
    if (orders.length === 0) continue;
    if (orders.length === debt.orders.length) {
      result.push(debt);
      continue;
    }
    // У копійках, щоб сума часток не мала хвоста з плаваючою комою.
    const kopecks = orders.reduce(
      (sum, order) => sum + Math.round(parseDecimal(order.remaining) * 100),
      0,
    );
    result.push({ ...debt, orders, total: (kopecks / 100).toFixed(2) });
  }
  return result;
}
