CREATE TABLE "sales_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"month" date NOT NULL,
	"location_id" uuid NOT NULL,
	"kg" numeric(10, 3) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_plans_values_ok" CHECK ("sales_plans"."kg" >= 0 and extract(day from "sales_plans"."month") = 1)
);
--> statement-breakpoint
ALTER TABLE "sales_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_plans" ADD CONSTRAINT "sales_plans_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_plans" ADD CONSTRAINT "sales_plans_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_plans_month_location_key" ON "sales_plans" USING btree ("month","location_id");--> statement-breakpoint
CREATE INDEX "sales_plans_location_id_idx" ON "sales_plans" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "sales_plans_created_by_idx" ON "sales_plans" USING btree ("created_by");--> statement-breakpoint
-- Час зміни, автор і журнал змін (ТЗ 4.9), як у статей фінрезультату.
CREATE TRIGGER sales_plans_set_updated_at
  BEFORE UPDATE ON sales_plans
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER sales_plans_set_created_by
  BEFORE INSERT ON sales_plans
  FOR EACH ROW EXECUTE FUNCTION set_created_by();
--> statement-breakpoint
CREATE TRIGGER sales_plans_audit
  AFTER INSERT OR UPDATE OR DELETE ON sales_plans
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
