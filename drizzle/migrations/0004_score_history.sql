CREATE TABLE "project_score_history" (
	"project_id" uuid NOT NULL,
	"day" date NOT NULL,
	"composite_signal_score" numeric(5, 2) NOT NULL,
	"security_trust_index" numeric(5, 2) NOT NULL,
	"total_reviews" integer NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_score_history_project_id_day_pk" PRIMARY KEY("project_id","day")
);
--> statement-breakpoint
ALTER TABLE "project_score_history" ADD CONSTRAINT "project_score_history_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;