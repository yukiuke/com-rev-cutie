ALTER TABLE "games" ADD COLUMN "wikidata_id" varchar(16);--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "igdb_id" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "game_version" varchar(80);--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_projects_repo_url" ON "projects" USING btree (lower("repo_url")) WHERE "projects"."repo_url" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_wikidata_id_unique" UNIQUE("wikidata_id");--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_igdb_id_unique" UNIQUE("igdb_id");