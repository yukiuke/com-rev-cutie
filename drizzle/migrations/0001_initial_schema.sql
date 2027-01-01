CREATE TYPE "public"."cpu_arch" AS ENUM('x86_64', 'arm64', 'other');--> statement-breakpoint
CREATE TYPE "public"."project_type" AS ENUM('decomp', 'recomp', 'port', 'mod', 'plugin');--> statement-breakpoint
CREATE TYPE "public"."security_flag_status" AS ENUM('pending_verification', 'verified_threat', 'resolved_in_newer_release', 'false_positive');--> statement-breakpoint
CREATE TYPE "public"."target_os" AS ENUM('windows', 'linux_steamos', 'macos', 'android', 'other');--> statement-breakpoint
CREATE TYPE "public"."verification_tier" AS ENUM('tier_0_unverified', 'tier_1_community', 'tier_2_developer', 'tier_3_maintainer');--> statement-breakpoint
CREATE TABLE "accounts" (
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(120) NOT NULL,
	"title" varchar(200) NOT NULL,
	"original_platform" varchar(40) NOT NULL,
	"release_year" smallint,
	CONSTRAINT "games_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "project_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"version_tag" varchar(64) NOT NULL,
	"is_latest" boolean DEFAULT false NOT NULL,
	"sha256_hash" char(64),
	"vt_malicious_count" smallint,
	"vt_total_engines" smallint,
	"released_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_releases_project_version_unique" UNIQUE("project_id","version_tag")
);
--> statement-breakpoint
CREATE TABLE "project_score_summaries" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"total_reviews" integer DEFAULT 0 NOT NULL,
	"weighted_performance" numeric(3, 2) DEFAULT 3.2 NOT NULL,
	"weighted_originality" numeric(3, 2) DEFAULT 3.2 NOT NULL,
	"weighted_completeness" numeric(3, 2) DEFAULT 3.2 NOT NULL,
	"weighted_setup_ease" numeric(3, 2) DEFAULT 3.2 NOT NULL,
	"security_trust_index" numeric(5, 2) DEFAULT 50 NOT NULL,
	"composite_signal_score" numeric(5, 2) DEFAULT 0 NOT NULL,
	"sentiment_badge" varchar(40) DEFAULT 'Unrated' NOT NULL,
	"top_tags" text[] DEFAULT '{}' NOT NULL,
	"os_breakdown" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid NOT NULL,
	"parent_project_id" uuid,
	"maintainer_user_id" uuid,
	"slug" varchar(140) NOT NULL,
	"name" varchar(200) NOT NULL,
	"summary" varchar(280) NOT NULL,
	"type" "project_type" NOT NULL,
	"repo_url" text,
	"is_open_source" boolean DEFAULT false NOT NULL,
	"has_ci_builds" boolean DEFAULT false NOT NULL,
	"is_asset_free" boolean DEFAULT true NOT NULL,
	"ai_assisted_tag" boolean DEFAULT false NOT NULL,
	"last_commit_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"os" "target_os" NOT NULL,
	"arch" "cpu_arch" DEFAULT 'x86_64' NOT NULL,
	"hardware_notes" varchar(160),
	"performance_score" numeric(2, 1) NOT NULL,
	"originality_score" numeric(2, 1) NOT NULL,
	"completeness_score" numeric(2, 1) NOT NULL,
	"setup_ease_score" numeric(2, 1) NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"body" text,
	"base_weight" numeric(4, 3) NOT NULL,
	"helpful_upvotes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_release_user_unique" UNIQUE("release_id","user_id"),
	CONSTRAINT "reviews_performance_range" CHECK ("reviews"."performance_score" BETWEEN 1.0 AND 5.0),
	CONSTRAINT "reviews_originality_range" CHECK ("reviews"."originality_score" BETWEEN 1.0 AND 5.0),
	CONSTRAINT "reviews_completeness_range" CHECK ("reviews"."completeness_score" BETWEEN 1.0 AND 5.0),
	CONSTRAINT "reviews_setup_ease_range" CHECK ("reviews"."setup_ease_score" BETWEEN 1.0 AND 5.0),
	CONSTRAINT "reviews_tags_max" CHECK (cardinality("reviews"."tags") <= 3)
);
--> statement-breakpoint
CREATE TABLE "security_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"behavior_category" varchar(50) NOT NULL,
	"evidence_url" text NOT NULL,
	"description" text NOT NULL,
	"status" "security_flag_status" DEFAULT 'pending_verification' NOT NULL,
	"reviewer_weight" numeric(4, 3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" varchar(32) NOT NULL,
	"email" varchar(255),
	"tier" "verification_tier" DEFAULT 'tier_0_unverified' NOT NULL,
	"oauth_provider" varchar(20),
	"oauth_provider_id" varchar(128),
	"oauth_account_created_at" timestamp with time zone,
	"public_repo_count" integer DEFAULT 0 NOT NULL,
	"reputation_score" numeric(6, 2) DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text,
	"image" text,
	"email_verified" timestamp with time zone,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_oauth_provider_unique" UNIQUE("oauth_provider","oauth_provider_id")
);
--> statement-breakpoint
CREATE TABLE "verification_tokens" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "verification_tokens_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_releases" ADD CONSTRAINT "project_releases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_score_summaries" ADD CONSTRAINT "project_score_summaries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_parent_project_id_projects_id_fk" FOREIGN KEY ("parent_project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_maintainer_user_id_users_id_fk" FOREIGN KEY ("maintainer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_release_id_project_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."project_releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_reports" ADD CONSTRAINT "security_reports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_reports" ADD CONSTRAINT "security_reports_release_id_project_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."project_releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_reports" ADD CONSTRAINT "security_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_games_title_trgm" ON "games" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_releases_latest" ON "project_releases" USING btree ("project_id") WHERE "project_releases"."is_latest" = TRUE;--> statement-breakpoint
CREATE INDEX "idx_summaries_signal_sort" ON "project_score_summaries" USING btree ("composite_signal_score" DESC);--> statement-breakpoint
CREATE INDEX "idx_projects_game_type" ON "projects" USING btree ("game_id","type");--> statement-breakpoint
CREATE INDEX "idx_projects_parent" ON "projects" USING btree ("parent_project_id");--> statement-breakpoint
CREATE INDEX "idx_projects_name_trgm" ON "projects" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_reviews_project_os" ON "reviews" USING btree ("project_id","os");--> statement-breakpoint
CREATE INDEX "idx_security_reports_release" ON "security_reports" USING btree ("release_id","status");