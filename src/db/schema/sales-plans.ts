import { sql } from "drizzle-orm";
import { check, date, index, pgTable, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { kg, pk, restrict, timestamps } from "./_common";
import { locations, profiles } from "./reference";

/**
 * План продажів льоду (D322, план/факт в аналітиці, як у прототипі): скільки кг власник планує
 * продати за місяць у локації. Факт рахується із замовлень, тут лише внесене людиною. Місяць це
 * перше число; порожній план рядка не має.
 */
export const salesPlans = pgTable(
  "sales_plans",
  {
    id: pk(),
    month: date("month").notNull(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, restrict),
    kg: kg("kg").notNull(),
    createdBy: uuid("created_by").references(() => profiles.id, restrict),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("sales_plans_month_location_key").on(t.month, t.locationId),
    index("sales_plans_location_id_idx").on(t.locationId),
    index("sales_plans_created_by_idx").on(t.createdBy),
    check("sales_plans_values_ok", sql`${t.kg} >= 0 and extract(day from ${t.month}) = 1`),
  ],
).enableRLS();
