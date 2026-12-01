ALTER TABLE "client_addresses" ADD COLUMN "np_street_ref" text;--> statement-breakpoint
ALTER TABLE "client_addresses" ADD COLUMN "np_street_name" text;--> statement-breakpoint
ALTER TABLE "client_addresses" ADD COLUMN "building" text;--> statement-breakpoint
ALTER TABLE "client_addresses" ADD COLUMN "flat" text;--> statement-breakpoint
ALTER TABLE "client_addresses" ADD COLUMN "np_recipient_address_ref" text;--> statement-breakpoint
ALTER TABLE "client_addresses" ADD COLUMN "np_recipient_address_counterparty_ref" text;--> statement-breakpoint
-- Адреси для кур'єра без вулиці з довідника потребують уточнення (D249): менеджер обере вулицю.
UPDATE "client_addresses" SET "is_resolved" = false WHERE "kind" = 'np_address' AND "np_street_ref" IS NULL;
