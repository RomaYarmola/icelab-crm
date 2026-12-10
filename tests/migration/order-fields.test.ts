import { describe, expect, it } from "vitest";
import {
  parseBoxStatus,
  parseBoxType,
  parseDeliveryMethod,
  parseIceType,
  parseKg,
  parseLegacyPayment,
  planPayment,
  parseOrderStatus,
} from "@/migration/order-fields";

describe("статус замовлення (D82)", () => {
  it("«Виконано» це закрите, «Заплановано» активне", () => {
    expect(parseOrderStatus("Виконано")).toEqual({ kind: "closed", assumed: false });
    expect(parseOrderStatus(" виконано ")).toEqual({ kind: "closed", assumed: false });
    expect(parseOrderStatus("Заплановано")).toEqual({ kind: "planned" });
  });

  it("порожній статус вважаємо «Виконано», але позначаємо", () => {
    expect(parseOrderStatus("")).toEqual({ kind: "closed", assumed: true });
    expect(parseOrderStatus(null)).toEqual({ kind: "closed", assumed: true });
  });

  it("невідомий статус не імпортуємо мовчки", () => {
    expect(parseOrderStatus("Скасовано")).toEqual({ kind: "unknown", text: "Скасовано" });
  });
});

describe("тип льоду", () => {
  it.each([
    ["16мм", "16mm"],
    ["16 мм", "16mm"],
    ["16mm", "16mm"],
    ["16 MM", "16mm"],
    ["19мм", "19mm"],
    ["19mm", "19mm"],
    ["3мм", "3mm"],
    ["3 mm", "3mm"],
    ["2mm", "2mm"],
    ["2 мм", "2mm"],
    ["Блок", "block"],
    ["", null],
    ["якийсь лід", null],
    ["17мм", null],
  ])("%j → %s", (input, expected) => {
    expect(parseIceType(input)).toBe(expected);
  });
});

describe("доставка", () => {
  it.each([
    ["Самовивіз", "pickup"],
    ["НП", "np"],
    ["Нова Пошта", "np"],
    ["автобус Львів", "bus"],
    ["маршрутка", "bus"],
    ["Наша доставка", "our_delivery"],
    ["кур'єр", "our_delivery"],
    ["щось інше", "other"],
    ["", null],
  ])("%j → %s", (input, expected) => {
    expect(parseDeliveryMethod(input)).toBe(expected);
  });
});

describe("тара й її статус (D84)", () => {
  it.each([
    ["Наш довгий", { kind: "ours", boxTypeCode: "ours_long_46" }],
    ["Наш малий 10kg", { kind: "ours", boxTypeCode: "ours_small_19" }],
    ["Наш малий", { kind: "ours", boxTypeCode: "ours_small_19" }],
    ["mini 5 kg", { kind: "ours", boxTypeCode: "mini_9" }],
    ["клієнта", { kind: "client" }],
    ["продаж боксів", { kind: "sale" }],
    ["50кг", { kind: "unknown", text: "50кг" }],
    ["30кг", { kind: "unknown", text: "30кг" }],
    ["наш сірий 50 кг", { kind: "unknown", text: "наш сірий 50 кг" }],
    ["", { kind: "empty" }],
  ])("тара %j", (input, expected) => {
    expect(parseBoxType(input)).toEqual(expected);
  });

  it.each([
    ["Повернено", "returned"],
    ["повернено", "returned"],
    ["Видано", "issued"],
    ["У клієнта", "at_client"],
    ["в клієнта", "at_client"],
    ["", null],
    ["невідомо", null],
  ])("статус тари %j → %s", (input, expected) => {
    expect(parseBoxStatus(input)).toBe(expected);
  });
});

describe("оплата в замовленні (D83)", () => {
  it("число, слово «оплачено», інший текст, нічого", () => {
    expect(parseLegacyPayment(1500)).toEqual({ kind: "amount", amount: 1500 });
    expect(parseLegacyPayment("1500,50")).toEqual({ kind: "amount", amount: 1500.5 });
    expect(parseLegacyPayment("Оплачено")).toEqual({ kind: "paid" });
    expect(parseLegacyPayment("на ФОП")).toEqual({ kind: "text", text: "на ФОП" });
    expect(parseLegacyPayment("")).toEqual({ kind: "none" });
    expect(parseLegacyPayment(0)).toEqual({ kind: "none" });
  });
});

describe("що робимо з оплатою (D83, D281)", () => {
  it("київське число це готівка, а львівське поки лише примітка", () => {
    expect(planPayment("kyiv", { kind: "amount", amount: 1500 })).toEqual({
      kind: "cash",
      amount: 1500,
    });
    expect(planPayment("lviv", { kind: "amount", amount: 1500 })).toEqual({
      kind: "note",
      text: "Оплата в таблиці: 1500",
    });
  });

  it("«оплачено» без суми, текст і порожнє не дають готівки в жодному місті", () => {
    for (const location of ["kyiv", "lviv"] as const) {
      expect(planPayment(location, { kind: "paid" })).toEqual({ kind: "paid_mark" });
      expect(planPayment(location, { kind: "none" })).toEqual({ kind: "none" });
      expect(planPayment(location, { kind: "text", text: "на ФОП" })).toEqual({
        kind: "note",
        text: "Оплата в таблиці: на ФОП",
      });
    }
  });
});

describe("кілограми", () => {
  it("додатне число з комою чи крапкою", () => {
    expect(parseKg(40)).toBe(40);
    expect(parseKg("12,5")).toBe(12.5);
    expect(parseKg(0)).toBeNull();
    expect(parseKg(-3)).toBeNull();
    expect(parseKg("40кг")).toBeNull();
    expect(parseKg("")).toBeNull();
  });
});

describe("тара, написана через літри", () => {
  it.each([
    ["наш 15 кг (19л)", "ours_small_19"],
    ["наш 6 кг (9л)", "mini_9"],
    ["46 л", "ours_long_46"],
  ])("%s", (written, boxTypeCode) => {
    expect(parseBoxType(written)).toEqual({ kind: "ours", boxTypeCode });
  });

  it("«50кг» і «30кг (бейкер)» лишаються на звірку", () => {
    expect(parseBoxType("50кг").kind).toBe("unknown");
    expect(parseBoxType("30кг (бейкер)").kind).toBe("unknown");
  });
});
