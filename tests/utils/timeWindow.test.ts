import { describe, expect, it } from "vitest";
import { formatTimeWindow, parseTimeWindow, timeOptions } from "@/utils/timeWindow";

describe("вікно часу замовлення", () => {
  it("розбирає один час і проміжок у різних записах", () => {
    expect(parseTimeWindow("11:00")).toEqual({ from: "11:00", to: "" });
    expect(parseTimeWindow("10-12")).toEqual({ from: "10:00", to: "12:00" });
    expect(parseTimeWindow(" 9.30 – 14:00 ")).toEqual({ from: "09:30", to: "14:00" });
    expect(parseTimeWindow("23:30")).toEqual({ from: "23:30", to: "" });
  });

  it("довільний текст не вгадує", () => {
    for (const value of ["", "до 12", "після обіду", "з 10 до 14", "24:00", "10-12, дзвонити"]) {
      expect(parseTimeWindow(value), value).toBeNull();
    }
  });

  it("складає той самий текст, що читають списки й водій", () => {
    expect(formatTimeWindow({ from: "10:00", to: "14:00" })).toBe("10:00-14:00");
    expect(formatTimeWindow({ from: "11:00", to: "" })).toBe("11:00");
    expect(formatTimeWindow({ from: "", to: "14:00" })).toBe("");
  });

  it("список: пів години з 06:00 і записаний час поза кроком", () => {
    const options = timeOptions(["11:15", "05:00", ""]);
    expect(options.slice(0, 3)).toEqual(["05:00", "06:00", "06:30"]);
    expect(options).toContain("11:15");
    expect(options.at(-1)).toBe("23:30");
  });
});
