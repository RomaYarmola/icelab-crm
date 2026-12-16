/** Назви місяців для таблиці й форми плану (D322). */
export const MONTH_NAMES = [
  "Січень",
  "Лютий",
  "Березень",
  "Квітень",
  "Травень",
  "Червень",
  "Липень",
  "Серпень",
  "Вересень",
  "Жовтень",
  "Листопад",
  "Грудень",
] as const;

/** Короткі підписи під стовпчиками графіка. */
export const MONTH_SHORT = MONTH_NAMES.map((name) => name.slice(0, 3));

/** Відсоток виконання плану, цілим; `null`, коли плану немає. */
export const percentOf = (value: number, plan: number | null): number | null =>
  plan && plan > 0 ? Math.round((value / plan) * 100) : null;

/** Зміна до минулого року, цілим відсотком; `null`, коли минулого року продажів не було. */
export const deltaOf = (value: number, previous: number): number | null =>
  previous > 0 ? Math.round((value / previous - 1) * 100) : null;
