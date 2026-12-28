CREATE TABLE "review_helpful_votes" (
  "review_id" uuid NOT NULL REFERENCES "reviews"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "review_helpful_votes_review_id_user_id_pk" PRIMARY KEY("review_id","user_id")
);
