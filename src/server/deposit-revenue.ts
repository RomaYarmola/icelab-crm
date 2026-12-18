import { sql } from "drizzle-orm";
import { orderItems, orders } from "@/db/schema";

/**
 * Застава у виручці (D365). Застава входить у суму замовлення (`orders.total`), тож і в борг, але
 * виручкою не є, доки бокс не позначено неповерненим (`order_deposit_outcomes.outcome = 'kept'`):
 * тоді вона рахується як продаж бокса. Ці вирази однакові для «Аналітики», «Зведення» й
 * «Фінрезультату», щоб звіти не розходились.
 */

/** Позиція є заставою за бокс. */
const isDepositItem = sql`coalesce(${orderItems.productId} = (select p.id from products p where p.code = 'box_deposit'), false)`;

/** Застава замовлення лишилась нам: бокс не повернули. */
const depositKept = sql`exists (select 1 from order_deposit_outcomes o where o.order_id = ${orderItems.orderId} and o.outcome = 'kept')`;

/**
 * Вид позиції для виручки: неповернена застава — продаж бокса (`box_sale`), решта застав —
 * `deposit` (у виручку не йде), інші позиції як є.
 */
export const revenueItemKind = sql<string>`(case when ${isDepositItem} and ${depositKept} then 'box_sale' when ${isDepositItem} then 'deposit' else ${orderItems.kind}::text end)`;

/**
 * Виручка замовлення: сума замовлення без застави, що не стала продажем бокса. Для запитів із
 * `from(orders)`.
 */
export const orderRevenue = sql<string>`(${orders.total} - coalesce((
  select sum(i.amount) from order_items i
  join products p on p.id = i.product_id and p.code = 'box_deposit'
  where i.order_id = ${orders.id}
    and not exists (
      select 1 from order_deposit_outcomes o where o.order_id = ${orders.id} and o.outcome = 'kept'
    )
), 0))`;
