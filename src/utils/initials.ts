/**
 * Перша літера чи цифра імені великою для круглої мітки (D343): розділові знаки й лапки на початку
 * пропускаємо («_ab.cake» дає «A», ««Піротехнік»» дає «П»). Без жодної літери чи цифри дає «?».
 */
export function getInitial(fullName: string): string {
  const first = Array.from(fullName).find((char) => /[\p{L}\p{N}]/u.test(char));
  return first ? first.toLocaleUpperCase("uk-UA") : "?";
}
