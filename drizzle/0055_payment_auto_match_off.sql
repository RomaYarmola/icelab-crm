ALTER TABLE "payments" ADD COLUMN "auto_match_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "creating_since" timestamp with time zone;--> statement-breakpoint
-- Збережені одержувачі Нової Пошти могли належати людині з іншим ім'ям чи юрособі. Це лише пам'ять
-- для швидшого створення: наступна ТТН знайде чи створить одержувача заново.
UPDATE "client_contacts" SET "np_counterparty_ref" = NULL, "np_contact_ref" = NULL
  WHERE "np_counterparty_ref" IS NOT NULL OR "np_contact_ref" IS NOT NULL;
