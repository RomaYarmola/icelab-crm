import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OrderListRow from "@/components/ordersPage/OrderListRow";
import OrdersList, { canSelectOrders } from "@/components/ordersPage/OrdersList";
import { bulkTargetsFor } from "@/server/order-rules";
import type { OrderListItem } from "@/server/order-views";

/**
 * Групова зміна статусу в списку (D299): що бачить користувач до натискання. Саме натискання й
 * перехід статусів перевіряють tests/server/order-bulk.test.ts і ручна перевірка на екрані.
 */

const item: OrderListItem = {
  id: "order-1",
  number: 7,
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

const filters = {
  day: "today",
  dateFrom: "2026-11-13",
  dateTo: "2026-11-13",
  status: "",
  managerId: "",
  deliveryMethod: "",
  search: "",
} as ComponentProps<typeof OrdersList>["filters"];

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

const list = (props: Partial<ComponentProps<typeof OrdersList>> = {}) =>
  renderToStaticMarkup(
    createElement(OrdersList, {
      initialItems: [item],
      initialHasMore: false,
      filters,
      loadMore: async () => ({ ok: false as const, message: "" }),
      empty: null,
      ...props,
    }),
  );

describe("рядок у режимі вибору", () => {
  const html = (selection?: ComponentProps<typeof OrderListRow>["selection"]) =>
    renderToStaticMarkup(createElement(OrderListRow, { order: item, showDate: false, selection }));

  it("звичайний рядок веде на картку, прапорця немає", () => {
    const markup = html();
    expect(markup).toContain('href="/orders/order-1"');
    expect(markup).not.toContain('type="checkbox"');
  });

  it("у режимі вибору рядок це прапорець, а не посилання; зміст рядка той самий", () => {
    const markup = html({ checked: true, disabled: false, onChange: () => {} });
    expect(markup).not.toContain("href=");
    expect(markup).toContain('type="checkbox"');
    expect(markup).toContain("checked");
    expect(markup).toContain("Тестовий клієнт");
    expect(markup).toContain("Підтверджено");
  });

  it("замовлення, яке групою не змінити, показується вимкненим", () => {
    const markup = html({ checked: false, disabled: true, onChange: () => {} });
    expect(markup).toContain("disabled");
    expect(markup).toContain("opacity-60");
  });
});

describe("список із груповою зміною", () => {
  const bulk = {
    targets: bulkTargetsFor("manager"),
    action: async () => ({ ok: true as const, done: [], failed: [] }),
  };

  it("кнопка «Обрати замовлення» є, коли роль може змінити хоч одне замовлення зі списку", () => {
    // Менеджер підтверджує чернетки й відправляє запаковані, але не передає у виробництво.
    // Кнопка стоїть у рядку вкладок (D324), тож перевіряємо саме правило.
    expect(canSelectOrders([{ ...item, status: "draft" }], bulk)).toBe(true);
    expect(read("src/components/ordersPage/OrdersList.tsx")).toContain("Обрати замовлення");
  });

  it("кнопки немає без груповості (роль без кроків) чи коли змінювати нічого", () => {
    expect(canSelectOrders([{ ...item, status: "draft" }], undefined)).toBe(false);
    expect(canSelectOrders([item], bulk)).toBe(false);
  });

  it("до натискання панелі дій немає, рядки ведуть на картки", () => {
    const markup = list({ bulk, initialItems: [{ ...item, status: "draft" }] });
    expect(markup).not.toContain("Обрано:");
    expect(markup).toContain('href="/orders/order-1"');
  });
});

describe("панель дій", () => {
  it("на телефоні лежить над нижньою панеллю меню й не перекриває її", () => {
    const bar = read("src/components/ordersPage/OrdersBulkBar.tsx");
    expect(bar).toContain("sticky");
    expect(bar).toContain("bottom-[calc(5.5rem+env(safe-area-inset-bottom))]");
    expect(bar).toContain("lg:bottom-4");
  });

  it("сторінка вмикає групову зміну лише ролям, що мають хоч один крок", () => {
    const page = read("src/app/(app)/orders/page.tsx");
    expect(page).toContain("canBulkChange(user.role)");
    expect(page).toContain("bulkTargetsFor(user.role)");
    // Черга з 50 переходів має вкластися в ліміт серверної дії, його задає сторінка.
    expect(page).toMatch(/export const maxDuration = 60;/);
  });
});
