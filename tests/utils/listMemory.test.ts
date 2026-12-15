import { describe, expect, it } from "vitest";
import { listHref } from "@/utils/listMemory";
import { parseOrderListParams } from "@/utils/orderListParams";

const TODAY = "2026-12-14";

describe("адреса списку для «назад» (D47)", () => {
  it("без фільтрів це сам список", () => {
    expect(listHref("orders", "")).toBe("/orders");
    expect(listHref("clients", "")).toBe("/clients");
  });

  it("лишає параметри списку замовлень і відкидає чужі та порожні", () => {
    expect(
      listHref(
        "orders",
        "utm=1&q=%D0%A2&to=2026-12-13&from=2026-12-07&day=range&status=&page=3&delivery=np",
      ),
    ).toBe("/orders?day=range&from=2026-12-07&to=2026-12-13&delivery=np&q=%D0%A2");
  });

  it("параметри клієнтів не змішуються з замовленнями", () => {
    expect(listHref("clients", "q=Кафе&status=abc&app=xyz&from=2026-12-07")).toBe(
      "/clients?q=%D0%9A%D0%B0%D1%84%D0%B5&status=abc&app=xyz",
    );
    expect(listHref("orders", "app=xyz&deleted=1")).toBe("/orders");
  });

  it("«Інший період» і пошук переживають повернення зі сторінки замовлення", () => {
    const before = parseOrderListParams(
      { day: "range", from: "2026-12-07", to: "2026-12-13", q: "Кафе", status: "confirmed" },
      TODAY,
    );
    const href = listHref(
      "orders",
      "day=range&from=2026-12-07&to=2026-12-13&q=Кафе&status=confirmed",
    );
    const after = parseOrderListParams(
      Object.fromEntries(new URL(href, "https://crm.test").searchParams),
      TODAY,
    );
    expect(after).toEqual(before);
    expect(after.day).toBe("range");
  });
});
