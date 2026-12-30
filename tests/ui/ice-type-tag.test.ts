import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import IceTypeTag, { isFineIce } from "@/components/productionPage/IceTypeTag";

describe("мітка типу льоду в цеху (D458)", () => {
  it("3 мм іншого кольору, решта блакитна; без типу мітки немає", () => {
    const html = (name: string | null) => renderToStaticMarkup(createElement(IceTypeTag, { name }));
    expect(html("3 мм")).toContain("bg-navy");
    for (const name of ["2 мм", "16 мм", "19 мм", "13 мм", "Блок"]) {
      expect(html(name), name).toContain("bg-blue-tint");
    }
    expect(isFineIce("3мм")).toBe(true);
    expect(html(null)).toBe("");
  });
});
