import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ProductionCard from "@/components/productionPage/ProductionCard";
import type { ProductionActions } from "@/components/productionPage/productionTypes";
import type { ProductionCard as ProductionCardData } from "@/server/production";

const noop = async () => ({ ok: true }) as never;
const actions: ProductionActions = {
  transition: noop,
  updateOrder: noop,
  markAllSeen: noop,
  openScreen: noop,
};

function card(overrides: Partial<ProductionCardData>): ProductionCardData {
  return {
    id: "o1",
    number: 100093,
    locationId: "kyiv",
    locationName: "Київ",
    status: "confirmed",
    orderDate: "2026-12-19",
    clientCode: "АМ1",
    clientName: "АТ Рудь",
    iceTypeId: "ice-16",
    iceTypeName: "16 мм",
    kgSold: "20.000",
    kgToProduce: "20.000",
    boxTypeName: null,
    boxCount: 0,
    boxLines: [],
    workshopProducts: [],
    boxSales: [],
    boxOwnership: "client",
    deliveryMethod: "our_delivery",
    deliveryPlace: "Київ, вул. Сагайдачного, 12",
    timeWindow: null,
    comment: null,
    isNew: false,
    recipientName: "Муравицький С.О.",
    recipientPhone: "+380674124188",
    mapQuery: "вул. Сагайдачного, 12, Київ",
    boxesNeeded: 0,
    boxesIssued: 0,
    settled: null,
    iceLines: [],
    ...overrides,
  };
}

function render(data: ProductionCardData): string {
  return renderToStaticMarkup(
    createElement(ProductionCard, {
      card: data,
      highlighted: false,
      wall: false,
      canWork: true,
      canEdit: false,
      showLocation: false,
      actions,
    }),
  );
}

describe("кнопка «Маршрут» на картці цеху (D368)", () => {
  it("для власної доставки є і «Подзвонити», і «Маршрут»", () => {
    const html = render(card({}));
    expect(html).toContain("Подзвонити");
    expect(html).toContain("Маршрут");
  });

  it("для Нової Пошти немає ні «Маршруту», ні «Подзвонити»; телефон лишається (D399)", () => {
    const html = render(
      card({
        deliveryMethod: "np",
        deliveryPlace: "Житомир, відділення №12",
        mapQuery: "Нова Пошта відділення №12, Житомир",
      }),
    );
    expect(html).not.toContain("Подзвонити");
    expect(html).not.toContain("Маршрут");
    expect(html).toContain("+38 067 412 41 88");
  });
});

describe("«Сканувати бокси» на картці цеху (D399)", () => {
  /** Де саме лежить посилання на сканер: у меню «⋯» чи окремою кнопкою. */
  const places = (html: string) =>
    [...html.matchAll(/<a [^>]*href="\/scan[?"][^>]*>/g)].map(([tag]) =>
      tag.includes('role="menuitem"') ? "меню" : "кнопка",
    );

  it("велика кнопка, доки відскановано не всі бокси; після останнього лише пункт у «⋯»", () => {
    expect(places(render(card({ boxesNeeded: 2, boxesIssued: 0 })))).toEqual(["кнопка"]);
    expect(places(render(card({ boxesNeeded: 2, boxesIssued: 1 })))).toEqual(["кнопка"]);
    const done = render(card({ boxesNeeded: 2, boxesIssued: 2 }));
    expect(places(done)).toEqual(["меню"]);
    // Сканер із замовлення лише видає, а тут треба «Повернення»: пункт веде у звичайний (D456).
    expect(done).toContain('href="/scan"');
    expect(done).not.toContain("/scan?order=");
    expect(done).toContain("Бокси: 2 з 2");
  });

  it("замовлення без наших боксів сканера не має ніде", () => {
    expect(places(render(card({ boxesNeeded: 0, boxesIssued: 0 })))).toEqual([]);
  });
});
