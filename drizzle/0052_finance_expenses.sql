CREATE TABLE "ledger_fixed_amounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"location_id" uuid,
	"valid_from" date NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_fixed_amounts_values_ok" CHECK ("ledger_fixed_amounts"."amount" >= 0 and extract(day from "ledger_fixed_amounts"."valid_from") = 1)
);
--> statement-breakpoint
ALTER TABLE "ledger_fixed_amounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "ledger_entries_location_key";--> statement-breakpoint
DROP INDEX "ledger_entries_common_key";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "spent_on" date;--> statement-breakpoint
ALTER TABLE "ledger_fixed_amounts" ADD CONSTRAINT "ledger_fixed_amounts_category_id_ledger_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."ledger_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_fixed_amounts" ADD CONSTRAINT "ledger_fixed_amounts_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_fixed_amounts" ADD CONSTRAINT "ledger_fixed_amounts_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_fixed_amounts_category_idx" ON "ledger_fixed_amounts" USING btree ("category_id","valid_from");--> statement-breakpoint
CREATE INDEX "ledger_fixed_amounts_location_id_idx" ON "ledger_fixed_amounts" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "ledger_fixed_amounts_created_by_idx" ON "ledger_fixed_amounts" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ledger_entries_month_idx" ON "ledger_entries" USING btree ("month","spent_on");--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_date_in_month" CHECK ("ledger_entries"."spent_on" is null or date_trunc('month', "ledger_entries"."spent_on"::timestamp)::date = "ledger_entries"."month");--> statement-breakpoint
-- Постійні суми (D373): час зміни, автор і журнал змін (ТЗ 4.9).
CREATE TRIGGER ledger_fixed_amounts_set_updated_at
  BEFORE UPDATE ON ledger_fixed_amounts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER ledger_fixed_amounts_set_created_by
  BEFORE INSERT ON ledger_fixed_amounts
  FOR EACH ROW EXECUTE FUNCTION set_created_by();
--> statement-breakpoint
CREATE TRIGGER ledger_fixed_amounts_audit
  AFTER INSERT OR UPDATE OR DELETE ON ledger_fixed_amounts
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
-- Поділ статей за таблицею «фін результат» замовника: решта статей лишається змінними.
UPDATE ledger_categories SET repeats_monthly = true
  WHERE name IN ('Податки', 'Оренда бочки', 'Інтернет', 'GPS', '1С і каса', 'Реклама');
--> statement-breakpoint
-- Уже внесені місячні суми постійних статей стають постійними з того самого місяця.
INSERT INTO ledger_fixed_amounts (category_id, location_id, valid_from, amount, reason, created_by)
  SELECT e.category_id, e.location_id, e.month, e.amount, e.note, e.created_by
  FROM ledger_entries e
  JOIN ledger_categories c ON c.id = e.category_id
  WHERE c.repeats_monthly;
--> statement-breakpoint
DELETE FROM ledger_entries e USING ledger_categories c
  WHERE c.id = e.category_id AND c.repeats_monthly;
