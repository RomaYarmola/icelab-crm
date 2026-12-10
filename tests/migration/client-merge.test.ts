import { describe, expect, it } from "vitest";
import { parseLegacyClientCode } from "@/migration/client-code";
import {
  normalizeClientName,
  planClients,
  resolveOrderClient,
  type LegacyClientRow,
  type SourceLocation,
} from "@/migration/client-merge";

// Усі імена й телефони вигадані.
let row = 1;
function client(
  location: SourceLocation,
  code: string,
  name: string,
  phones: string[] = [],
): LegacyClientRow {
  return { location, rowNumber: row++, code: parseLegacyClientCode(code), name, phones };
}

describe("назва для порівняння", () => {
  it("лапки, розділові знаки, регістр і пробіли не мають значення", () => {
    expect(normalizeClientName(`  Кафе  «Вогник», ТОВ. `)).toBe("кафе вогник тов");
    expect(normalizeClientName("кафе вогник тов")).toBe("кафе вогник тов");
    expect(normalizeClientName(null)).toBe("");
  });
});

describe("зведення клієнтів Києва й Львова (D23, D24)", () => {
  it("різні коди лишаються як є, коди Києва й Львова не змінюються", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "АА1", "Кафе Вогник", ["+380501112233"]),
      client("kyiv", "АА2", "Бар Північ", ["+380502223344"]),
      client("lviv", "ВС1", "Лід Захід", ["+380673334455"]),
      client("lviv", "21", "Цифровий"),
    ]);
    expect(plan.cards.map((card) => card.code)).toEqual(["АА1", "АА2", "ВС1", "21"]);
    expect(plan.reviews).toEqual([]);
    expect(plan.codeMap.get("lviv:21")).toBe("21");
  });

  it("той самий код, різні клієнти: львівський отримує наступний вільний у префіксі, старий код у примітку", () => {
    row = 1;
    const plan = planClients([
      client("lviv", "АА3", "Львівський бар"),
      client("kyiv", "АА3", "Київське кафе"),
      client("kyiv", "АА7", "Інше кафе"),
    ]);
    // Київ першим: АА3 лишається київським; найбільший номер АА7, тож львівський стає АА8.
    const lviv = plan.cards.find((card) => card.name === "Львівський бар")!;
    expect(lviv.code).toBe("АА8");
    expect(lviv.legacyCodes).toEqual(["АА3"]);
    expect(plan.cards.find((card) => card.code === "АА3")?.name).toBe("Київське кафе");
    expect(plan.codeMap.get("lviv:АА3")).toBe("АА8");
    expect(plan.codeMap.get("kyiv:АА3")).toBe("АА3");
    expect(plan.reviews).toContainEqual({
      kind: "renumbered",
      location: "lviv",
      rowNumber: 1,
      from: "АА3",
      to: "АА8",
    });
  });

  it("кілька конфліктів у префіксі отримують наступні номери по черзі, без перетину між собою", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "АА1", "К1"),
      client("kyiv", "АА2", "К2"),
      client("lviv", "АА1", "Л1"),
      client("lviv", "АА2", "Л2"),
    ]);
    expect(plan.codeMap.get("lviv:АА1")).toBe("АА3");
    expect(plan.codeMap.get("lviv:АА2")).toBe("АА4");
  });

  it("той самий клієнт у двох таблицях зводиться в одну картку (за назвою чи телефоном)", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "АА5", "Кафе «Вогник»", ["+380501112233"]),
      client("lviv", "АА5", "кафе вогник", ["+380509998877"]),
      client("kyiv", "АА6", "Бар Північ", ["+380502223344"]),
      client("lviv", "АА6", "Північ (бар)", ["+380502223344"]),
    ]);
    expect(plan.cards.map((card) => card.code)).toEqual(["АА5", "АА6"]);
    const merged = plan.cards[0]!;
    expect(merged.phones).toEqual(["+380501112233", "+380509998877"]);
    expect(merged.sources).toHaveLength(2);
    expect(plan.reviews.filter((r) => r.kind === "merged")).toEqual([
      expect.objectContaining({ kind: "merged", code: "АА5", by: "name" }),
      expect.objectContaining({ kind: "merged", code: "АА6", by: "phone" }),
    ]);
  });

  it("порожні назви не вважаються збігом", () => {
    row = 1;
    const plan = planClients([client("kyiv", "АА1", ""), client("lviv", "АА1", "")]);
    expect(plan.cards.map((card) => card.code)).toEqual(["АА1", "АА2"]);
  });

  it("другий рядок того самого львівського клієнта після перенумерування потрапляє в ту ж картку", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "АА1", "Київський"),
      client("lviv", "АА1", "Львівський", ["+380671112233"]),
      client("lviv", "АА1", "Львівський"),
    ]);
    expect(plan.cards.map((card) => card.code)).toEqual(["АА1", "АА2"]);
    expect(plan.cards[1]?.sources).toHaveLength(2);
  });

  it("ТЕ12 стає ВО12; якщо ВО12 зайнято іншим клієнтом, іде наступний вільний, старий код у примітку", () => {
    row = 1;
    const free = planClients([client("lviv", "ТЕ12", "Теребовля")]);
    expect(free.cards[0]).toMatchObject({ code: "ВО12", legacyCodes: ["ТЕ12"] });

    row = 1;
    const taken = planClients([
      client("kyiv", "ВО12", "Той, що вже ВО12"),
      client("lviv", "ТЕ12", "Теребовля"),
    ]);
    const moved = taken.cards.find((card) => card.name === "Теребовля")!;
    expect(moved.code).toBe("ВО13");
    expect(moved.legacyCodes).toEqual(["ТЕ12"]);
  });

  it("цифрові коди: новий номер пропускає 404", () => {
    row = 1;
    const plan = planClients([client("kyiv", "403", "К"), client("lviv", "403", "Л")]);
    expect(plan.cards.map((card) => card.code)).toEqual(["403", "405"]);
  });

  it("різні коди з однаковим телефоном чи назвою не зводимо, а позначаємо «можливий дубль»", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "АА1", "Кафе Вогник", ["+380501112233"]),
      client("lviv", "ВС1", "Інша назва", ["+380501112233"]),
      client("kyiv", "АА2", "Бар Північ"),
      client("lviv", "ВС2", "бар північ"),
    ]);
    expect(plan.cards).toHaveLength(4);
    expect(plan.reviews).toEqual([
      { kind: "possible_duplicate", codes: ["АА1", "ВС1"], by: "phone" },
      { kind: "possible_duplicate", codes: ["АА2", "ВС2"], by: "name" },
    ]);
  });

  it("заглушки рахуємо, рядки без коду й з незрозумілим кодом ідуть у список", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "404", "Хтось"),
      client("kyiv", "Новий клієнт", "Новенький"),
      client("kyiv", "", "Без коду"),
      client("lviv", "щось дивне", "Дивний"),
    ]);
    expect(plan.cards).toEqual([]);
    expect(plan.placeholderRows).toBe(2);
    expect(plan.reviews).toEqual([
      { kind: "missing_code", location: "kyiv", rowNumber: 3, name: "Без коду" },
      { kind: "unknown_code", location: "lviv", rowNumber: 4, text: "щось дивне" },
    ]);
  });

  it("результат не залежить від порядку рядків між містами", () => {
    row = 1;
    const a = client("lviv", "АА1", "Л");
    const b = client("kyiv", "АА1", "К");
    expect(planClients([a, b]).codeMap).toEqual(planClients([b, a]).codeMap);
  });
});

describe("правила ТЗ §10.1 для одного списку", () => {
  it("той самий код двічі в одному списку це одна картка, навіть із різними назвами", () => {
    row = 1;
    const plan = planClients([
      client("kyiv", "АА1", "Кафе Вогник", ["+380501112233"]),
      client("kyiv", "АА1", "Інша назва", ["+380502223344"]),
    ]);
    expect(plan.cards).toHaveLength(1);
    expect(plan.cards[0]).toMatchObject({ code: "АА1", name: "Кафе Вогник" });
    expect(plan.cards[0]?.phones).toEqual(["+380501112233", "+380502223344"]);
    expect(plan.reviews).toEqual([expect.objectContaining({ kind: "merged", by: "same_list" })]);
  });

  it("«АА35 Новий клієнт» це заглушка: картки немає, а замовлення з цим кодом ідуть на заглушку", () => {
    row = 1;
    const plan = planClients([client("kyiv", "АА35", "Новий клієнт")]);
    expect(plan.cards).toEqual([]);
    expect(plan.placeholderRows).toBe(1);
    expect(resolveOrderClient("kyiv", "АА35", plan)).toEqual({ kind: "placeholder" });
  });
});

describe("клієнт замовлення за кодом з аркуша", () => {
  row = 1;
  const plan = planClients([
    client("kyiv", "АА1", "Київський"),
    client("lviv", "АА1", "Львівський"),
    client("kyiv", "АА9", "Лише київський"),
  ]);

  it("шукає серед клієнтів міста аркуша з урахуванням перенумерування", () => {
    expect(resolveOrderClient("kyiv", "АА1", plan)).toEqual({
      kind: "client",
      code: "АА1",
      crossLocation: false,
    });
    expect(resolveOrderClient("lviv", "AA1", plan)).toEqual({
      kind: "client",
      code: "АА10",
      crossLocation: false,
    });
  });

  it("код лише іншого міста знаходить, але позначає для звірки", () => {
    expect(resolveOrderClient("lviv", "АА9", plan)).toEqual({
      kind: "client",
      code: "АА9",
      crossLocation: true,
    });
  });

  it("заглушка, порожнє, незрозуміле й невідоме", () => {
    expect(resolveOrderClient("kyiv", 404, plan)).toEqual({ kind: "placeholder" });
    expect(resolveOrderClient("kyiv", "Новий клієнт", plan)).toEqual({ kind: "placeholder" });
    expect(resolveOrderClient("kyiv", "", plan)).toEqual({
      kind: "clarify",
      reason: "empty",
      text: "",
    });
    expect(resolveOrderClient("kyiv", "хтось", plan)).toEqual({
      kind: "clarify",
      reason: "unparsed",
      text: "хтось",
    });
    expect(resolveOrderClient("kyiv", "АА77", plan)).toEqual({
      kind: "clarify",
      reason: "not_in_lists",
      text: "АА77",
    });
  });
});
