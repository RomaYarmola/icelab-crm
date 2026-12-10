import type { MigrationPlan, Problem, ProblemKind } from "./plan";
import type { SheetReport } from "./sources";

/**
 * Звіт прогону (B7). У термінал ідуть лише кількості (D87); рядки з проблемами пишуться у локальний
 * файл, телефони в ньому маскуються (D86). Повний протокол для Романа це PR 3.
 */

export const PROBLEM_LABELS: Record<ProblemKind, string> = {
  no_date: "замовлення без дати",
  order_status_unknown: "невідомий статус замовлення",
  order_status_empty: "порожній статус, вважаємо виконаним",
  order_without_kg: "замовлення без кілограмів",
  order_without_registry_number: "київське замовлення без номера в реєстрі",
  registry_number_kg_differs: "номер із реєстру зіставлено, хоча кілограми різні",
  registry_duplicate_number: "повторний номер у реєстрі",
  registry_without_details: "номер у реєстрі без рядка в місячних аркушах",
  ice_type_default: "порожній тип льоду, поставлено 16 мм",
  ice_type_unknown: "невідомий тип льоду",
  price_from_client: "ціни в таблиці немає, взято ціну клієнта",
  price_from_list: "ціни в таблиці немає, взято прайс",
  price_missing: "ціну не знайдено",
  planned_without_price: "заплановане без ціни стане чернеткою",
  cash_over_total: "готівка більша за суму замовлення",
  box_count_assumed: "кількість тари не вказана, взято 1",
  box_type_unknown: "тара, якої немає в довіднику",
  debt_without_client: "борг боксів без клієнта",
  client_without_code: "клієнт без коду",
  client_bad_code: "незрозумілий код клієнта",
  client_without_name: "клієнт без назви",
  client_renumbered: "клієнт отримав новий код",
  client_merged: "два рядки зведено в одну картку",
  client_possible_duplicate: "можливий дубль клієнта",
  client_status_unknown: "невідомий статус клієнта",
  client_from_other_city: "код із списку іншого міста",
  client_unknown: "замовлення без визначеного клієнта",
  client_to_clarify: "коду немає в списку: картка «уточнити»",
  price_check: "ціну клієнта уточнити",
  price_differs: "ціна клієнта відрізняється між таблицями",
};

const kilograms = (value: number) => Math.round(value * 1000) / 1000;

export function summaryLines(plan: MigrationPlan, sheets: SheetReport[]): string[] {
  const lines = ["Аркуші (рядків із даними):"];
  for (const sheet of sheets) {
    const missing = sheet.missing.length > 0 ? ` (немає: ${sheet.missing.join(", ")})` : "";
    lines.push(`  ${sheet.sheet}: ${sheet.rows}${missing}`);
  }

  const months = new Map<string, { count: number; kg: number }>();
  for (const order of plan.orders) {
    const key = `${order.date.slice(0, 7)} ${order.location === "kyiv" ? "Київ" : "Львів"}`;
    const total = months.get(key) ?? { count: 0, kg: 0 };
    months.set(key, { count: total.count + 1, kg: total.kg + order.kg });
  }
  lines.push("", "Замовлення за місяцями:");
  for (const [month, total] of [...months].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`  ${month}: ${total.count}, ${kilograms(total.kg)} кг`);
  }

  const boxes = plan.debts.reduce((sum, debt) => sum + debt.count, 0);
  lines.push(
    "",
    `Буде створено: клієнтів ${plan.cards.length}, замовлень ${plan.orders.length}, ` +
      `записів боргу боксів ${plan.debts.length} (боксів ${boxes}).`,
  );
  if (plan.beforeSince > 0) lines.push(`Раніших за дату --since не взято: ${plan.beforeSince}.`);

  for (const level of ["error", "warning"] as const) {
    const counts = new Map<ProblemKind, number>();
    for (const problem of plan.problems) {
      if (problem.level === level) counts.set(problem.kind, (counts.get(problem.kind) ?? 0) + 1);
    }
    if (counts.size === 0) continue;
    lines.push("", level === "error" ? "Не перенесеться:" : "Перенесеться, але перевірити:");
    for (const [kind, count] of [...counts].sort((a, b) => b[1] - a[1])) {
      lines.push(`  ${PROBLEM_LABELS[kind]}: ${count}`);
    }
  }
  return lines;
}

/** Ховає номери телефонів у тексті клітинки. */
export function maskPhones(text: string): string {
  return text.replace(/\+?\d(?:[\s()-]*\d){8,}/g, "***");
}

/** Список проблемних рядків для Excel (роздільник «;», з BOM). */
export function problemsCsv(problems: readonly Problem[]): string {
  const cell = (value: string | number) => {
    const text = String(value);
    // Значення з таблиці не має виконуватись як формула, коли файл відкривають в Excel.
    const safe = /^[=+\-@\t]/.test(text) ? `'${text}` : text;
    return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const rows = problems.map((problem) =>
    [
      problem.level === "error" ? "не перенесено" : "перевірити",
      PROBLEM_LABELS[problem.kind],
      problem.sheet,
      problem.rowNumber || "",
      maskPhones(problem.detail ?? ""),
    ]
      .map(cell)
      .join(";"),
  );
  return `﻿${["Рівень;Що сталося;Аркуш;Рядок;Значення", ...rows].join("\r\n")}\r\n`;
}
