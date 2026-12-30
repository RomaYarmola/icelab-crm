import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OrderListRow from "@/components/ordersPage/OrderListRow";
import OrdersMobileTable from "@/components/ordersPage/OrdersMobileTable";
import OrdersTable from "@/components/ordersPage/OrdersTable";
import type { orders } from "@/db/schema";
import { type OrderListItem, toOrderListItem } from "@/server/order-views";

const shippedAt = new Date("2026-12-25T10:00:00Z");

const item = (
  overrides: Partial<typeof orders.$inferSelect>,
  role: Parameters<typeof toOrderListItem>[2] = "owner",
): OrderListItem =>
  toOrderListItem(
    {
      id: "order-1",
      number: 1,
      clientId: "client-1",
      locationId: "location-1",
      status: "paid",
      orderDate: "2026-12-25",
      kgSold: "10.000",
      kgToProduce: "10.000",
      deliveryMethod: "np",
      paymentKind: "fop",
      total: "650.00",
      scheduleDate: null,
      shippedAt,
      ...overrides,
    } as typeof orders.$inferSelect,
    { clientCode: "ТК1", clientName: "Тест", locationName: "Львів", iceTypeName: "16 мм" },
    role,
  );

const text = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(element)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("«Відправлено» поруч з «Оплачено» (D405)", () => {
  it("видно в картках, у таблиці й на телефоні", () => {
    const order = item({});
    for (const view of [
      createElement(OrderListRow, { order, showDate: false }),
      createElement(OrdersTable, { orders: [order] }),
      createElement(OrdersMobileTable, { orders: [order] }),
    ]) {
      expect(text(view)).toContain("Оплачено Відправлено");
    }
  });

  it("закрите теж, а слово залежить від способу доставки", () => {
    const row = (overrides: Parameters<typeof item>[0]) =>
      text(createElement(OrderListRow, { order: item(overrides), showDate: false }));
    expect(row({ status: "closed" })).toContain("Закрито Відправлено");
    expect(row({ deliveryMethod: "our_delivery" })).toContain("Оплачено Доставлено");
    expect(row({ deliveryMethod: "pickup" })).toContain("Оплачено Видано");
  });

  it("без відправлення мітки немає, а «Відправлено» не повторюється", () => {
    expect(item({ shippedAt: null })).not.toHaveProperty("isShipped");
    expect(item({ status: "shipped" })).not.toHaveProperty("isShipped");
    expect(item({ status: "packed", shippedAt: null })).not.toHaveProperty("isShipped");
  });
});

describe("мітка оплати в таблиці старшого локації (D460)", () => {
  it("стоїть під статусом, окремої колонки «Оплата» немає", () => {
    const order = item(
      { status: "confirmed", deliveryMethod: "pickup", shippedAt: null },
      "location_lead",
    );
    const table = text(createElement(OrdersTable, { orders: [order] }));
    expect(table).toContain("Доставка Статус");
    expect(table).not.toContain("Статус Оплата");
    expect(table).toContain("Підтверджено Не оплачено, ФОП");
  });
});
