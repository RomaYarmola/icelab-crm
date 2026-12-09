import { cellText, isBlank } from "./cells";

/**
 * Аркуш як таблиця з іменованими колонками (міграція B7, D77). У таблицях Києва й Львова колонки
 * стоять у різному порядку, мають різні написання заголовків і зайві колонки, тому шукаємо їх за
 * назвою заголовка, а не за номером. Чисті функції: на вхід двовимірний масив, який віддає читач XLSX.
 */

export type Matrix = readonly (readonly unknown[])[];

/** Поле → допустимі написання заголовка колонки (порівнюються без регістру й зайвих пробілів). */
export type ColumnSpec<F extends string> = Record<F, readonly string[]>;

export type TableRow<F extends string> = {
  /** Номер рядка на аркуші, з 1: за ним протокол вказує на проблемний рядок. */
  rowNumber: number;
  cells: Record<F, unknown>;
};

export type TableResult<F extends string> = {
  /** Номер рядка із заголовками (з 1) або 0, якщо жодного заголовка не знайдено. */
  headerRow: number;
  /** Обов'язкові поля, колонок яких на аркуші немає. */
  missing: F[];
  /** Знайдені колонки: поле → номер колонки з 0. */
  columns: Partial<Record<F, number>>;
  rows: TableRow<F>[];
  skippedEmpty: number;
  skippedTotals: number;
};

/** Заголовок для порівняння: малі літери, лапки-апострофи однакові, пробіли стиснуті. */
export function normalizeHeader(value: unknown): string {
  return cellText(value)
    .toLowerCase()
    .replace(/[`´’ʼ‘]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/[:.]+$/, "")
    .trim();
}

/** Підсумкові рядки внизу аркуша («Разом», «Всього») у дані не входять. */
const TOTALS_LABEL = /^(разом|всього|підсумок|итого|итог|total)(?![\p{L}])/iu;

type Options<F extends string> = {
  /** Без цих колонок аркуш не вважається таблицею (поле з `missing`). */
  required: readonly F[];
  /** У скількох перших рядках шукати заголовки (над ними бувають назви й порожні рядки). */
  maxHeaderRow?: number;
};

function matchColumns<F extends string>(row: readonly unknown[], spec: ColumnSpec<F>) {
  const found: Partial<Record<F, number>> = {};
  const headers = row.map(normalizeHeader);
  for (const field of Object.keys(spec) as F[]) {
    const aliases = spec[field].map(normalizeHeader);
    const index = headers.findIndex((header) => header !== "" && aliases.includes(header));
    if (index >= 0) found[field] = index;
  }
  return found;
}

/**
 * Читає таблицю з аркуша. Рядок заголовків: перший з перших `maxHeaderRow` (за замовчуванням 15), де є
 * всі обов'язкові колонки; якщо такого немає, то той, де знайдено найбільше. Далі порожні рядки й
 * підсумкові пропускаються (їх кількість у результаті), решта віддається з клітинками за іменами полів.
 */
export function readTable<F extends string>(
  matrix: Matrix,
  spec: ColumnSpec<F>,
  options: Options<NoInfer<F>>,
): TableResult<F> {
  const limit = Math.min(matrix.length, options.maxHeaderRow ?? 15);
  let best: { index: number; columns: Partial<Record<F, number>>; score: number } | undefined;

  for (let index = 0; index < limit; index++) {
    const columns = matchColumns(matrix[index] ?? [], spec);
    const score = Object.keys(columns).length;
    if (score === 0) continue;
    const complete = options.required.every((field) => columns[field] !== undefined);
    if (complete) {
      best = { index, columns, score };
      break;
    }
    if (!best || score > best.score) best = { index, columns, score };
  }

  if (!best) {
    return {
      headerRow: 0,
      missing: [...options.required],
      columns: {},
      rows: [],
      skippedEmpty: 0,
      skippedTotals: 0,
    };
  }

  const fields = Object.keys(spec) as F[];
  const rows: TableRow<F>[] = [];
  let skippedEmpty = 0;
  let skippedTotals = 0;

  for (let index = best.index + 1; index < matrix.length; index++) {
    const source = matrix[index] ?? [];
    const cells = {} as Record<F, unknown>;
    for (const field of fields) {
      const column = best.columns[field];
      cells[field] = column === undefined ? null : (source[column] ?? null);
    }
    const filled = fields.filter((field) => !isBlank(cells[field]));
    if (filled.length === 0) {
      skippedEmpty++;
      continue;
    }
    if (TOTALS_LABEL.test(cellText(cells[filled[0]!]))) {
      skippedTotals++;
      continue;
    }
    rows.push({ rowNumber: index + 1, cells });
  }

  return {
    headerRow: best.index + 1,
    missing: options.required.filter((field) => best.columns[field] === undefined),
    columns: best.columns,
    rows,
    skippedEmpty,
    skippedTotals,
  };
}
