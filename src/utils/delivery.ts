/**
 * Текст доставки без назви способу на початку: сайт присилає «Нова Пошта, …» чи «Доставка, …», а
 * спосіб ми й так пишемо поруч, і він виходив двічі. `null`, коли крім назви нічого немає.
 * `label`: назва способу з `DELIVERY_METHOD_LABELS`.
 */
export function withoutMethodName(label: string, text: string | null | undefined): string | null {
  const value = text?.trim();
  if (!value) return null;
  const names = label === "Власна доставка" ? [label, "Доставка"] : [label];
  for (const name of names) {
    if (!value.toLowerCase().startsWith(name.toLowerCase())) continue;
    const rest = value.slice(name.length);
    // Лише коли після назви кінець або розділовий знак: «Доставка на Оболонь» лишаємо як є.
    if (!/^\s*($|[,.:;№(—–-])/u.test(rest)) continue;
    return rest.replace(/^[\s,.:;—–-]+/u, "") || null;
  }
  return value;
}
