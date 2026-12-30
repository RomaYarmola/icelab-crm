import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import IceTypeTag from "@/components/productionPage/IceTypeTag";
import { ICE_TYPES } from "@/db/seed-data";

describe("мітка типу льоду в цеху (D459)", () => {
  const html = (name: string | null) => renderToStaticMarkup(createElement(IceTypeTag, { name }));
  const color = (name: string) => html(name).match(/bg-[\w-]+/)?.[0];

  it("у кожного типу з довідника свій колір", () => {
    const colors = ICE_TYPES.map((type) => color(type.name));
    expect(new Set(colors).size).toBe(ICE_TYPES.length);
    expect(colors).not.toContain("bg-blue-tint");
    expect(color("3мм")).toBe(color("3 мм"));
  });

  it("невідомий тип блакитний, без типу мітки немає", () => {
    expect(color("25 мм")).toBe("bg-blue-tint");
    expect(html(null)).toBe("");
  });
});
