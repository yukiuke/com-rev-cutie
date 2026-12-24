ALTER TABLE "security_reports" ADD COLUMN "moderated_by" uuid;--> statement-breakpoint
ALTER TABLE "security_reports" ADD COLUMN "moderated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "security_reports" ADD COLUMN "moderator_note" varchar(500);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_moderator" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "security_reports" ADD CONSTRAINT "security_reports_moderated_by_users_id_fk" FOREIGN KEY ("moderated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_security_reports_status" ON "security_reports" USING btree ("status","created_at");