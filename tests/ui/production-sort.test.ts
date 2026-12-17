import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ProductionSortControl from "@/components/productionPage/ProductionSortControl";
import {
  DEFAULT_PRODUCTION_SORT,
  DEVICE_STORAGE_KEYS,
  PRODUCTION_SORT_LABELS,
  PRODUCTION_SORT_MODES,
  SORT_STORAGE_KEY,
} from "@/constants/production";

/** Вибір порядку карток на екрані виробництва (D301): що бачить цех до натискання. */

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("порядок карток на екрані виробництва (D301)", () => {
  const html = (mode: (typeof PRODUCTION_SORT_MODES)[number]) =>
    renderToStaticMarkup(createElement(ProductionSortControl, { mode, onChange: () => {} }));

  it("є обидва варіанти зі зрозумілими підписами", () => {
    expect(PRODUCTION_SORT_MODES).toEqual(["new", "time"]);
    expect(PRODUCTION_SORT_LABELS).toEqual({ new: "Нові зверху", time: "За часом" });
    const markup = html("new");
    expect(markup).toContain("Нові зверху");
    expect(markup).toContain("За часом");
    expect(markup).toContain('aria-label="Порядок карток"');
  });

  it("вибраний варіант позначено, інший ні", () => {
    /** Підписи кнопок, що натиснуті. */
    const pressed = (markup: string) =>
      (markup.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [])
        .filter((button) => button.includes('aria-pressed="true"'))
        .map((button) => button.replace(/<[^>]+>/g, "").trim());
    expect(pressed(html("new"))).toEqual(["Нові зверху"]);
    expect(pressed(html("time"))).toEqual(["За часом"]);
  });

  it("за замовчуванням порядок за ТЗ 6.4: нові зверху", () => {
    expect(DEFAULT_PRODUCTION_SORT).toBe("new");
  });

  it("порядок пам'ятає пристрій окремим ключем, а не профіль", () => {
    expect(SORT_STORAGE_KEY).toBe("icelab.production.sort");
    expect(Object.values(DEVICE_STORAGE_KEYS)).not.toContain(SORT_STORAGE_KEY);
  });

  it("екран застосовує вибраний порядок до карток і показує вибір", () => {
    const board = read("src/components/productionPage/ProductionBoard.tsx");
    expect(board).toContain("useProductionSort()");
    expect(board).toContain("sortProductionQueue(cards, sortMode)");
    expect(board).toContain("orderedCards.map(");
    // Вибір порядку у вікні зі значка звуку (D347).
    expect(board).toContain("<ProductionSignalButton sortMode={sortMode}");
    expect(read("src/components/productionPage/ProductionSignalButton.tsx")).toContain(
      "<ProductionSortControl",
    );
  });
});
