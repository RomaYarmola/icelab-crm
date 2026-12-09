import { describe, expect, it } from "vitest";
import { normalizeHeader, readTable } from "@/migration/sheet-table";

const SPEC = {
  date: ["Дата", "Дата замовлення"],
  client: ["Код клієнта", "Клієнт"],
  kg: ["Кількість льоду (кг)", "кг"],
  note: ["Нотатка"],
} as const;

describe("таблиця з аркуша", () => {
  it("normalizeHeader: регістр, пробіли, двокрапка, апостроф", () => {
    expect(normalizeHeader("  Кількість   ЛЬОДУ (кг): ")).toBe("кількість льоду (кг)");
    expect(normalizeHeader("Дитячі св`ята")).toBe("дитячі св'ята");
    expect(normalizeHeader(null)).toBe("");
  });

  it("знаходить колонки за назвою, у будь-якому порядку, із зайвими колонками", () => {
    const matrix = [
      ["Зайве", "кг", "Клієнт", "Дата замовлення", "Ще зайве"],
      ["x", 40, "АА1", "13.11", "y"],
      ["x", 25, "АА2", "14.11", "y"],
    ];
    const table = readTable(matrix, SPEC, { required: ["date", "client", "kg"] });
    expect(table.headerRow).toBe(1);
    expect(table.missing).toEqual([]);
    expect(table.columns).toEqual({ kg: 1, client: 2, date: 3 });
    expect(table.rows).toEqual([
      { rowNumber: 2, cells: { date: "13.11", client: "АА1", kg: 40, note: null } },
      { rowNumber: 3, cells: { date: "14.11", client: "АА2", kg: 25, note: null } },
    ]);
  });

  it("шукає заголовки нижче, під назвою таблиці й порожніми рядками", () => {
    const matrix = [
      ["Замовлення Icelab"],
      [],
      ["Дата", "Код клієнта", "Кількість льоду (кг)"],
      ["13.11", "АА1", 40],
    ];
    const table = readTable(matrix, SPEC, { required: ["date", "client", "kg"] });
    expect(table.headerRow).toBe(3);
    expect(table.rows.map((row) => row.rowNumber)).toEqual([4]);
  });

  it("пропускає порожні й підсумкові рядки та рахує їх", () => {
    const matrix = [
      ["Дата", "Клієнт", "кг"],
      ["13.11", "АА1", 40],
      [null, null, null],
      ["", "  ", null],
      ["Разом", null, 40],
      ["14.11", "АА2", 25],
    ];
    const table = readTable(matrix, SPEC, { required: ["date", "client", "kg"] });
    expect(table.rows.map((row) => row.rowNumber)).toEqual([2, 6]);
    expect(table.skippedEmpty).toBe(2);
    expect(table.skippedTotals).toBe(1);
  });

  it("рядок, де заповнена лише зайва колонка, порожній (зайві колонки не рахуємо)", () => {
    const matrix = [
      ["Дата", "Клієнт", "кг", "Коментар менеджера"],
      [null, null, null, "щось"],
    ];
    const table = readTable(matrix, SPEC, { required: ["date", "client", "kg"] });
    expect(table.rows).toEqual([]);
    expect(table.skippedEmpty).toBe(1);
  });

  it("повідомляє, яких обов'язкових колонок немає, і читає те, що є", () => {
    const matrix = [
      ["Дата", "Клієнт"],
      ["13.11", "АА1"],
    ];
    const table = readTable(matrix, SPEC, { required: ["date", "client", "kg"] });
    expect(table.missing).toEqual(["kg"]);
    expect(table.headerRow).toBe(1);
    expect(table.rows[0]?.cells.kg).toBeNull();
  });

  it("аркуш без жодного відомого заголовка дає порожній результат і всі колонки в missing", () => {
    const table = readTable([["щось"], ["інше"]], SPEC, { required: ["date", "client"] });
    expect(table).toMatchObject({ headerRow: 0, missing: ["date", "client"], rows: [] });
  });

  it("зараховує перший збіг, якщо заголовок повторюється", () => {
    const matrix = [
      ["Дата", "Клієнт", "Клієнт"],
      ["13.11", "АА1", "інший"],
    ];
    const table = readTable(matrix, SPEC, { required: ["date", "client"] });
    expect(table.columns.client).toBe(1);
    expect(table.rows[0]?.cells.client).toBe("АА1");
  });
});
