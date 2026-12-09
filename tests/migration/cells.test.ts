import { describe, expect, it } from "vitest";
import { cellDate, cellNumber, cellText, isBlank } from "@/migration/cells";

describe("значення клітинок", () => {
  it("cellText обрізає пробіли, замінює нерозривні й не падає на порожньому", () => {
    expect(cellText("  Кафе   «Вогник» ")).toBe("Кафе   «Вогник»");
    expect(cellText(null)).toBe("");
    expect(cellText(undefined)).toBe("");
    expect(cellText(75)).toBe("75");
    expect(cellText(new Date("2026-11-13T00:00:00Z"))).toBe("2026-11-13");
    expect(cellText(Number.NaN)).toBe("");
  });

  it("isBlank: порожнє, пробіли й нічого", () => {
    expect(isBlank(null)).toBe(true);
    expect(isBlank("    ")).toBe(true);
    expect(isBlank(0)).toBe(false);
    expect(isBlank("0")).toBe(false);
  });

  it.each([
    [75, 75],
    ["75", 75],
    ["75,5", 75.5],
    ["75.5", 75.5],
    ["1 234,5", 1234.5],
    ["1 234", 1234],
    ["-3", -3],
    ["75 грн", null],
    ["від 100кг", null],
    ["", null],
    [null, null],
    ["1,2,3", null],
  ])("cellNumber(%j) = %j", (input, expected) => {
    expect(cellNumber(input)).toBe(expected);
  });

  describe("cellDate", () => {
    it.each([
      ["13.11.2026", undefined, "2026-11-13"],
      ["3.1.2026", undefined, "2026-01-03"],
      ["13.11.26", undefined, "2026-11-13"],
      ["13/11/2026", undefined, "2026-11-13"],
      ["13-11-2026", undefined, "2026-11-13"],
      ["13.11", 2026, "2026-11-13"],
      ["13.11.", 2026, "2026-11-13"],
      ["13.11", undefined, null],
      ["31.02.2026", undefined, null],
      ["32.01.2026", undefined, null],
      ["13.13.2026", undefined, null],
      ["вчора", 2026, null],
      ["", 2026, null],
      [null, 2026, null],
    ])("текст %j (рік аркуша %j) дає %j", (input, year, expected) => {
      expect(cellDate(input, year)).toBe(expected);
    });

    it("справжня дата й число Excel", () => {
      expect(cellDate(new Date("2026-11-13T00:00:00Z"))).toBe("2026-11-13");
      // 46 335 днів від 30.12.1899 це 13.11.2026.
      expect(cellDate(46_339)).toBe("2026-11-13");
      expect(cellDate(12)).toBeNull();
      expect(cellDate(new Date("не дата"))).toBeNull();
    });
  });
});
