import { describe, expect, it } from "vitest";
import {
  classifyAddress,
  extractPhones,
  MANAGER_FULL_NAMES,
  parseApplication,
  parseClientPrice,
  parseClientStatus,
  parseManagerName,
  parseSourceChannel,
} from "@/migration/client-fields";

describe("ціна клієнта (D81)", () => {
  it.each([
    [75, { kind: "price", price: 75 }],
    ["75", { kind: "price", price: 75 }],
    ["75,5", { kind: "price", price: 75.5 }],
    ["75 грн", { kind: "price", price: 75 }],
    ["75грн/кг", { kind: "price", price: 75 }],
    ["", { kind: "empty" }],
    [null, { kind: "empty" }],
  ])("проста ціна %j", (input, expected) => {
    expect(parseClientPrice(input)).toEqual(expected);
  });

  it("текст із кількома цінами: перша ціна, увесь текст у примітку", () => {
    expect(parseClientPrice("63 від 100кг, 60 від 200кг")).toEqual({
      kind: "complex",
      price: 63,
      note: "63 від 100кг, 60 від 200кг",
    });
    expect(parseClientPrice("від 100кг 63")).toMatchObject({ kind: "complex", price: 100 });
  });

  it("без ціни або з неможливим числом: у примітку й список «ціну уточнити»", () => {
    expect(parseClientPrice("домовленість")).toEqual({ kind: "unparsed", note: "домовленість" });
    expect(parseClientPrice(0)).toEqual({ kind: "unparsed", note: "0" });
    expect(parseClientPrice(75000)).toEqual({ kind: "unparsed", note: "75000" });
  });
});

describe("телефони в тексті (ТЗ §10.1)", () => {
  it.each([
    ["050 123 45 67", ["+380501234567"]],
    ["(050) 123-45-67", ["+380501234567"]],
    ["+38 050 123 45 67", ["+380501234567"]],
    ["380501234567", ["+380501234567"]],
    ["0501234567", ["+380501234567"]],
    ["+380501234567, 0671112233", ["+380501234567", "+380671112233"]],
    ["050 123 45 67 / 0501234567", ["+380501234567"]],
    ["немає номера", []],
    ["", []],
  ])("%j", (input, expected) => {
    expect(extractPhones(input).phones).toEqual(expected);
  });

  it("повертає текст без номерів: це адреса чи нотатка", () => {
    expect(extractPhones("Київ, Хрещатик 1, 050 123 45 67").rest).toBe("Київ, Хрещатик 1");
    expect(extractPhones("050 123 45 67").rest).toBe("");
    expect(extractPhones("НП відділення 12 (050) 123-45-67").rest).toBe("НП відділення 12");
  });

  it("номер відділення чи будинку не вважає телефоном", () => {
    expect(extractPhones("Нова Пошта відділення 125").phones).toEqual([]);
    expect(extractPhones("вул. Шевченка 105, кв. 12").phones).toEqual([]);
  });
});

describe("тип адреси", () => {
  it.each([
    ["НП відділення 12", "np_warehouse"],
    ["Нова Пошта, Київ, №25", "np_warehouse"],
    ["відділення 5", "np_warehouse"],
    ["Нова пошта кур'єр, Хрещатик 1, кв. 5", "np_address"],
    ["автобус на Львів", "bus"],
    ["маршрутка", "bus"],
    ["Київ, Хрещатик 1", "delivery"],
    ["", "delivery"],
    ["Наша доставка нп", "np_warehouse"],
  ])("%j → %s", (input, expected) => {
    expect(classifyAddress(input)).toBe(expected);
  });
});

describe("довідники клієнта", () => {
  it("статус клієнта", () => {
    expect(parseClientStatus("Активний")).toBe("active");
    expect(parseClientStatus(" підігрітий ")).toBe("warm");
    expect(parseClientStatus("Має на увазі")).toBe("in_mind");
    expect(parseClientStatus("Пауза")).toBe("paused");
    expect(parseClientStatus("Неактуально")).toBe("irrelevant");
    expect(parseClientStatus("")).toBeNull();
    expect(parseClientStatus("Невідомий")).toBeNull();
  });

  it("менеджер: відомі імена в будь-якому регістрі, інші лишаються текстом", () => {
    expect(parseManagerName("Дарина")).toEqual({ kind: "known", name: "Дарина" });
    expect(parseManagerName("дарина")).toEqual({ kind: "known", name: "Дарина" });
    expect(parseManagerName(" РОМАН ")).toEqual({ kind: "known", name: "Роман" });
    expect(parseManagerName("влад")).toEqual({ kind: "known", name: "Влад" });
    expect(MANAGER_FULL_NAMES["Влад"]).toBe("Владислав Литвиненко");
    expect(parseManagerName("Хтось")).toEqual({ kind: "unknown", text: "Хтось" });
    expect(parseManagerName("")).toEqual({ kind: "empty" });
  });

  it("застосування: різні написання зводяться до одного, невідоме це «Інше»", () => {
    expect(parseApplication("бар").code).toBe("bar");
    expect(parseApplication("Бар").code).toBe("bar");
    expect(parseApplication("дитячі св`ята").code).toBe("kids_parties");
    expect(parseApplication("Дитячі свята").code).toBe("kids_parties");
    expect(parseApplication("Логістика").code).toBe("logistics");
    expect(parseApplication("важкий дим").code).toBe("heavy_smoke");
    expect(parseApplication("Чистка").code).toBe("cleaning");
    expect(parseApplication("заморозка").code).toBe("freezing");
    expect(parseApplication("виготовлення скульптур")).toEqual({
      code: "other",
      text: "виготовлення скульптур",
    });
    expect(parseApplication("")).toEqual({ code: null, text: "" });
  });

  it("канал львівського списку у джерело", () => {
    expect(parseSourceChannel("Instagram").code).toBe("instagram");
    expect(parseSourceChannel("Холодний дзвінок").code).toBe("phone");
    expect(parseSourceChannel("Сайт").code).toBe("site");
    expect(parseSourceChannel("Olx")).toEqual({ code: "other", text: "Olx" });
    expect(parseSourceChannel("")).toEqual({ code: null, text: "" });
  });
});
