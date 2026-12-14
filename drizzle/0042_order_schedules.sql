CREATE TABLE "order_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"weekdays" integer[] NOT NULL,
	"template" jsonb NOT NULL,
	"until_date" date,
	"paused_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_schedules_weekdays_ok" CHECK (cardinality("order_schedules"."weekdays") between 1 and 7 and "order_schedules"."weekdays" <@ array[1,2,3,4,5,6,7])
);
--> statement-breakpoint
ALTER TABLE "order_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "schedule_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "schedule_date" date;--> statement-breakpoint
ALTER TABLE "order_schedules" ADD CONSTRAINT "order_schedules_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_schedules" ADD CONSTRAINT "order_schedules_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_schedules" ADD CONSTRAINT "order_schedules_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_schedules_client_id_idx" ON "order_schedules" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "order_schedules_location_id_idx" ON "order_schedules" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "order_schedules_created_by_idx" ON "order_schedules" USING btree ("created_by");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_schedule_id_order_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."order_schedules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_schedule_id_idx" ON "orders" USING btree ("schedule_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_schedule_date_key" ON "orders" USING btree ("schedule_id","schedule_date") WHERE "orders"."schedule_date" is not null;