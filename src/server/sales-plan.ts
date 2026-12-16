import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import { locations, orders, salesPlans } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseDecimal } from "@/utils/orderMath";
import { parseInput, ValidationError } from "./errors";
import { type AppUser, locationScope, requirePermission } from "./guards";
import { SUMMARY_STATUSES } from "./month-summary";
import { can } from "./permissions";

/** Найбільший план місяця, кг: більше це вже помилка введення. */
const MAX_PLAN_KG = 10_000_000;

export type PlanFactMonth = {
  /** «2026-03». */
  month: string;
  /** План, кг; `null`, коли на місяць його не вносили. */
  plan: number | null;
  /** Продано, кг (як «кг на продаж» у панелі аналітики). */
  fact: number;
  /** Той самий місяць минулого року, кг. */
  lastYear: number;
};

export type PlanFact = {
  year: number;
  months: PlanFactMonth[];
  /** Локації з планом по місяцях для вікна «План продажів»; лише для того, хто його вносить. */
  plans: { locationId: string; name: string; kg: (number | null)[] }[] | null;
};

const monthsOf = (year: number) =>
  Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);

/**
 * План/факт продажів льоду за рік по місяцях (D322, як у прототипі): план із `sales_plans`, факт і
 * минулий рік із замовлень за тими самими правилами, що й панель (підтверджені й далі, за датою
 * виконання, кг на продаж). Локація з вибору в шапці; роль з локацією бачить лише свою.
 */
export async function getPlanFact(
  db: AnyPgDatabase,
  actor: AppUser,
  query: { year: number; locationId?: string | null },
): Promise<PlanFact> {
  requirePermission(actor, "analytics", "read");
  const { year } = query;
  const scoped = locationScope(actor) ?? query.locationId ?? null;

  const orderRows = await db
    .select({ orderDate: orders.orderDate, kg: orders.kgSold })
    .from(orders)
    .where(
      and(
        isNull(orders.deletedAt),
        inArray(orders.status, [...SUMMARY_STATUSES]),
        gte(orders.orderDate, `${year - 1}-01-01`),
        lte(orders.orderDate, `${year}-12-31`),
        ...(scoped ? [eq(orders.locationId, scoped)] : []),
      ),
    );
  const grams = new Map<string, number>();
  for (const row of orderRows) {
    const month = row.orderDate.slice(0, 7);
    grams.set(month, (grams.get(month) ?? 0) + Math.round(parseDecimal(row.kg) * 1000));
  }

  const planRows = await db
    .select({ month: salesPlans.month, locationId: salesPlans.locationId, kg: salesPlans.kg })
    .from(salesPlans)
    .where(and(gte(salesPlans.month, `${year}-01-01`), lte(salesPlans.month, `${year}-12-01`)));
  const planOf = (month: string) => {
    const rows = planRows.filter(
      (row) => row.month.startsWith(month) && (!scoped || row.locationId === scoped),
    );
    return rows.length === 0 ? null : rows.reduce((sum, row) => sum + parseDecimal(row.kg), 0);
  };

  const months = monthsOf(year).map((month) => ({
    month,
    plan: planOf(month),
    fact: (grams.get(month) ?? 0) / 1000,
    lastYear: (grams.get(`${year - 1}${month.slice(4)}`) ?? 0) / 1000,
  }));

  let plans: PlanFact["plans"] = null;
  if (can(actor, "migration_settings", "write")) {
    const cities = await db
      .select({ id: locations.id, name: locations.name })
      .from(locations)
      .where(eq(locations.isActive, true))
      .orderBy(asc(locations.name));
    plans = cities.map((city) => ({
      locationId: city.id,
      name: city.name,
      kg: monthsOf(year).map((month) => {
        const row = planRows.find(
          (item) => item.locationId === city.id && item.month.startsWith(month),
        );
        return row ? parseDecimal(row.kg) : null;
      }),
    }));
  }
  return { year, months, plans };
}

const planSchema = z.object({
  year: z.number().int().min(2020, "Некоректний рік.").max(2100, "Некоректний рік."),
  locationId: z.uuid("Оберіть локацію."),
  kg: z.array(z.string()).length(12, "Потрібен план на кожен місяць."),
});

/**
 * Власник зберігає план локації на рік (D322): кг на кожен місяць, порожнє поле прибирає план
 * місяця. Зміни пишуться в журнал змін тригером.
 */
export async function saveSalesPlan(
  db: AnyPgDatabase,
  actor: AppUser,
  input: z.input<typeof planSchema>,
): Promise<void> {
  requirePermission(actor, "migration_settings", "write");
  const data = parseInput(planSchema, input);
  const values = data.kg.map((raw) => {
    if (raw.trim() === "") return null;
    const value = parseDecimal(raw);
    if (!Number.isFinite(value) || value < 0) {
      throw new ValidationError("План має бути числом від нуля.");
    }
    if (value > MAX_PLAN_KG) throw new ValidationError("Надто великий план: перевірте число.");
    return value.toFixed(3);
  });
  await withActor(db, actor.id, async (tx) => {
    const [city] = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, data.locationId));
    if (!city) throw new ValidationError("Оберіть локацію.");
    for (const [index, value] of values.entries()) {
      const month = `${monthsOf(data.year)[index]}-01`;
      const where = and(eq(salesPlans.month, month), eq(salesPlans.locationId, data.locationId));
      const [current] = await tx.select().from(salesPlans).where(where);
      if (value === null) {
        if (current) await tx.delete(salesPlans).where(where);
      } else if (!current) {
        await tx.insert(salesPlans).values({ month, locationId: data.locationId, kg: value });
      } else if (Number(current.kg) !== Number(value)) {
        await tx.update(salesPlans).set({ kg: value }).where(where);
      }
    }
  });
}
