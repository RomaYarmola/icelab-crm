CREATE TABLE "np_scan_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"np_ref" text NOT NULL,
	"number" text NOT NULL,
	"ship_date" date NOT NULL,
	"documents_count" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "np_scan_sheets_np_ref_unique" UNIQUE("np_ref"),
	CONSTRAINT "np_scan_sheets_documents_ok" CHECK ("np_scan_sheets"."documents_count" >= 1)
);
--> statement-breakpoint
ALTER TABLE "np_scan_sheets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "scan_sheet_id" uuid;--> statement-breakpoint
ALTER TABLE "np_scan_sheets" ADD CONSTRAINT "np_scan_sheets_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "np_scan_sheets" ADD CONSTRAINT "np_scan_sheets_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "np_scan_sheets_ship_date_idx" ON "np_scan_sheets" USING btree ("ship_date","location_id");--> statement-breakpoint
CREATE INDEX "np_scan_sheets_location_id_idx" ON "np_scan_sheets" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "np_scan_sheets_created_by_idx" ON "np_scan_sheets" USING btree ("created_by");--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_scan_sheet_id_np_scan_sheets_id_fk" FOREIGN KEY ("scan_sheet_id") REFERENCES "public"."np_scan_sheets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shipments_scan_sheet_id_idx" ON "shipments" USING btree ("scan_sheet_id");--> statement-breakpoint
-- Реєстр відправлень Нової Пошти (D366): автор і журнал змін (ТЗ 4.9), як у накладних.
CREATE TRIGGER np_scan_sheets_set_created_by
  BEFORE INSERT ON np_scan_sheets
  FOR EACH ROW EXECUTE FUNCTION set_created_by();
--> statement-breakpoint
CREATE TRIGGER np_scan_sheets_audit
  AFTER INSERT OR UPDATE OR DELETE ON np_scan_sheets
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
