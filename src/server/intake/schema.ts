import { z } from "zod";

/**
 * Схема відповіді розбору заявки (ТЗ 8.3, B11). Claude повертає її через інструмент `record_order`;
 * після цього ми ще раз перевіряємо відповідь тут, бо модель не вигадує поле, але може помилитись.
 */

export const BOX_OWNERSHIPS = ["ours", "client", "sold"] as const;
/** Способи доставки, які розуміє бот (Роман, 20.11.2026): самовивіз, власна доставка, Нова Пошта. */
export const DELIVERY_METHODS = ["pickup", "our_delivery", "np"] as const;
/** Нова Пошта: на відділення чи поштомат, або адресно кур'єром. */
export const NP_KINDS = ["warehouse", "courier"] as const;
export const PAYMENT_HINTS = ["cash", "fop", "company"] as const;

const text = z.string().trim().max(500).nullable();

export const parseResultSchema = z.object({
  client: z.object({
    /** Код клієнта зі списку (`АА21`); `null`, якщо клієнта не визначено. */
    code: z.string().trim().max(20).nullable(),
    name_guess: text,
    confidence: z.number().min(0).max(1),
  }),
  order_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  kg_sold: z.number().min(0).max(100_000).nullable(),
  /** «Фактично N кг»: скільки класти в коробку (D162); `kg_sold` лишається проданим. */
  kg_to_produce: z.number().min(0).max(100_000).nullable().optional(),
  /** Ціна за кг, названа в повідомленні (D161): застосовується лише для нового клієнта. */
  price_per_kg: z.number().min(0).max(100_000).nullable().optional(),
  /** Ціна доставки з повідомлення (D161): стає позицією «Доставка». */
  delivery_price: z.number().min(0).max(1_000_000).nullable().optional(),
  /**
   * Інші дні з того ж повідомлення (D159): «ср 4 кг, п'ятниця 6 кг» це два замовлення. Перший день
   * іде в `order_date` і `kg_sold`, решта сюди; усе інше (клієнт, лід, доставка) спільне.
   */
  additional_days: z
    .array(
      z.object({
        order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        kg_sold: z.number().min(0).max(100_000),
      }),
    )
    .max(10)
    .optional(),
  /** Бокси на продаж клієнту (D174): не тара до льоду. */
  box_sales: z
    .array(
      z.object({
        type_code: z.string().trim().max(60),
        count: z.number().int().min(1).max(10_000),
      }),
    )
    .max(10)
    .optional(),
  /**
   * Інші види льоду того ж замовлення (D269): «16 мм 10 кг і 3 мм 5 кг». Перший вид іде в
   * `ice_type` і `kg_sold`, решта сюди.
   */
  extra_ice: z
    .array(
      z.object({
        ice_type: z.string().trim().max(40),
        kg_sold: z.number().min(0).max(100_000),
      }),
    )
    .max(10)
    .optional(),
  /** Інші товари зі списку товарів (рідкий азот): код і кількість в одиницях товару. */
  extra_products: z
    .array(
      z.object({
        product_code: z.string().trim().max(60),
        qty: z.number().positive().max(100_000),
      }),
    )
    .max(10)
    .optional(),
  /** Код типу льоду з довідника (D248); невідомий код чернетка позначає як неясний. */
  ice_type: z.string().trim().min(1).max(40).nullable(),
  box: z.object({
    type_code: z.string().trim().max(60).nullable(),
    count: z.number().int().min(0).max(10_000).nullable(),
    ownership: z.enum(BOX_OWNERSHIPS).nullable(),
  }),
  delivery: z.object({
    method: z.enum(DELIVERY_METHODS).nullable(),
    np_kind: z.enum(NP_KINDS).nullable().optional(),
    city: text,
    np_warehouse_number: z.string().trim().max(20).nullable(),
    address: text,
    time_window: z.string().trim().max(50).nullable(),
    recipient_name: z.string().trim().max(100).nullable(),
    recipient_phone: z.string().trim().max(30).nullable(),
  }),
  payment_hint: z.enum(PAYMENT_HINTS).nullable(),
  comment: z.string().trim().max(2000).nullable(),
  /** Що неясно: кожен пункт короткою фразою українською. */
  unclear: z.array(z.string().trim().max(200)).max(20),
});

export type ParseResult = z.infer<typeof parseResultSchema>;

/** Поля-списки відповіді Claude. */
const ARRAY_FIELDS = [
  "additional_days",
  "box_sales",
  "extra_ice",
  "extra_products",
  "unclear",
] as const;

/**
 * Перевіряє відповідь Claude. Модель зрідка повертає список текстом («[]», «null» чи JSON-рядок
 * замість масиву; прогін 01.12.2026): такий текст розбираємо назад у список («null» це порожній),
 * а все інше перевіряє схема.
 */
export function checkParseResult(raw: unknown) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const fixed: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
    for (const field of ARRAY_FIELDS) {
      const value = fixed[field];
      if (typeof value !== "string") continue;
      if (value.trim() === "") {
        fixed[field] = [];
        continue;
      }
      try {
        const parsed: unknown = JSON.parse(value);
        if (Array.isArray(parsed)) fixed[field] = parsed;
        else if (parsed === null) fixed[field] = [];
      } catch {
        // Не JSON: лишаємо як є, схема відхилить.
      }
    }
    return parseResultSchema.safeParse(fixed);
  }
  return parseResultSchema.safeParse(raw);
}

/** JSON-схема інструмента для Claude (та сама форма, без службового ключа `$schema`). */
export function toolInputSchema(): Record<string, unknown> {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(parseResultSchema) as Record<
    string,
    unknown
  >;
  void _ignored;
  return schema;
}
