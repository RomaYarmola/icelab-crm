DROP INDEX "client_prices_lookup_idx";--> statement-breakpoint
DROP INDEX "client_prices_current_uq";--> statement-breakpoint
ALTER TABLE "client_prices" ADD COLUMN "location_id" uuid;--> statement-breakpoint
-- D308: наявні ціни діяли в усіх містах, тож кожна стає однаковою для кожної локації. Копії йдуть для всіх
-- локацій, крім першої за кодом, а сам запис лишається за першою: історія й автор зберігаються.
INSERT INTO "client_prices" ("client_id", "ice_type_id", "price_per_kg", "min_kg", "valid_from", "valid_to", "created_by", "created_at", "updated_at", "location_id")
SELECT cp."client_id", cp."ice_type_id", cp."price_per_kg", cp."min_kg", cp."valid_from", cp."valid_to", cp."created_by", cp."created_at", cp."updated_at", l."id"
FROM "client_prices" cp
CROSS JOIN "locations" l
WHERE cp."location_id" IS NULL
  AND l."id" <> (SELECT "id" FROM "locations" ORDER BY "code" LIMIT 1);--> statement-breakpoint
UPDATE "client_prices" SET "location_id" = (SELECT "id" FROM "locations" ORDER BY "code" LIMIT 1) WHERE "location_id" IS NULL;--> statement-breakpoint
-- Якщо локацій немає, а ціни є, наступний рядок зупинить міграцію, а не загубить ціни мовчки.
ALTER TABLE "client_prices" ALTER COLUMN "location_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "client_prices" ADD CONSTRAINT "client_prices_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_prices_location_id_idx" ON "client_prices" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "client_prices_lookup_idx" ON "client_prices" USING btree ("client_id","location_id","ice_type_id","valid_from");--> statement-breakpoint
CREATE UNIQUE INDEX "client_prices_current_uq" ON "client_prices" USING btree ("client_id","location_id",coalesce("ice_type_id", '00000000-0000-0000-0000-000000000000'::uuid),"min_kg") WHERE "client_prices"."valid_to" is null;
