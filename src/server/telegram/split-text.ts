/** Обмеження Telegram 4096 знаків; із запасом. */
const MAX_TEXT = 4000;

/**
 * Довгий текст ділимо між абзацами на кілька повідомлень; абзац, який сам не вміщається (список на
 * десятки замовлень), між рядками.
 */
export function splitText(text: string, max: number = MAX_TEXT): string[] {
  const pieces = text
    .split("\n\n")
    .flatMap((block) =>
      block.length <= max
        ? [{ separator: "\n\n", text: block }]
        : block
            .split("\n")
            .map((line, index) => ({ separator: index === 0 ? "\n\n" : "\n", text: line })),
    );
  const parts: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const next = current === "" ? piece.text : `${current}${piece.separator}${piece.text}`;
    if (next.length > max && current !== "") {
      parts.push(current);
      current = piece.text;
    } else {
      current = next;
    }
  }
  if (current !== "") parts.push(current);
  return parts;
}
