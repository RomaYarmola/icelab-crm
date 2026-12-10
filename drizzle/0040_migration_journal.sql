CREATE TYPE "public"."migration_row_result" AS ENUM('created', 'merged', 'skipped', 'error');--> statement-breakpoint
CREATE TABLE "migration_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"sheet" text NOT NULL,
	"row_number" integer NOT NULL,
	"result" "migration_row_result" NOT NULL,
	"target_table" text,
	"target_id" uuid,
	"message" text
);
--> statement-breakpoint
ALTER TABLE "migration_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "migration_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"report_url" text
);
--> statement-breakpoint
ALTER TABLE "migration_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "migration_rows" ADD CONSTRAINT "migration_rows_run_id_migration_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."migration_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "migration_rows_run_id_idx" ON "migration_rows" USING btree ("run_id","result");