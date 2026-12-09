import { describe, expect, it } from "vitest";
import { buildWorkbook, sheetOf, type ExportColumn } from "@/server/export-xlsx";
import { cellDate, cellNumber } from "@/migration/cells";
import { readTable } from "@/migration/sheet-table";
import { findSheet, readWorkbook } from "@/migration/workbook";

type Row = { date: string | null; client: string; kg: number | null; price: string };

// Файл із вигаданих даних, схожий на місячний аркуш і «всі клієнти»: різні заголовки, брудні значення.
const orderColumns: ExportColumn<Row>[] = [
  { header: "Дата замовлення", kind: "date", value: (r) => r.date },
  { header: "Код клієнта", kind: "text", value: (r) => r.client },
  { header: "Кількість льоду (кг)", kind: "number", value: (r) => r.kg },
  { header: "Ціна", kind: "text", value: (r) => r.price },
];

const rows: Row[] = [
  { date: "2026-11-13", client: "AA16", kg: 40, price: "75" },
  { date: "2026-11-14", client: "ТЕ12", kg: 12.5, price: "63 від 100кг" },
  { date: null, client: "", kg: null, price: "" },
];

describe("читання файлу XLSX з аркушами", () => {
  it("віддає аркуші за назвою, дати як дати, числа як числа, і таблиця читається за заголовками", async () => {
    const file = await buildWorkbook([
      sheetOf({ name: "Листопад", columns: orderColumns, rows }),
      sheetOf({ name: "всі клієнти", columns: orderColumns, rows: [] }),
    ]);

    const sheets = await readWorkbook(file);
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Листопад", "всі клієнти"]);
    expect(findSheet(sheets, " листопад ")?.name).toBe("Листопад");
    expect(findSheet(sheets, "грудень")).toBeUndefined();

    const table = readTable(
      findSheet(sheets, "Листопад")!.matrix,
      {
        date: ["Дата замовлення", "Дата"],
        client: ["Код клієнта"],
        kg: ["Кількість льоду (кг)"],
        price: ["Ціна"],
      },
      { required: ["date", "client", "kg"] },
    );

    expect(table.missing).toEqual([]);
    expect(table.rows).toHaveLength(2);
    expect(cellDate(table.rows[0]?.cells.date)).toBe("2026-11-13");
    expect(cellNumber(table.rows[0]?.cells.kg)).toBe(40);
    expect(cellNumber(table.rows[1]?.cells.kg)).toBe(12.5);
    expect(table.rows[1]?.cells.price).toBe("63 від 100кг");
    expect(table.rows[1]?.rowNumber).toBe(3);
  });

  it("порожній аркуш має лише заголовки", async () => {
    const file = await buildWorkbook([
      sheetOf({ name: "Порожній", columns: orderColumns, rows: [] }),
    ]);
    const [sheet] = await readWorkbook(file);
    expect(sheet?.matrix).toHaveLength(1);
  });
});
