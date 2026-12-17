import { sql } from "drizzle-orm";
import { rowsOf } from "@/db/rows";
import type { AnyPgDatabase } from "@/db/types";
import { addDays, todayIso } from "@/utils/isoDate";

export type ClientListPrice = {
  /** Чинна ціна за кг: своя, своя «для будь-якого типу» або з прайсу. */
  pricePerKg: string;
  iceTypeName: string;
};

type Row = {
  client_id: string;
  price_per_kg: string | null;
  ice_type_name: string | null;
};

/**
 * Ціна в рядку списку клієнтів (D349, питання 4 аудиту): вид льоду, якого клієнт найбільше взяв за
 * 30 днів (інакше вид з картки клієнта, з останнього замовлення, зі своєї ціни, інакше основний вид, якого
 * найбільше продали за 30 днів, як на «Прайсі»), і чинна на сьогодні ціна на
 * нього в локації з шапки чи, якщо її не обрано, в локації останнього замовлення (без замовлень:
 * у локації, де в клієнта є своя ціна). Порядок такий самий, як у `resolvePrice`: своя на цей вид,
 * своя «для будь-якого виду», прайс. Одним запитом на всю частину списку.
 *
 * Без перевірки прав: викликає `listClients` лише для ролей з правом на ціни клієнтів.
 */
export async function loadClientListPrices(
  db: AnyPgDatabase,
  clientIds: string[],
  /** Локація з шапки: ціна саме в ній, а не в локації останнього замовлення. */
  locationId: string | null = null,
): Promise<Map<string, ClientListPrice>> {
  const result = new Map<string, ClientListPrice>();
  if (clientIds.length === 0) return result;
  const today = todayIso();
  const since = addDays(today, -30);
  const ids = sql.join(
    clientIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

  const rows = rowsOf<Row>(
    await db.execute(sql`
      with c as (
        select cl.id, cl.ice_type_id from clients cl where cl.id in (${ids})
      ),
      top_ice as (
        select distinct on (o.client_id) o.client_id, o.ice_type_id
        from orders o
        where o.client_id in (${ids}) and o.ice_type_id is not null
          and o.order_date between ${since} and ${today}
          and o.status not in ('draft', 'cancelled') and o.deleted_at is null
        group by o.client_id, o.ice_type_id
        order by o.client_id, sum(o.kg_sold) desc
      ),
      last_order as (
        select distinct on (o.client_id) o.client_id, o.location_id, o.ice_type_id
        from orders o
        where o.client_id in (${ids}) and o.order_date <= ${today}
          and o.status not in ('draft', 'cancelled') and o.deleted_at is null
        order by o.client_id, o.order_date desc, o.created_at desc
      ),
      own_price_loc as (
        select distinct on (cp.client_id) cp.client_id, cp.location_id, cp.ice_type_id
        from client_prices cp
        where cp.client_id in (${ids}) and cp.min_kg = 0
          and cp.valid_from <= ${today} and (cp.valid_to is null or cp.valid_to >= ${today})
        order by cp.client_id, (cp.ice_type_id is null), cp.valid_from desc
      ),
      main_ice as (
        select coalesce(
          (select o.ice_type_id from orders o
            where o.ice_type_id is not null and o.order_date between ${since} and ${today}
              and o.status not in ('draft', 'cancelled') and o.deleted_at is null
            group by o.ice_type_id order by sum(o.kg_sold) desc limit 1),
          (select it.id from ice_types it where it.is_active order by it.sort, it.name limit 1)
        ) as ice_type_id
      ),
      pick as (
        select c.id as client_id,
          coalesce(t.ice_type_id, c.ice_type_id, l.ice_type_id, op.ice_type_id, (select ice_type_id from main_ice))
            as ice_type_id,
          coalesce(${locationId}::uuid, l.location_id, op.location_id) as location_id
        from c
        left join top_ice t on t.client_id = c.id
        left join last_order l on l.client_id = c.id
        left join own_price_loc op on op.client_id = c.id
      )
      select p.client_id, it.name as ice_type_name,
        coalesce(
          (select cp.price_per_kg from client_prices cp
            where cp.client_id = p.client_id and cp.location_id = p.location_id
              and cp.ice_type_id = p.ice_type_id and cp.min_kg = 0
              and cp.valid_from <= ${today} and (cp.valid_to is null or cp.valid_to >= ${today})
            order by cp.valid_from desc limit 1),
          (select cp.price_per_kg from client_prices cp
            where cp.client_id = p.client_id and cp.location_id = p.location_id
              and cp.ice_type_id is null and cp.min_kg = 0
              and cp.valid_from <= ${today} and (cp.valid_to is null or cp.valid_to >= ${today})
            order by cp.valid_from desc limit 1),
          (select dp.price_per_kg from default_prices dp
            where dp.ice_type_id = p.ice_type_id and dp.min_kg = 0
              and dp.valid_from <= ${today} and (dp.valid_to is null or dp.valid_to >= ${today})
            order by dp.valid_from desc limit 1)
        )::text as price_per_kg
      from pick p
      join ice_types it on it.id = p.ice_type_id
    `),
  );
  for (const row of rows) {
    if (row.price_per_kg && row.ice_type_name) {
      result.set(row.client_id, { pricePerKg: row.price_per_kg, iceTypeName: row.ice_type_name });
    }
  }
  return result;
}
