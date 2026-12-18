CREATE TABLE "order_deposit_outcomes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"settled_on" date NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_deposit_outcomes_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "order_deposit_outcomes_outcome_ok" CHECK ("order_deposit_outcomes"."outcome" in ('returned', 'kept'))
);
--> statement-breakpoint
ALTER TABLE "order_deposit_outcomes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "no_box_deposit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_deposit_outcomes" ADD CONSTRAINT "order_deposit_outcomes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_deposit_outcomes" ADD CONSTRAINT "order_deposit_outcomes_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_deposit_outcomes_created_by_idx" ON "order_deposit_outcomes" USING btree ("created_by");--> statement-breakpoint
-- Час зміни, автор і журнал змін (ТЗ 4.9) на позначках застави.
CREATE TRIGGER order_deposit_outcomes_set_updated_at
  BEFORE UPDATE ON order_deposit_outcomes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER order_deposit_outcomes_set_created_by
  BEFORE INSERT ON order_deposit_outcomes
  FOR EACH ROW EXECUTE FUNCTION set_created_by();
--> statement-breakpoint
CREATE TRIGGER order_deposit_outcomes_audit
  AFTER INSERT OR UPDATE OR DELETE ON order_deposit_outcomes
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
-- Застава за орендований бокс (D365): товар із цінами за видом бокса, як оренда (D363). Позиції
-- застави в замовленні мають цей товар, тож їх видно окремо від оренди й продажу.
INSERT INTO "products" ("code", "name", "kind", "unit", "produced_by_workshop", "sort") VALUES
  ('box_deposit', 'Застава за бокс', 'box', 'шт', false, 4)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Роман (18.12.2026): застава 300 ₴ за бокс 9 л чи 19 л (оренда 200 + застава 300 = ціна продажу).
INSERT INTO "product_prices" ("product_id", "box_type_id", "price_per_unit", "valid_from")
SELECT p."id", t."id", 300, DATE '2026-12-18'
FROM "products" p
JOIN "box_types" t ON t."code" IN ('mini_9', 'ours_small_19')
WHERE p."code" = 'box_deposit'
  AND NOT EXISTS (
    SELECT 1 FROM "product_prices" pp
    WHERE pp."product_id" = p."id" AND pp."box_type_id" = t."id"
  );
