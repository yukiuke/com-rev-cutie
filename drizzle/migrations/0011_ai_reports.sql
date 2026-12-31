CREATE TYPE "public"."ai_assisted_source" AS ENUM('disclosed', 'staff_confirmed');--> statement-breakpoint
CREATE TYPE "public"."ai_report_status" AS ENUM('pending', 'confirmed', 'rejected');--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "ai_assisted_source" "ai_assisted_source";--> statement-breakpoint
UPDATE "projects" SET "ai_assisted_source" = 'disclosed' WHERE "ai_assisted_tag" = true;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_ai_assisted_source_check" CHECK (("ai_assisted_tag" = false AND "ai_assisted_source" IS NULL) OR ("ai_assisted_tag" = true AND "ai_assisted_source" IS NOT NULL));--> statement-breakpoint
CREATE TABLE "ai_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"note" varchar(500) NOT NULL,
	"status" "ai_report_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid
);
--> statement-breakpoint
ALTER TABLE "ai_reports" ADD CONSTRAINT "ai_reports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD CONSTRAINT "ai_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_reports" ADD CONSTRAINT "ai_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_ai_reports_pending_project_reporter" ON "ai_reports" USING btree ("project_id","reporter_id") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "idx_ai_reports_status" ON "ai_reports" USING btree ("status","created_at");
