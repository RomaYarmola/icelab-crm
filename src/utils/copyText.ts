/**
 * Копіює текст, який ще готується (наприклад, посилання створює сервер). Safari на iPhone дозволяє
 * запис лише одразу після натискання, тому буферу віддаємо обіцянку, а не чекаємо на текст.
 * `false`: скопіювати не вдалось, текст треба показати.
 */
export async function copyWhenReady(text: Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined") {
      await navigator.clipboard.writeText(await text);
    } else {
      const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
      // Буфер міг відмовити раніше, ніж готовий текст: його помилку покаже той, хто викликав.
      blob.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    }
    return true;
  } catch {
    return false;
  }
}
