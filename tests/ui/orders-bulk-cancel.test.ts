import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OrdersBulkBar from "@/components/ordersPage/OrdersBulkBar";

const noop = () => {};

describe("«Скасувати вибір» у нижній панелі вибору замовлень (D370)", () => {
  it("кнопка є в панелі і після дії, і коли нічого не обрано", () => {
    const html = renderToStaticMarkup(
      createElement(OrdersBulkBar, {
        selectedCount: 0,
        notice: null,
        actions: [],
        runningTo: null,
        onAction: noop,
        onSelectAll: noop,
        onClear: noop,
        onCancel: noop,
      }),
    );
    expect(html).toContain("Скасувати вибір");
    expect(html).toContain("Обрати всі");
  });

  it("список виходить з режиму вибору тим самим перемикачем, що й кнопка вгорі", () => {
    const list = readFileSync(
      join(process.cwd(), "src/components/ordersPage/OrdersList.tsx"),
      "utf8",
    );
    expect(list).toContain("onCancel={toggleSelecting}");
  });
});
