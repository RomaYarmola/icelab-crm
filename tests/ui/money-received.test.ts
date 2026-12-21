import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OrderListRow from "@/components/ordersPage/OrderListRow";
import { SCREEN_HINTS } from "@/constants/hints";
import type { OrderListItem } from "@/server/order-views";

const item: OrderListItem = {
  id: "order-1",
  number: 1,
  clientId: "client-1",
  clientCode: "ТК1",
  clientName: "Тестовий клієнт",
  locationId: "location-1",
  locationName: "Київ",
  status: "confirmed",
  orderDate: "2026-11-13",
  iceTypeName: "16 мм",
  kgSold: "30.000",
  kgToProduce: "30.000",
  deliveryMethod: "pickup",
  total: "2250.00",
};

/** Текст рядка списку; нерозривні пробіли в сумах замінені звичайними. */
const rowText = (order: OrderListItem) =>
  renderToStaticMarkup(createElement(OrderListRow, { order, showDate: false }))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("позначка про отримані гроші (D295)", () => {
  it("уся сума: «гроші отримано» поруч зі статусом «Підтверджено»", () => {
    const text = rowText({ ...item, moneyReceived: { amount: "2250.00", full: true } });
    expect(text).toContain("Підтверджено гроші отримано");
  });

  it("частина суми: скільки з скількох", () => {
    const text = rowText({ ...item, moneyReceived: { amount: "500.00", full: false } });
    expect(text).toContain("отримано 500 з 2 250 ₴");
  });

  it("без поля від сервера чи без суми замовлення позначки немає", () => {
    expect(rowText(item)).not.toContain("отримано");
    const hidden = { ...item, total: undefined, moneyReceived: { amount: "1.00", full: false } };
    expect(rowText(hidden)).not.toContain("отримано");
  });

  it("старший локації: мітка без суми замовлення, для готівки скільки взяти (D377)", () => {
    const lead = { ...item, total: undefined };
    const text = (payMark: OrderListItem["payMark"]) => rowText({ ...lead, payMark });
    expect(text({ state: "paid", kind: "fop" })).toContain("Гроші отримано");
    expect(text({ state: "unpaid", kind: "company" })).toContain("Не оплачено, ТОВ");
    expect(text({ state: "unpaid", kind: "cash", cashDue: "2250.00" })).toContain(
      "Взяти готівкою 2 250 ₴",
    );
    expect(text({ state: "partial", kind: "cash", cashDue: "1250.00" })).toContain(
      "Частково, ще 1 250 ₴",
    );
  });

  it("«Що означають статуси» пояснює позначку тими самими словами", () => {
    const paid = SCREEN_HINTS.orderStatuses.items.find((entry) => entry.term === "Оплачено")!;
    expect(paid.text).toContain("«гроші отримано»");
    expect(paid.text).toContain("з банку");
  });
});
