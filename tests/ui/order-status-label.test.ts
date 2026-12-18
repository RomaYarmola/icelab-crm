import { describe, expect, it } from "vitest";

import { historyTitle } from "@/components/ordersPage/OrderHistory";
import { orderStatusLabel } from "@/constants/constants";
import {
  bulkDoneLabel,
  bulkForwardLabel,
  forwardButtonLabel,
  STATUS_FILTER_LABELS,
} from "@/constants/orders";

// D367: «Відправлено» називається за способом доставки, статус у базі той самий.
describe("підпис «Відправлено» за способом доставки (D367)", () => {
  it("власна доставка «Доставлено», самовивіз «Видано», решта «Відправлено»", () => {
    expect(orderStatusLabel("shipped", "our_delivery")).toBe("Доставлено");
    expect(orderStatusLabel("shipped", "pickup")).toBe("Видано");
    expect(orderStatusLabel("shipped", "np")).toBe("Відправлено");
    expect(orderStatusLabel("shipped", "bus")).toBe("Відправлено");
    expect(orderStatusLabel("shipped", "other")).toBe("Відправлено");
    expect(orderStatusLabel("shipped")).toBe("Відправлено");
  });

  it("інші статуси від способу не залежать", () => {
    expect(orderStatusLabel("packed", "our_delivery")).toBe("Запаковано");
    expect(orderStatusLabel("paid", "pickup")).toBe("Оплачено");
  });

  it("кнопка в картці", () => {
    expect(forwardButtonLabel("shipped", "our_delivery")).toBe("Позначити доставленим");
    expect(forwardButtonLabel("shipped", "pickup")).toBe("Позначити виданим");
    expect(forwardButtonLabel("shipped", "np")).toBe("Позначити відправленим");
    expect(forwardButtonLabel("packed", "our_delivery")).toBe("Позначити запакованим");
  });

  it("групою: окреме слово лише коли всі обрані з одним способом", () => {
    expect(bulkForwardLabel("shipped", ["our_delivery", "our_delivery"])).toBe(
      "Позначити доставленими",
    );
    expect(bulkForwardLabel("shipped", ["pickup"])).toBe("Позначити виданими");
    expect(bulkForwardLabel("shipped", ["our_delivery", "np"])).toBe("Позначити відправленим");
    expect(bulkForwardLabel("shipped", [])).toBe("Позначити відправленим");
    expect(bulkDoneLabel("shipped", ["our_delivery"])).toBe("Позначено доставленими");
    expect(bulkDoneLabel("shipped", ["pickup", "np"])).toBe("Позначено відправленими");
    expect(bulkDoneLabel("packed", ["pickup"])).toBe("Позначено запакованими");
  });

  it("фільтр називає всі три слова", () => {
    expect(STATUS_FILTER_LABELS.shipped).toBe("Відправлено, доставлено, видано");
    expect(STATUS_FILTER_LABELS.packed).toBe("Запаковано");
  });

  it("історія в картці", () => {
    expect(historyTitle({ fromStatus: "packed", toStatus: "shipped" }, "our_delivery")).toBe(
      "Запаковано → Доставлено",
    );
    expect(historyTitle({ fromStatus: "shipped", toStatus: "paid" }, "pickup")).toBe(
      "Видано → Оплачено",
    );
    expect(historyTitle({ fromStatus: "packed", toStatus: "shipped" }, "np")).toBe(
      "Запаковано → Відправлено",
    );
  });
});
