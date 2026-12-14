import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedReferenceData } from "@/db/seed";
import { applyMigration } from "@/migration/apply";
import { parseManagerDifferences, reconciliationSheets } from "@/migration/lists";
import { buildPlan } from "@/migration/plan";
import { readSnapshot } from "@/migration/snapshot";
import { readSources, type Books } from "@/migration/sources";
import type { ExportSheet } from "@/server/export-xlsx";
import { createTestDb } from "../db/harness";
import { makeProfile } from "../db/helpers";
import { fakeBooks } from "./fixtures";

/** Вигадані таблиці плюс дубль за телефоном і замовлення без клієнта з телефоном у відправці. */
function booksWithCases(): Books {
  const books = fakeBooks();
  const lvivClients = books.lviv.find((sheet) => sheet.name === "всі клієнти")!;
  lvivClients.matrix.push(["ЛВ2", "Тест Другий", "+380502220001"]);
  const december = books.kyiv.find((sheet) => sheet.name === "грудень")!;
  december.matrix.push([
    "04.12.2026",
    "Виконано",
    5,
    5,
    "16мм",
    "404",
    "Новий клієнт",
    "",
    "",
    "",
    "самовивіз 0503330003",
    "разовий",
  ]);
  return books;
}

/** Рядки аркуша як значення клітинок, у порядку колонок. */
const cells = (sheet: ExportSheet<unknown>) =>
  sheet.rows.map((row) => sheet.columns.map((column) => column.value(row)));

describe("списки на звірку", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let sheets: ExportSheet<unknown>[];
  const sheet = (name: string) => cells(sheets.find((item) => item.name === name)!);

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedReferenceData(ctx.db);
    const ownerId = (await makeProfile(ctx.db, { role: "owner", fullName: "Тест Власник" })).id;
    await makeProfile(ctx.db, { fullName: "Олексій Тестовий" });

    const data = readSources(booksWithCases(), 2026, 12);
    const plan = buildPlan(data, { since: "2026-12-01" });
    await applyMigration(ctx.db, plan, {
      source: "rehearsal",
      actorId: ownerId,
      runDate: "2026-12-10",
      nextNumber: 100_000,
    });
    sheets = reconciliationSheets(data, plan, await readSnapshot(ctx.db), [
      { code: "АА1", inSheet: "Олексій", byLists: "Роман" },
    ]);
  });
  afterAll(async () => {
    await ctx.client.close();
  });

  it("перша вкладка каже, скільки рядків у кожному списку", () => {
    const guide = sheet("Що перевірити");
    expect(guide.map((row) => row[0])).toEqual(sheets.slice(1).map((item) => item.name));
    expect(guide.map((row) => row[1])).toEqual(sheets.slice(1).map((item) => item.rows.length));
  });

  it("бокси беруться з CRM, спершу з менеджером, із датою як датою", () => {
    const rows = sheet("Бокси у клієнтів");
    expect(rows.map((row) => [row[1], row[4], row[5]])).toEqual([
      ["АА1", 2, "2026-12-01"],
      ["АА2", 3, "2026-11-15"],
    ]);
    expect(rows.at(-1)![0]).toBe("без менеджера");
  });

  it("показує дублі за телефоном і перенумеровані коди з назвами з таблиць", () => {
    expect(sheet("Можливі дублі")).toEqual([
      [
        "ЛВ1",
        "Тест Львів",
        expect.any(String),
        1,
        "ЛВ2",
        "Тест Другий",
        "без менеджера",
        0,
        "однаковий телефон",
        null,
      ],
    ]);
    const renumbered = sheet("Зведені й нові коди")[0]!;
    expect(renumbered[0]).toBe("Код зайнятий іншим клієнтом, дали новий");
    expect(renumbered[3]).toMatch(/^Львів, рядок \d+: АА1 «Зовсім інший заклад»$/);
  });

  it("ціни: і неоднозначна клітинка, і різні ціни у двох таблицях", () => {
    const rows = sheet("Ціна клієнта").map((row) => [row[0], row[3], row[4], row[5]]);
    expect(rows).toEqual([
      ["АА1", "Різні ціни у двох таблицях", "у списку клієнтів 70, у «розрахунках» 75", 75],
      ["АА2", "У клітинці не одна ціна", "63 від 100кг, 60 від 200", 63],
    ]);
  });

  it("замовлення без клієнта з CRM, телефон замаскований", () => {
    const rows = sheet("Замовлення без клієнта");
    expect(rows).toHaveLength(1);
    expect(rows[0]![1]).toBe("2026-12-04");
    expect(rows[0]![3]).toBe(5);
    expect(rows[0]![4]).toBe("самовивіз ***");
  });

  it("менеджери з файлу й рядки, що не перенеслися", () => {
    expect(sheet("Менеджери")[0]!.slice(0, 4)).toEqual(["АА1", "Тест Кафе", "Олексій", "Роман"]);
    expect(sheet("Не перенеслося").map((row) => row[0])).toContain("невідомий статус замовлення");
  });

  it("читає файл різниць із BOM", () => {
    expect(
      parseManagerDifferences("﻿Код;У таблиці;За списками\r\nАА1;Олексій;Роман\r\n\r\n"),
    ).toEqual([{ code: "АА1", inSheet: "Олексій", byLists: "Роман" }]);
  });
});
