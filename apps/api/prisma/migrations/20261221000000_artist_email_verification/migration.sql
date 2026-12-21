CREATE TABLE "artist_email_verification_tokens" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "token_hash" CHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "artist_email_verification_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "artist_email_verification_tokens_token_hash_key" ON "artist_email_verification_tokens"("token_hash");
CREATE INDEX "artist_email_verification_tokens_user_id_created_at_idx" ON "artist_email_verification_tokens"("user_id", "created_at" DESC);
CREATE INDEX "artist_email_verification_tokens_expires_at_idx" ON "artist_email_verification_tokens"("expires_at");
ALTER TABLE "artist_email_verification_tokens" ADD CONSTRAINT "artist_email_verification_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
