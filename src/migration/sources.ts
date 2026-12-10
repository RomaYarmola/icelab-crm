import { cellDate, cellNumber, cellText, isBlank } from "./cells";
import { parseLegacyClientCode } from "./client-code";
import type { SourceLocation } from "./client-merge";
import { readTable, type ColumnSpec, type TableResult } from "./sheet-table";
import { findSheet, type SheetData } from "./workbook";

/**
 * Читання трьох книг (Київ, Львів, «розрахунки») у типізовані рядки (міграція B7). Назви колонок
 * узяті з перегляду справжніх таблиць 13.11.2026; різні написання перелічено як варіанти. Чистий
 * модуль: на вхід уже прочитані аркуші, на вихід рядки й звіт по кожному аркушу.
 */

export type Books = {
  kyiv: SheetData[];
  lviv: SheetData[];
  /** Книга «розрахунки»: ціни київських замовлень і грудневі ціни клієнтів. Може бути відсутня. */
  prices: SheetData[] | null;
};

/** Назва аркуша разом із книгою, як її показують у звіті: «Київ / грудень». */
export type SheetName = string;

export type RowRef = { sheet: SheetName; rowNumber: number };

export type ClientListRow = RowRef & {
  location: SourceLocation;
  code: unknown;
  name: string;
  phone: unknown;
  price: unknown;
  iceType: unknown;
  application: unknown;
  delivery: unknown;
  status: unknown;
  manager: unknown;
  channel: unknown;
  note: unknown;
  nextAction: unknown;
  nextDate: unknown;
};

export type OrderRow = RowRef & {
  location: SourceLocation;
  date: string | null;
  rawDate: unknown;
  status: unknown;
  kgMade: unknown;
  kg: unknown;
  iceType: unknown;
  code: unknown;
  clientName: string;
  boxType: unknown;
  boxCount: unknown;
  boxStatus: unknown;
  delivery: unknown;
  comment: unknown;
  payment: unknown;
  /** «Ціна продажу льоду»: у Львові вона в самому аркуші замовлень. */
  price: unknown;
};

/** Рядок київського реєстру «Замовлення»: лише тут є номер замовлення. */
export type RegistryRow = RowRef & {
  number: number | null;
  date: string | null;
  code: unknown;
  kg: number | null;
};

export type BoxLogRow = RowRef & {
  location: SourceLocation;
  date: string | null;
  orderNumber: number | null;
  code: unknown;
  boxType: unknown;
  count: unknown;
  status: unknown;
};

export type SheetReport = {
  sheet: SheetName;
  rows: number;
  /** Обов'язкові колонки, яких на аркуші немає: з ними перенос не запускається. */
  missing: string[];
};

export type SourceData = {
  clients: ClientListRow[];
  orders: OrderRow[];
  registry: RegistryRow[];
  /** Ціна за кг із «розрахунків» за номером київського замовлення. */
  pricesByNumber: Map<number, number>;
  /** Рядки «всі клієнти» з «розрахунків»: там Роман тримає свіжі ціни (D281). */
  clientPrices: (RowRef & { code: unknown; price: unknown })[];
  boxLog: BoxLogRow[];
  /** Аркуш «Склад» як є: рядки тексту. */
  stock: string[][];
  sheets: SheetReport[];
};

// «i» у київському списку може бути і латинською, і кириличною літерою.
const CODE_HEADERS = ["i", "і", "ID", "Client id", "ID клієнта", "Код", "Код клієнта"] as const;

const CLIENT_COLUMNS = {
  code: CODE_HEADERS,
  name: ["Назва", "Назва клієнта", "Клієнт"],
  phone: ["Номер", "Телефон"],
  price: ["Ціна"],
  iceType: ["Тип продукції"],
  application: ["Застосування"],
  delivery: ["Доставка/Місто"],
  status: ["Статус"],
  manager: ["Чий клієнт"],
  channel: ["Канал"],
  note: ["Нотатка"],
  nextAction: ["Наступна дія"],
  nextDate: ["Дата наступної дії"],
} satisfies ColumnSpec<string>;

const ORDER_COLUMNS = {
  date: ["Дата"],
  status: ["статус"],
  kgMade: ["Кількість вироб. факт (кг)", "К-сть вироб. факт (кг)"],
  kg: ["Кількість на продаж (кг)", "К-сть на продаж (кг)"],
  iceType: ["Тип продукції"],
  code: CODE_HEADERS,
  clientName: ["Клієнт"],
  boxType: ["Тара тип", "Тип тари"],
  boxCount: ["Тара ксть", "Тара к-сть"],
  boxStatus: ["Тара статус"],
  delivery: ["Відправка", "Відправка/доставка", "Доставка/Відправка"],
  comment: ["Коментар"],
  payment: ["Оплата"],
  price: ["Ціна продажу льоду (грн)"],
} satisfies ColumnSpec<string>;

const REGISTRY_COLUMNS = {
  number: ["ID замовлення"],
  date: ["Дата"],
  code: CODE_HEADERS,
  kg: ["К-сть на продаж (кг)", "Кількість на продаж (кг)"],
} satisfies ColumnSpec<string>;

const PRICE_COLUMNS = {
  number: ["ID замовлення"],
  price: ["Ціна продажу льоду (грн)"],
} satisfies ColumnSpec<string>;

const BOX_LOG_COLUMNS = {
  date: ["Дата"],
  orderNumber: ["ID замовлення"],
  code: ["ID клієнта", "ID"],
  boxType: ["Тип тари", "Тара тип"],
  count: ["Тара к-сть", "Тара ксть"],
  status: ["Тара статус"],
} satisfies ColumnSpec<string>;

const MONTHS = [
  "січень",
  "лютий",
  "березень",
  "квітень",
  "травень",
  "червень",
  "липень",
  "серпень",
  "вересень",
  "жовтень",
  "листопад",
  "грудень",
];

/** Місячний аркуш: назва починається з назви місяця («листопад», «Листопад 2026»). */
export function isMonthSheet(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return MONTHS.some((month) => lower === month || lower.startsWith(`${month} `));
}

const LOCATION_LABEL: Record<SourceLocation, string> = { kyiv: "Київ", lviv: "Львів" };

/** Ціле число замовлення; нуль, від'ємне й текст дають `null`. */
function orderNumber(value: unknown): number | null {
  const number = cellNumber(value);
  return number !== null && Number.isInteger(number) && number > 0 ? number : null;
}

function report<F extends string>(
  reports: SheetReport[],
  sheet: SheetName,
  table: TableResult<F>,
): TableResult<F> {
  reports.push({ sheet, rows: table.rows.length, missing: [...table.missing] });
  return table;
}

/** Аркуш, якого в книзі немає, теж показуємо у звіті: як відсутні всі обов'язкові колонки. */
function requiredSheet(
  reports: SheetReport[],
  sheets: SheetData[],
  book: string,
  name: string,
): SheetData | null {
  const sheet = findSheet(sheets, name);
  if (!sheet) reports.push({ sheet: `${book} / ${name}`, rows: 0, missing: ["(аркуша немає)"] });
  return sheet ?? null;
}

/** `month` (1–12): місяць переносу, за ним вибирається блок цін клієнтів. */
export function readSources(books: Books, year: number, month: number): SourceData {
  const data: SourceData = {
    clients: [],
    orders: [],
    registry: [],
    pricesByNumber: new Map(),
    clientPrices: [],
    boxLog: [],
    stock: [],
    sheets: [],
  };

  for (const location of ["kyiv", "lviv"] as const) {
    const sheets = books[location];
    const book = LOCATION_LABEL[location];

    const clientSheet = requiredSheet(data.sheets, sheets, book, "всі клієнти");
    if (clientSheet) {
      const label = `${book} / ${clientSheet.name}`;
      const table = report(
        data.sheets,
        label,
        readTable(clientSheet.matrix, CLIENT_COLUMNS, { required: ["code", "name"] }),
      );
      for (const row of table.rows) {
        data.clients.push({
          ...row.cells,
          location,
          sheet: label,
          rowNumber: row.rowNumber,
          name: cellText(row.cells.name),
        });
      }
    }

    const months = sheets.filter((sheet) => isMonthSheet(sheet.name));
    if (months.length === 0) {
      data.sheets.push({
        sheet: `${book} / місячні аркуші`,
        rows: 0,
        missing: ["(аркушів немає)"],
      });
    }
    for (const month of months) {
      const label = `${book} / ${month.name}`;
      const table = report(
        data.sheets,
        label,
        readTable(month.matrix, ORDER_COLUMNS, { required: ["date", "status", "kg", "code"] }),
      );
      for (const row of table.rows) {
        data.orders.push({
          ...row.cells,
          location,
          sheet: label,
          rowNumber: row.rowNumber,
          rawDate: row.cells.date,
          date: cellDate(row.cells.date, year),
          clientName: cellText(row.cells.clientName),
        });
      }
    }

    const logSheet = findSheet(sheets, "Box log");
    if (logSheet) {
      const label = `${book} / ${logSheet.name}`;
      const table = report(
        data.sheets,
        label,
        readTable(logSheet.matrix, BOX_LOG_COLUMNS, { required: ["code", "boxType"] }),
      );
      for (const row of table.rows) {
        data.boxLog.push({
          ...row.cells,
          location,
          sheet: label,
          rowNumber: row.rowNumber,
          date: cellDate(row.cells.date, year),
          orderNumber: orderNumber(row.cells.orderNumber),
        });
      }
    }
  }

  const registry = requiredSheet(data.sheets, books.kyiv, LOCATION_LABEL.kyiv, "Замовлення");
  if (registry) {
    const label = `${LOCATION_LABEL.kyiv} / ${registry.name}`;
    const table = report(
      data.sheets,
      label,
      readTable(registry.matrix, REGISTRY_COLUMNS, { required: ["number", "date", "code", "kg"] }),
    );
    for (const row of table.rows) {
      data.registry.push({
        sheet: label,
        rowNumber: row.rowNumber,
        number: orderNumber(row.cells.number),
        date: cellDate(row.cells.date, year),
        code: row.cells.code,
        kg: cellNumber(row.cells.kg),
      });
    }
  }

  const stock = findSheet(books.kyiv, "Склад");
  if (stock) {
    data.stock = stock.matrix
      .filter((row) => row.some((cell) => !isBlank(cell)))
      .map((row) => row.map(cellText));
  }

  readPriceBook(books.prices, month, data);
  return data;
}

function readPriceBook(sheets: SheetData[] | null, month: number, data: SourceData): void {
  if (!sheets) return;
  for (const sheet of sheets.filter((item) => isMonthSheet(item.name))) {
    const label = `розрахунки / ${sheet.name}`;
    const table = report(
      data.sheets,
      label,
      readTable(sheet.matrix, PRICE_COLUMNS, { required: ["number", "price"] }),
    );
    for (const row of table.rows) {
      const number = orderNumber(row.cells.number);
      const price = cellNumber(row.cells.price);
      if (number !== null && price !== null && price > 0) data.pricesByNumber.set(number, price);
    }
  }

  readClientPrices(sheets, month, data);
}

/**
 * «розрахунки / всі клієнти» (D281) це не одна таблиця, а блоки за місяцями: над блоком назва місяця,
 * код клієнта в тій самій колонці, ціна через одну праворуч. Беремо блок місяця переносу, а коли його
 * ще немає, найближчий попередній.
 */
function readClientPrices(sheets: SheetData[], month: number, data: SourceData): void {
  const sheet = findSheet(sheets, "всі клієнти");
  if (!sheet) return;

  const labels = sheet.matrix.flatMap((row, rowIndex) =>
    row.flatMap((cell, column) => {
      const index = MONTHS.indexOf(cellText(cell).toLowerCase());
      return index < 0 ? [] : [{ month: index + 1, rowIndex, column, name: cellText(cell) }];
    }),
  );
  let block: (typeof labels)[number] | undefined;
  for (let back = 0; back < 12 && !block; back++) {
    const wanted = ((month - 1 - back + 12) % 12) + 1;
    block = labels.filter((label) => label.month === wanted).at(-1);
  }
  if (!block) {
    data.sheets.push({
      sheet: `розрахунки / ${sheet.name}`,
      rows: 0,
      missing: ["(блоку з назвою місяця немає)"],
    });
    return;
  }

  const { rowIndex, column } = block;
  const label = `розрахунки / ${sheet.name} (${block.name})`;
  const next = labels.find((other) => other.column === column && other.rowIndex > rowIndex);
  for (let index = rowIndex + 1; index < (next?.rowIndex ?? sheet.matrix.length); index++) {
    const code = sheet.matrix[index]![column];
    const price = sheet.matrix[index]![column + 2];
    if (parseLegacyClientCode(code).kind !== "code" || isBlank(price)) continue;
    data.clientPrices.push({ sheet: label, rowNumber: index + 1, code, price });
  }
  data.sheets.push({ sheet: label, rows: data.clientPrices.length, missing: [] });
}
