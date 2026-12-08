/**
 * Тексти про лід замовлення, у якому видів може бути кілька (D269). Чисті функції: ними
 * користуються екрани, повідомлення в Telegram і вивантаження.
 */

export type IceLineText = { name: string | null; kg: number };

const number = (value: number) => value.toLocaleString("uk-UA", { maximumFractionDigits: 3 });

/** «16 мм, 3 мм»: лише назви, для списків. `null`, якщо виду немає. */
export function iceNames(lines: IceLineText[]): string | null {
  return (
    lines
      .map((line) => line.name)
      .filter(Boolean)
      .join(", ") || null
  );
}

/** «16 мм 10 кг + 3 мм 5 кг»: види з кілограмами. Порожнє, якщо немає ні виду, ні кілограмів. */
export function describeIce(lines: IceLineText[]): string {
  return lines
    .map((line) =>
      [line.name, line.kg > 0 ? `${number(line.kg)} кг` : null].filter(Boolean).join(" "),
    )
    .filter(Boolean)
    .join(" + ");
}
