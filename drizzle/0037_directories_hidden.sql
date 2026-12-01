ALTER TABLE "client_applications" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "client_applications" ADD COLUMN "sort" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "client_statuses" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "client_statuses" ADD COLUMN "sort" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_sources" ADD COLUMN "sort" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Порядок у списках вибору (D247): статуси як у ТЗ, «Активний» першим; застосування й джерела за назвою, як показували досі.
UPDATE "client_statuses" SET "sort" = CASE "code"
  WHEN 'active' THEN 0 WHEN 'warm' THEN 1 WHEN 'in_mind' THEN 2 WHEN 'paused' THEN 3 WHEN 'irrelevant' THEN 4 ELSE 100 END;--> statement-breakpoint
UPDATE "client_applications" AS t SET "sort" = r.n FROM (
  SELECT "id", row_number() OVER (ORDER BY "name") AS n FROM "client_applications"
) AS r WHERE r."id" = t."id";--> statement-breakpoint
UPDATE "order_sources" AS t SET "sort" = r.n FROM (
  SELECT "id", row_number() OVER (ORDER BY "name") AS n FROM "order_sources"
) AS r WHERE r."id" = t."id";
