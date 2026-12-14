import { sheetOf, type ExportSheet } from "@/server/export-xlsx";
import type { CardSource } from "./client-merge";
import type { MigrationPlan, PlannedCard } from "./plan";
import { maskPhones, PROBLEM_LABELS } from "./report";
import type { CrmSnapshot, SnapshotClient } from "./snapshot";
import type { SourceData } from "./sources";

/**
 * Списки на звірку для замовника (B7, крок 4.3). Файл з назвами клієнтів лежить лише локально в
 * data/migration/ (D87), телефони в ньому замасковані (D86). Остання колонка кожного списку
 * порожня: туди вписують відповідь.
 */

/** Рядок `data/migration/managers-differences.csv`: менеджер у таблиці й за списками від Романа. */
export type ManagerDifference = { code: string; inSheet: string; byLists: string };

type Cell = string | number | null;
type Column = { header: string; kind?: "text" | "number" | "money" | "date" };

/** Аркуш із рядків-масивів. Увесь текст проходить через маску телефонів. */
function table(name: string, columns: Column[], rows: Cell[][]): ExportSheet<unknown> {
  return sheetOf<Cell[]>({
    name,
    columns: columns.map((column, index) => ({
      header: column.header,
      kind: column.kind ?? "text",
      value: (row) => {
        const value = row[index] ?? null;
        // Дата `2026-12-01` схожа на телефон, тож її не маскуємо.
        return typeof value === "string" && column.kind !== "date" ? maskPhones(value) : value;
      },
    })),
    rows,
  });
}

const CITY = { kyiv: "Київ", lviv: "Львів" } as const;
const BY = {
  name: "однакова назва",
  phone: "однаковий телефон",
  same_list: "той самий код в одному списку",
} as const;
const NO_MANAGER = "без менеджера";

const byCode = (a: string, b: string) => a.localeCompare(b, "uk", { numeric: true });
const column = (header: string, kind?: Column["kind"]): Column => ({ header, kind });

export function reconciliationSheets(
  data: SourceData,
  plan: MigrationPlan,
  crm: CrmSnapshot,
  differences: readonly ManagerDifference[],
): ExportSheet<unknown>[] {
  const inCrm = new Map<string, SnapshotClient>(crm.clients.map((client) => [client.code, client]));
  const cards = new Map<string, PlannedCard>(plan.cards.map((card) => [card.code, card]));
  const nameOf = (code: string) => inCrm.get(code)?.name ?? cards.get(code)?.name ?? "";
  const managerOf = (code: string) => inCrm.get(code)?.manager ?? NO_MANAGER;

  const sheetName = new Map(
    data.clients.map((row) => [`${row.location}:${row.rowNumber}`, row.name]),
  );
  const described = (source: Omit<CardSource, "legacyCode">, code: string) =>
    `${CITY[source.location]}, рядок ${source.rowNumber}: ${code} «${
      sheetName.get(`${source.location}:${source.rowNumber}`) ?? ""
    }»`;

  const debts = [...crm.debts]
    .sort(
      (a, b) =>
        (a.manager ?? "яяя").localeCompare(b.manager ?? "яяя", "uk") ||
        byCode(a.code, b.code) ||
        a.boxType.localeCompare(b.boxType, "uk"),
    )
    .map((debt) => [
      debt.manager ?? NO_MANAGER,
      debt.code,
      debt.name,
      debt.boxType,
      debt.count,
      debt.sinceDate,
      debt.sourceRow,
      null,
    ]);

  const duplicates = plan.reviews.flatMap((review) => {
    if (review.kind !== "possible_duplicate") return [];
    const [first, second] = review.codes;
    const side = (code: string) => [
      code,
      nameOf(code),
      managerOf(code),
      inCrm.get(code)?.orders ?? 0,
    ];
    return [[...side(first), ...side(second), BY[review.by], null]];
  });

  const merged = plan.reviews.flatMap((review) => {
    if (review.kind === "merged") {
      return [
        [
          "Два рядки зведено в одну картку",
          review.code,
          nameOf(review.code),
          review.rows.map((row) => described(row, row.legacyCode)).join("; "),
          BY[review.by],
          null,
        ],
      ];
    }
    if (review.kind === "renumbered") {
      return [
        [
          "Код зайнятий іншим клієнтом, дали новий",
          review.to,
          nameOf(review.to),
          described(review, review.from),
          `старий код ${review.from}`,
          null,
        ],
      ];
    }
    return [];
  });

  const prices: Cell[][] = [];
  for (const problem of plan.problems) {
    if (problem.kind === "price_check") {
      const code = problem.detail ?? "";
      const written = cards
        .get(code)
        ?.notes.find((note) => note.startsWith("Ціна в таблиці: "))
        ?.slice("Ціна в таблиці: ".length);
      prices.push([
        code,
        nameOf(code),
        managerOf(code),
        "У клітинці не одна ціна",
        written ?? "",
        cards.get(code)?.price ?? null,
        null,
      ]);
    }
    if (problem.kind === "price_differs") {
      const found = /^(.+): (\S+) і (\S+)$/.exec(problem.detail ?? "");
      if (!found) continue;
      const [, code, listPrice, freshPrice] = found;
      prices.push([
        code!,
        nameOf(code!),
        managerOf(code!),
        "Різні ціни у двох таблицях",
        `у списку клієнтів ${listPrice}, у «розрахунках» ${freshPrice}`,
        cards.get(code!)?.price ?? null,
        null,
      ]);
    }
  }
  prices.sort(
    (a, b) => String(a[3]).localeCompare(String(b[3]), "uk") || byCode(`${a[0]}`, `${b[0]}`),
  );

  const managers = [...differences]
    .sort((a, b) => byCode(a.code, b.code))
    .map((row) => [
      row.code,
      nameOf(row.code),
      row.inSheet,
      row.byLists,
      managerOf(row.code),
      null,
    ]);

  const noClient = crm.placeholderOrders.map((order) => [
    order.number,
    order.date,
    order.location,
    order.kg,
    order.deliveryText,
    order.comment,
    null,
  ]);

  const lost = plan.problems
    .filter((problem) => problem.level === "error")
    .map((problem) => [
      PROBLEM_LABELS[problem.kind],
      problem.sheet,
      problem.rowNumber || null,
      problem.detail ?? "",
      null,
    ]);

  const lists = [
    {
      sheet: table(
        "Бокси у клієнтів",
        [
          column("Менеджер"),
          column("Код"),
          column("Клієнт"),
          column("Тара"),
          column("Кількість", "number"),
          column("З якої дати", "date"),
          column("Звідки в таблиці"),
          column("Скільки насправді"),
        ],
        debts,
      ),
      todo: "Кожен менеджер перевіряє своїх клієнтів і вписує, скільки боксів там насправді.",
    },
    {
      sheet: table(
        "Можливі дублі",
        [
          column("Код"),
          column("Клієнт"),
          column("Менеджер"),
          column("Замовлень у CRM", "number"),
          column("Другий код"),
          column("Другий клієнт"),
          column("Менеджер другого"),
          column("Замовлень другого", "number"),
          column("Що збігається"),
          column("Це один клієнт?"),
        ],
        duplicates,
      ),
      todo: "Дві картки схожі, ми їх не зводили. Напишіть «так» чи «ні».",
    },
    {
      sheet: table(
        "Зведені й нові коди",
        [
          column("Що зроблено"),
          column("Код у CRM"),
          column("Клієнт"),
          column("Було в таблицях"),
          column("За чим видно"),
          column("Правильно?"),
        ],
        merged,
      ),
      todo: "Перевірте, що зведені рядки це один клієнт, а новий код отримав саме інший.",
    },
    {
      sheet: table(
        "Ціна клієнта",
        [
          column("Код"),
          column("Клієнт"),
          column("Менеджер"),
          column("Чому тут"),
          column("У таблиці"),
          column("Перенесено в CRM", "money"),
          column("Правильна ціна"),
        ],
        prices,
      ),
      todo: "Впишіть правильну ціну там, де перенесена не та.",
    },
    {
      sheet: table(
        "Менеджери",
        [
          column("Код"),
          column("Клієнт"),
          column("У таблиці"),
          column("За вашими списками"),
          column("Зараз у CRM"),
          column("Хто насправді"),
        ],
        managers,
      ),
      todo: "У таблиці вказано одного менеджера, у ваших списках іншого. Хто насправді?",
    },
    {
      sheet: table(
        "Замовлення без клієнта",
        [
          column("№", "number"),
          column("Дата", "date"),
          column("Місто"),
          column("Кг", "number"),
          column("Відправка"),
          column("Коментар"),
          column("Хто клієнт"),
        ],
        noClient,
      ),
      todo: "У таблиці замість клієнта «Новий клієнт». Якщо знаєте, хто це, впишіть код.",
    },
    {
      sheet: table(
        "Не перенеслося",
        [
          column("Чому"),
          column("Аркуш"),
          column("Рядок", "number"),
          column("Значення"),
          column("Виправлено"),
        ],
        lost,
      ),
      todo: "Цих рядків у CRM немає. Виправте їх у таблиці, тоді при наступному переносі вони зайдуть.",
    },
  ];

  const guide = table(
    "Що перевірити",
    [column("Вкладка"), column("Рядків", "number"), column("Що зробити")],
    lists.map(({ sheet, todo }) => [sheet.name, sheet.rows.length, todo]),
  );
  return [guide, ...lists.map((list) => list.sheet)];
}

/** Читає `Код;У таблиці;За списками` (з BOM чи без). */
export function parseManagerDifferences(text: string): ManagerDifference[] {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(";").map((cell) => cell.replace(/^"|"$/g, "").trim()))
    .filter((cells) => cells[0])
    .map(([code, inSheet = "", byLists = ""]) => ({ code: code!, inSheet, byLists }));
}
