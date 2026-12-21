CREATE TABLE "order_payment_links" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"url" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_payment_links_values_ok" CHECK ("order_payment_links"."amount" > 0 and "order_payment_links"."url" like 'https://%')
);
--> statement-breakpoint
ALTER TABLE "order_payment_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_payment_links" ADD CONSTRAINT "order_payment_links_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_payment_links" ADD CONSTRAINT "order_payment_links_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_payment_links_created_by_idx" ON "order_payment_links" USING btree ("created_by");
--> statement-breakpoint
-- Посилання на оплату замовлення (D375): час зміни. У журнал змін не пишемо: це службовий запис.
CREATE TRIGGER order_payment_links_set_updated_at
  BEFORE UPDATE ON order_payment_links
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
