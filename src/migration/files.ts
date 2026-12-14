import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Checksums, RehearsalRecord } from "./run";
import type { Books } from "./sources";
import { readWorkbook, type SheetData } from "./workbook";

/** Локальні файли переносу в `data/migration/` (D87): таблиці й запис про останню репетицію. */

const FILES = { kyiv: "kyiv.xlsx", lviv: "lviv.xlsx", prices: "rozrahunky.xlsx" } as const;
export const REHEARSAL_FILE = "last-rehearsal.json";

export async function readBooks(dir: string, needPrices: boolean) {
  const checksums: Checksums = {};
  const read = async (name: string, required: boolean): Promise<SheetData[] | null> => {
    const path = join(dir, name);
    if (!existsSync(path)) {
      if (!required) {
        console.log(`Файлу ${path} немає: ціни з «розрахунків» не враховано.\n`);
        return null;
      }
      throw new Error(`Немає файлу ${path}. Вивантажте таблицю як Microsoft Excel під цим іменем.`);
    }
    const buffer = readFileSync(path);
    checksums[name] = createHash("sha256").update(buffer).digest("hex");
    return readWorkbook(buffer);
  };
  const books: Books = {
    kyiv: (await read(FILES.kyiv, true))!,
    lviv: (await read(FILES.lviv, true))!,
    prices: await read(FILES.prices, needPrices),
  };
  return { books, checksums };
}

export function readRehearsalRecord(dir: string): RehearsalRecord | null {
  const path = join(dir, REHEARSAL_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RehearsalRecord) : null;
}
