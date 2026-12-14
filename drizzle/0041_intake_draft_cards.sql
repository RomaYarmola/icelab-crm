CREATE TABLE "intake_draft_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"telegram_chat_id" bigint NOT NULL,
	"telegram_message_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "intake_draft_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake_draft_cards" ADD CONSTRAINT "intake_draft_cards_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "intake_draft_cards_chat_message_key" ON "intake_draft_cards" USING btree ("telegram_chat_id","telegram_message_id");--> statement-breakpoint
CREATE INDEX "intake_draft_cards_order_id_idx" ON "intake_draft_cards" USING btree ("order_id");