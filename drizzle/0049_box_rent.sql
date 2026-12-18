ALTER TABLE "clients" ADD COLUMN "box_rent_price" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_box_rent_price_ok" CHECK ("clients"."box_rent_price" is null or "clients"."box_rent_price" >= 0);--> statement-breakpoint
-- Оренда бокса (D363): товар із цінами за видом бокса, як «Бокси» (D175). Позиції замовлення
-- оренди лишаються такими, як у D268 («Інше» з типом тари й без товару).
INSERT INTO "products" ("code", "name", "kind", "unit", "produced_by_workshop", "sort") VALUES
  ('box_rent', 'Оренда бокса', 'box', 'шт', false, 3)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Ціни Романа (18.12.2026): 200 ₴ за відправку в боксі 9 л чи 19 л. 46 л в оренду ще не давали.
INSERT INTO "product_prices" ("product_id", "box_type_id", "price_per_unit", "valid_from")
SELECT p."id", t."id", 200, DATE '2026-12-18'
FROM "products" p
JOIN "box_types" t ON t."code" IN ('mini_9', 'ours_small_19')
WHERE p."code" = 'box_rent'
  AND NOT EXISTS (
    SELECT 1 FROM "product_prices" pp
    WHERE pp."product_id" = p."id" AND pp."box_type_id" = t."id"
  );
