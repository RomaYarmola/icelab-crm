import { describe, expect, it } from "vitest";
import { getInitial } from "@/utils/initials";

describe("getInitial", () => {
  it("бере першу літеру імені великою", () => {
    expect(getInitial("Ірина Коваль")).toBe("І");
    expect(getInitial("олег")).toBe("О");
  });

  it("пропускає пробіли на початку", () => {
    expect(getInitial("  Марко")).toBe("М");
  });

  it("пропускає розділові знаки й лапки на початку (D343)", () => {
    expect(getInitial("_ab.cake")).toBe("A");
    expect(getInitial("\u00abПіротехнік\u00bb")).toBe("П");
    expect(getInitial("\u2013 7 Морів")).toBe("7");
    expect(getInitial("...")).toBe("?");
  });

  it("для порожнього імені дає знак питання", () => {
    expect(getInitial("")).toBe("?");
    expect(getInitial("   ")).toBe("?");
  });
});
