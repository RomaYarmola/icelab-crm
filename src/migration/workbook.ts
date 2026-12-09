import readExcelFile from "read-excel-file/node";

/**
 * Читання файлу XLSX із диска (міграція B7, D77): усі аркуші як двовимірні масиви значень
 * (текст, число, `Date` або `null`). Файл це знімок таблиці Google, вивантажений вручну в
 * `data/migration/`. Далі аркуші розбирає `readTable`. Читання з диска не тестуємо на справжніх
 * таблицях у репозиторії (там персональні дані): тести будують файли з вигаданих даних.
 */

export type SheetData = {
  name: string;
  matrix: unknown[][];
};

/** Джерело: шлях до файлу або його вміст у пам'яті. */
export type WorkbookSource = string | Buffer;

/** Усі аркуші файлу в порядку, як вони йдуть у книзі. */
export async function readWorkbook(source: WorkbookSource): Promise<SheetData[]> {
  const sheets = await readExcelFile(source);
  return sheets.map((sheet) => ({ name: sheet.sheet, matrix: sheet.data as unknown[][] }));
}

/** Аркуш за назвою без урахування регістру й зайвих пробілів по краях. */
export function findSheet(sheets: readonly SheetData[], name: string): SheetData | undefined {
  const wanted = name.trim().toLowerCase();
  return sheets.find((sheet) => sheet.name.trim().toLowerCase() === wanted);
}
