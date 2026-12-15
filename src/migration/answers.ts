import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AnyPgDatabase } from "@/db/types";
import {
  boxDebtsLegacy,
  clientApplications,
  clientPrices,
  clients,
  clientStatuses,
  iceTypes,
  locations,
  orders,
  profiles,
} from "@/db/schema";
import { resolveLegacyDebt } from "@/server/box-debts";
import { mergeClients } from "@/server/client-merge";
import { createClient, deleteClient, updateClient } from "@/server/clients";
import type { AppUser } from "@/server/guards";
import { changeClientPrice } from "@/server/prices";
import { findManager } from "./apply";
import { normalizeClientName } from "./client-merge";
import { buildPlan, type PlannedCard } from "./plan";
import type { SourceData } from "./sources";

/**
 * Відповіді Романа на списки звірки (B7, крок 4.3; D286). Накладаються поверх перенесеної бази
 * через ті самі дії, що й в інтерфейсі, тому нічого створеного в CRM не зникає, а повторний запуск
 * нічого не міняє. Файл із відповідями лежить лише локально (`data/migration/answers.json`, D87).
 */
export const answersSchema = z.strictObject({
  /** Облік боксів починаємо з нуля: старі борги «за таблицею» закриваються. */
  boxesFromZero: z.boolean().default(false),
  /** Коди карток, які Роман просить прибрати з CRM. */
  hide: z.array(z.string()).default([]),
  merge: z
    .array(z.strictObject({ main: z.string(), duplicates: z.array(z.string()).min(1) }))
    .default([]),
  /** Коди карток, у які перенесення звело різних людей з одним кодом. */
  split: z.array(z.string()).default([]),
  /** Код → правильна ціна за кг. */
  prices: z.record(z.string(), z.number().positive()).default({}),
  /** Код → менеджер (ім'я чи повне ім'я, як у CRM). */
  managers: z.record(z.string(), z.string()).default({}),
  /**
   * Код → назва картки на момент відповіді. Коди, які перенесення видає саме (дублікати номерів), на
   * запуску можуть дістатися іншому клієнту: якщо назва не збігається, нічого не міняємо.
   */
  names: z.record(z.string(), z.string()).default({}),
});

export type Answers = z.infer<typeof answersSchema>;

export type AnswersReport = {
  split: number;
  merged: number;
  hidden: number;
  prices: number;
  managers: number;
  /** Скільки боксів боргу закрито. */
  boxes: number;
  /** Дії, які вже зроблено раніше чи нічого не міняють. */
  unchanged: number;
  /** Свідомо пропущене: читати людині, запису не заважає. */
  skipped: string[];
  /** Щось не сходиться: запис треба скасувати. */
  errors: string[];
};

/** Коди, яких стосуються відповіді (для перевірки наявності й назв). */
export function answerCodes(answers: Answers): string[] {
  return [
    ...new Set([
      ...answers.hide,
      ...answers.merge.flatMap((pair) => [pair.main, ...pair.duplicates]),
      ...answers.split,
      ...Object.keys(answers.prices),
      ...Object.keys(answers.managers),
    ]),
  ];
}

/**
 * Для кодів із `split`: картки людей з другого й наступних рядків таблиці, які перенесення звело з
 * першим. Рядок розбирається тими самими правилами, що й увесь перенос.
 */
export function splitCards(data: SourceData, codes: readonly string[]): Map<string, PlannedCard[]> {
  const plan = buildPlan(data);
  const rowOf = (location: string, rowNumber: number) =>
    data.clients.find((row) => row.location === location && row.rowNumber === rowNumber)!;
  const result = new Map<string, PlannedCard[]>();
  for (const code of codes) {
    const review = plan.reviews.find((r) => r.kind === "merged" && r.code === code);
    if (review?.kind !== "merged") continue;
    const [first, ...rest] = review.rows.map((row) => rowOf(row.location, row.rowNumber));
    const owner = normalizeClientName(first!.name);
    const others = rest.flatMap((row) => {
      if (normalizeClientName(row.name) === owner) return [];
      const alone: SourceData = {
        ...data,
        clients: [row],
        orders: [],
        registry: [],
        pricesByNumber: new Map(),
        clientPrices: [],
        boxLog: [],
      };
      return buildPlan(alone).cards;
    });
    result.set(code, others);
  }
  return result;
}

const splitMarker = (code: string) => `Виділено з ${code} (перенесення).`;

export async function applyAnswers(
  db: AnyPgDatabase,
  actor: AppUser,
  answers: Answers,
  splits: ReadonlyMap<string, PlannedCard[]>,
  today: string,
): Promise<AnswersReport> {
  const report: AnswersReport = {
    split: 0,
    merged: 0,
    hidden: 0,
    prices: 0,
    managers: 0,
    boxes: 0,
    unchanged: 0,
    skipped: [],
    errors: [],
  };

  const loaded = await db.select().from(clients);
  const byCode = new Map(loaded.map((client) => [client.code, client]));
  for (const code of answerCodes(answers)) {
    const client = byCode.get(code);
    if (!client) report.errors.push(`${code}: такої картки в CRM немає.`);
    else if (client.isPlaceholder) report.errors.push(`${code}: це службовий клієнт.`);
    else if (
      answers.names[code] !== undefined &&
      normalizeClientName(answers.names[code]) !== normalizeClientName(client.name)
    ) {
      report.errors.push(`${code}: за цим кодом тепер інший клієнт.`);
    }
  }
  if (report.errors.length > 0) return report;

  const people = (await db.select().from(profiles)).filter(
    (person) => person.isActive && (person.role === "owner" || person.role === "manager"),
  );
  const idOf = async (
    table: typeof clientStatuses | typeof iceTypes | typeof clientApplications,
    code: string | null,
  ) => {
    if (!code) return null;
    const [row] = await db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.code, code))
      .limit(1);
    return row?.id ?? null;
  };

  // 1. Розділити. Спершу, поки картки ще ніхто не чіпав.
  for (const code of answers.split) {
    const cards = splits.get(code) ?? [];
    if (cards.length === 0) {
      report.errors.push(`${code}: у таблиці немає другого рядка з іншою назвою.`);
      continue;
    }
    for (const card of cards) {
      const done = (await db.select().from(clients)).some(
        (client) =>
          client.notes?.includes(splitMarker(code)) &&
          normalizeClientName(client.name) === normalizeClientName(card.name),
      );
      if (done) {
        report.unchanged++;
        continue;
      }
      const created = await createClient(db, actor, {
        name: card.name,
        regionPrefix: code.replace(/\d+$/, "") || null,
        phone: card.phones[0] ?? null,
        managerId: card.manager ? findManager(people, card.manager) : null,
        statusId: await idOf(clientStatuses, card.statusCode),
        iceTypeId: await idOf(iceTypes, card.iceTypeCode),
        applicationId: await idOf(clientApplications, card.applicationCode),
        notes: [...card.notes, splitMarker(code)].join("\n"),
      });
      if (card.price !== null) {
        // Однакова ціна в усіх містах (D308).
        for (const { id: locationId } of await db.select({ id: locations.id }).from(locations)) {
          await changeClientPrice(db, actor, {
            clientId: created.id,
            locationId,
            pricePerKg: card.price,
            validFrom: today,
          });
        }
      }
      report.split++;
    }
  }

  // 2. Звести дублі.
  const mainOf = new Map<string, string>();
  for (const { main, duplicates } of answers.merge) {
    for (const duplicate of duplicates) {
      mainOf.set(duplicate, main);
      const target = byCode.get(main)!;
      const source = byCode.get(duplicate)!;
      if (source.mergedIntoId === target.id) {
        report.unchanged++;
      } else if (source.deletedAt || target.deletedAt) {
        report.errors.push(`${main} + ${duplicate}: одну з карток уже прибрано.`);
      } else {
        await mergeClients(db, actor, target.id, source.id);
        report.merged++;
      }
    }
  }

  // 3. Прибрати.
  for (const code of answers.hide) {
    const client = byCode.get(code)!;
    if (client.deletedAt) {
      report.unchanged++;
      continue;
    }
    const [used] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.clientId, client.id), isNull(orders.deletedAt)));
    if ((used?.n ?? 0) > 0) {
      report.skipped.push(`${code}: є замовлення (${used!.n}), картку не прибрано.`);
      continue;
    }
    await deleteClient(db, actor, client.id);
    report.hidden++;
  }

  /** Відповіді про картки, зведені в інші, стосуються головної. Прибрані пропускаємо. */
  const forCards = <T>(entries: Record<string, T>, what: string): [string, T][] => {
    const result = new Map<string, T>();
    for (const [code, value] of Object.entries(entries)) {
      const target = mainOf.get(code) ?? code;
      if (answers.hide.includes(target)) continue;
      // Відповідь про саму головну картку важливіша за відповідь про її дубль.
      if (result.has(target) && result.get(target) !== value) {
        if (target === code) result.set(target, value);
        report.skipped.push(`${target}: дві різні відповіді (${what}), взято відповідь про неї.`);
        continue;
      }
      result.set(target, value);
    }
    return [...result];
  };

  // 4. Ціни: імпортовану ціну виправляємо на місці, без нового рядка історії.
  for (const [code, price] of forCards(answers.prices, "ціна")) {
    const clientId = byCode.get(code)!.id;
    const open = await db
      .select()
      .from(clientPrices)
      .where(
        and(
          eq(clientPrices.clientId, clientId),
          isNull(clientPrices.validTo),
          eq(clientPrices.minKg, "0"),
        ),
      );
    // Ціна клієнта тепер за містами (D308): чинних рядків стільки, скільки міст, і всі про один тип льоду.
    if (new Set(open.map((row) => row.iceTypeId ?? "")).size > 1) {
      report.errors.push(`${code}: кілька чинних цін, змініть у картці.`);
    } else if (open.length > 0 && open.every((row) => Number(row.pricePerKg) === price)) {
      report.unchanged++;
    } else {
      const targets =
        open.length > 0
          ? open.map((row) => ({
              locationId: row.locationId,
              iceTypeId: row.iceTypeId,
              validFrom: row.validFrom,
            }))
          : (await db.select({ id: locations.id }).from(locations)).map((location) => ({
              locationId: location.id,
              iceTypeId: null,
              validFrom: today,
            }));
      for (const target of targets) {
        await changeClientPrice(db, actor, { clientId, pricePerKg: price, ...target });
      }
      report.prices++;
    }
  }

  // 5. Менеджери.
  for (const [code, name] of forCards(answers.managers, "менеджер")) {
    const managerId = findManager(people, name);
    if (!managerId) {
      report.errors.push(`${code}: менеджера «${name}» не знайдено однозначно.`);
      continue;
    }
    const client = byCode.get(code)!;
    if (client.managerId === managerId) {
      report.unchanged++;
      continue;
    }
    await updateClient(db, actor, client.id, { managerId });
    report.managers++;
  }

  // 6. Бокси з нуля.
  if (answers.boxesFromZero) {
    const open = await db
      .select()
      .from(boxDebtsLegacy)
      .where(sql`${boxDebtsLegacy.count} > ${boxDebtsLegacy.resolvedCount}`);
    for (const debt of open) {
      const count = debt.count - debt.resolvedCount;
      await resolveLegacyDebt(db, actor, { id: debt.id, count });
      report.boxes += count;
    }
  }

  return report;
}
