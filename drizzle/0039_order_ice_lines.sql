ALTER TABLE "order_items" ADD COLUMN "ice_type_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "kg_to_produce" numeric(10, 3);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "price_manual" boolean;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "sort" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_ice_type_id_ice_types_id_fk" FOREIGN KEY ("ice_type_id") REFERENCES "public"."ice_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_items_ice_type_id_idx" ON "order_items" USING btree ("ice_type_id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_produce_ok" CHECK ("order_items"."kg_to_produce" is null or "order_items"."kg_to_produce" >= 0);