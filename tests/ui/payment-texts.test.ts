import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import OrderPaymentKindForm from "@/components/ordersPage/OrderPaymentKindForm";
import DebtsTab, { DebtDetails } from "@/components/paymentsPage/DebtsTab";
import { editPolicy } from "@/server/order-rules";
import type { ClientDebt, DebtOrder } from "@/server/payment-views";
import { INITIAL_FORM_STATE } from "@/utils/formState";

// Вкладка «Борги» читає пошук і фільтри з адреси: тут сторінка без них.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/payments",
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const debtOrder = (number: number, paymentKind: DebtOrder["paymentKind"]): DebtOrder => ({
  id: `order-${number}`,
  number,
  orderDate: "2026-12-07",
  remaining: "800.00",
  days: 1,
  deliveryMethod: "pickup",
  paymentKind,
});

describe("тексти про спосіб оплати", () => {
  it("«Борги»: ФОП і ТОВ великими літерами, решта малими", () => {
    const debt: ClientDebt = {
      clientId: "client",
      clientName: "Тестовий клієнт",
      clientCode: "ТК1",
      total: "3200.00",
      orders: [
        debtOrder(1, "fop"),
        debtOrder(2, "company"),
        debtOrder(3, "cash"),
        debtOrder(4, "unknown"),
      ],
    };
    // Замовлення з підписом способу оплати у вікні «Борг: клієнт» (D321).
    const html = renderToStaticMarkup(
      createElement(DebtDetails, { debt, requisites: null, createLinks: null }),
    ).replaceAll("<!-- -->", "");

    for (const label of ["ФОП", "ТОВ", "готівка", "не вказано"]) {
      expect(html).toContain(`оплата: ${label}</span>`);
    }
    // На самій вкладці підсумок і картка боржника з номерами замовлень.
    const tab = renderToStaticMarkup(
      createElement(DebtsTab, { debts: [debt], requisites: null, debtDays: 1, createLinks: null }),
    ).replaceAll("<!-- -->", "");
    expect(tab).toContain("Боржників");
    expect(tab).toContain("№ 4");
  });

  it("підказка «Вказати спосіб оплати» каже правду: після відправки його не змінити (D58)", () => {
    const html = renderToStaticMarkup(
      createElement(OrderPaymentKindForm, {
        orderId: "order",
        action: async () => INITIAL_FORM_STATE,
      }),
    );

    expect(html).toContain(
      "У замовленні спосіб оплати не вказали. Виберіть уважно: після відправки замовлення змінити його вже не можна.",
    );
    for (const status of ["shipped", "paid", "closed"] as const) {
      expect(editPolicy(status, "owner").core, status).toBe("none");
    }
  });
});
