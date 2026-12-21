/**
 * Постійні суми статей (D373). Чисті функції без бази. Рядки приходять у порядку внесення
 * (`created_at`), тож із двох сум на той самий місяць діє внесена пізніше.
 */

export type FixedRow = {
  categoryId: string;
  locationId: string | null;
  /** Перше число місяця, з якого діє сума. */
  validFrom: string;
  kopecks: number;
};

const sameScope = (a: FixedRow, b: Pick<FixedRow, "categoryId" | "locationId">) =>
  a.categoryId === b.categoryId && a.locationId === b.locationId;

/** Рядок, що діє в місяці (`YYYY-MM-01`): найпізніший місяць початку, а в ньому останній внесений. */
export function fixedRowOn<T extends FixedRow>(
  rows: T[],
  scope: Pick<FixedRow, "categoryId" | "locationId">,
  day: string,
): T | null {
  let found: T | null = null;
  for (const row of rows) {
    if (!sameScope(row, scope) || row.validFrom > day) continue;
    if (found === null || row.validFrom >= found.validFrom) found = row;
  }
  return found;
}

/** Суми всіх статей і міст, що діють у місяці; нульові (припинені) не показуємо. */
export function fixedAmountsOn<T extends FixedRow>(rows: T[], day: string): T[] {
  const scopes = new Map<string, T>();
  for (const row of rows) scopes.set(`${row.categoryId}:${row.locationId ?? ""}`, row);
  return [...scopes.values()].flatMap((scope) => {
    const row = fixedRowOn(rows, scope, day);
    return row && row.kopecks !== 0 ? [row] : [];
  });
}

/** Історія змін із сумою «було»: що діяло в цьому місяці до внесення рядка. Нові зверху. */
export function fixedHistory<T extends FixedRow>(
  rows: T[],
): (T & { previousKopecks: number | null })[] {
  return rows
    .map((row, index) => ({
      ...row,
      previousKopecks: fixedRowOn(rows.slice(0, index), row, row.validFrom)?.kopecks ?? null,
    }))
    .reverse();
}
