import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import OrderForm from "@/components/ordersPage/OrderForm";
import { buildCreateDefaults } from "@/components/ordersPage/orderFormDefaults";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, refresh() {} }),
  usePathname: () => "/orders",
  useSearchParams: () => new URLSearchParams(),
}));

/** Відділення, яке бот знайшов за заявкою, видно у формі чернетки ще до «Підтвердити» (D403). */
describe("форма чернетки з відділенням Нової Пошти", () => {
  const html = (deliveryMethod: string) => {
    const none = async () => null;
    const props = {
      mode: "edit",
      orderId: "o",
      options: {
        locations: [],
        iceTypes: [],
        sources: [],
        boxTypes: [],
        products: [],
        boxPrices: {},
        boxRentPrices: {},
      },
      defaults: { ...buildCreateDefaults({ date: "2034-06-02", locationId: "" }), deliveryMethod },
      initialClient: { id: "c", code: "АА1", name: "Кафе" },
      draftWarehouse: { warehouseRef: "w", text: "Вінниця, Відділення №20" },
      canSeeInternal: false,
      canSeeMoney: false,
      actions: new Proxy({}, { get: () => none }),
      submitLabel: "Зберегти",
    };
    return renderToStaticMarkup(createElement(OrderForm, props as never));
  };

  it("показує відділення лише для Нової Пошти", () => {
    expect(html("np")).toContain("Відділення із заявки: Вінниця, Відділення №20");
    expect(html("pickup")).not.toContain("Відділення із заявки");
  });
});
