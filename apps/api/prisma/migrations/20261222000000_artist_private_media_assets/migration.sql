CREATE TYPE "ArtistAssetStatus" AS ENUM ('PENDING_UPLOAD', 'READY', 'FAILED');

CREATE TABLE "artist_assets" (
  "id" UUID NOT NULL,
  "owner_user_id" UUID NOT NULL,
  "storage_key" VARCHAR(512) NOT NULL,
  "original_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "size_bytes" BIGINT NOT NULL,
  "checksum_sha256" VARCHAR(44) NOT NULL,
  "status" "ArtistAssetStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "artist_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "artist_assets_storage_key_key" ON "artist_assets"("storage_key");
CREATE INDEX "artist_assets_owner_user_id_created_at_idx" ON "artist_assets"("owner_user_id", "created_at" DESC);

ALTER TABLE "artist_assets" ADD CONSTRAINT "artist_assets_owner_user_id_fkey"
  FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
