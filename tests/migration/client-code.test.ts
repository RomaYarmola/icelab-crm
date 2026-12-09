import { describe, expect, it } from "vitest";
import { parseLegacyClientCode } from "@/migration/client-code";

describe("код клієнта з таблиці (D23, D24)", () => {
  it("порожнє", () => {
    expect(parseLegacyClientCode("")).toEqual({ kind: "empty" });
    expect(parseLegacyClientCode(null)).toEqual({ kind: "empty" });
    expect(parseLegacyClientCode("  ")).toEqual({ kind: "empty" });
  });

  it("звичайний кириличний код лишається без змін", () => {
    expect(parseLegacyClientCode("АА16")).toEqual({
      kind: "code",
      code: "АА16",
      prefix: "АА",
      number: 16,
      fix: null,
      legacyCode: null,
    });
  });

  it("мала літера й пробіли не вважаються виправленням", () => {
    expect(parseLegacyClientCode(" аа 16 ")).toMatchObject({
      code: "АА16",
      fix: null,
      legacyCode: null,
    });
  });

  it("латиниця стає кирилицею, старий код запам'ятовуємо", () => {
    expect(parseLegacyClientCode("AA16")).toEqual({
      kind: "code",
      code: "АА16",
      prefix: "АА",
      number: 16,
      fix: "latin_to_cyrillic",
      legacyCode: "AA16",
    });
    expect(parseLegacyClientCode("BC57")).toMatchObject({ code: "ВС57", fix: "latin_to_cyrillic" });
  });

  it("ТЕ стає ВО, цифри ті самі, старий код іде в примітку (D24)", () => {
    expect(parseLegacyClientCode("ТЕ12")).toMatchObject({
      kind: "code",
      code: "ВО12",
      prefix: "ВО",
      number: 12,
      fix: "te_to_vo",
      legacyCode: "ТЕ12",
    });
    // Латинські T і E теж ловимо.
    expect(parseLegacyClientCode("TE12")).toMatchObject({ code: "ВО12", fix: "te_to_vo" });
  });

  it("цифровий код (Львів, 98 клієнтів) лишається цифровим", () => {
    expect(parseLegacyClientCode("21")).toMatchObject({
      kind: "code",
      code: "21",
      prefix: null,
      number: 21,
    });
    expect(parseLegacyClientCode(21)).toMatchObject({
      kind: "code",
      code: "21",
      prefix: null,
      number: 21,
    });
  });

  it("404 і «Новий клієнт» це заглушка", () => {
    expect(parseLegacyClientCode("404")).toEqual({ kind: "placeholder", reason: "code_404" });
    expect(parseLegacyClientCode(404)).toEqual({ kind: "placeholder", reason: "code_404" });
    expect(parseLegacyClientCode("Новий клієнт")).toEqual({
      kind: "placeholder",
      reason: "new_client_label",
    });
    expect(parseLegacyClientCode("новий клієнт (дзвонив)")).toEqual({
      kind: "placeholder",
      reason: "new_client_label",
    });
  });

  it("усе, що не схоже на код, іде в список проблем", () => {
    expect(parseLegacyClientCode("Кафе Вогник")).toEqual({ kind: "unknown", text: "Кафе Вогник" });
    expect(parseLegacyClientCode("А1")).toMatchObject({ kind: "unknown" });
    expect(parseLegacyClientCode("ААА16")).toMatchObject({ kind: "unknown" });
  });
});
