ALTER TABLE "accounts" ADD COLUMN "login" text;--> statement-breakpoint
CREATE INDEX "idx_accounts_provider_login" ON "accounts" USING btree ("provider",lower("login"));--> statement-breakpoint
-- Best-effort backfill: before this column existed, the username was derived from the first
-- forge login. Every later sign-in overwrites this with the provider's current login.
UPDATE "accounts" a SET "login" = u."username"
FROM "users" u
WHERE a."user_id" = u."id"
  AND a."provider" = u."oauth_provider"
  AND a."provider" IN ('github', 'gitlab')
  AND a."login" IS NULL;
