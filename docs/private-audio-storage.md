# Private audio storage

Phase 18 (#95), first slice. Design background: [artist-audio-storage-architecture.md](artist-audio-storage-architecture.md).

`MUSIC_STORAGE_DRIVER=local` is the default. Nothing changes until an operator sets it to `s3`.

## What `s3` enables

- Music uploads go through the same `MusicStoragePort` into `music/` in the bucket. Reads fall back to `MUSIC_STORAGE_DIR` for files uploaded earlier, so keep that volume until they are migrated. No files are moved.
- Approved artists get private asset routes under `/api/v1/artists/me/assets`. With `local` these return 503, except listing.

| Request | Result |
| --- | --- |
| `POST /` with `fileName`, `mimeType`, `sizeBytes`, `checksumSha256` (base64) | pending asset and a presigned `PUT` grant |
| `PUT <upload.url>` with `upload.headers` and the file | direct upload to object storage |
| `POST /:id/complete` | size, SHA-256 and audio signature verified; asset becomes `READY` |
| `GET /` | the artist's assets (newest 100) |
| `GET /:id/download` | short-lived presigned URL |
| `DELETE /:id` | objects and metadata removed |

The client never chooses or sees an object key outside a signed URL. An upload grant writes only to `incoming/`. Completion copies to a new server-only key and hashes that copy, so replaying a grant cannot change a verified file. Accepted types: MP3, WAV, FLAC, M4A.

## Variables (API)

| Variable | Default | Notes |
| --- | --- | --- |
| `MUSIC_STORAGE_DRIVER` | `local` | `local` or `s3` |
| `MUSIC_S3_ENDPOINT` | | required for `s3`; HTTPS in production; browsers must be able to reach it |
| `MUSIC_S3_BUCKET` | | required for `s3`; must be private and already exist |
| `MUSIC_S3_ACCESS_KEY_ID`, `MUSIC_S3_SECRET_ACCESS_KEY` | | required for `s3`; no built-in values |
| `MUSIC_S3_REGION` | `us-east-1` | |
| `MUSIC_S3_URL_TTL_SECONDS` | `300` | 60 to 900 |
| `ARTIST_MEDIA_MAX_UPLOAD_BYTES` | 50 MiB | at most 500 MiB |
| `ARTIST_MEDIA_QUOTA_BYTES` | 1 GiB | per artist, pending uploads included |

## Local setup (SeaweedFS)

```sh
export MUSIC_S3_ACCESS_KEY_ID=local-$(openssl rand -hex 4)
export MUSIC_S3_SECRET_ACCESS_KEY=$(openssl rand -hex 24)
docker compose --profile s3 up -d seaweedfs
# wait about 20 seconds, then create the bucket before starting the API
echo "s3.bucket.create -name orpheo-media" | docker compose --profile s3 exec -T seaweedfs weed shell
```

Then set `MUSIC_STORAGE_DRIVER=s3`, `MUSIC_S3_ENDPOINT=http://127.0.0.1:8333`, `MUSIC_S3_BUCKET=orpheo-media` and the two keys for the API.

Use SeaweedFS 4.59 or a gateway that passes the contract tests. 3.97 was tried and rejected: it accepted an upload with a wrong SHA-256.

## Tests

The S3 tests are skipped unless `TEST_S3_ENDPOINT` is set, so default CI does not run them.

```sh
TEST_S3_ENDPOINT=http://127.0.0.1:8333 TEST_S3_BUCKET=orpheo-media \
TEST_S3_ACCESS_KEY_ID=$MUSIC_S3_ACCESS_KEY_ID TEST_S3_SECRET_ACCESS_KEY=$MUSIC_S3_SECRET_ACCESS_KEY \
pnpm --filter @orpheo/api test
```

The HTTP flow test also needs PostgreSQL (migrated), Redis and the JWT secrets.

## Before production

- The migration `20261222000000_artist_private_media_assets` adds the `artist_assets` table. The API image runs `prisma migrate deploy` on start, so deploying this code applies it. Back up the database first.
- Serve the gateway over HTTPS, keep the bucket private, and give the API a credential limited to that bucket (the local setup uses an admin one).
- Restrict browser origins (`weed server -s3.allowedOrigins`, which defaults to `*`).
- Put the object data on a durable volume, back it up together with PostgreSQL, and run a restore drill.

## Not done yet

- No web UI calls the asset routes.
- Duration, sample rate, channels and codec are not extracted; that belongs to the worker (#96).
- Stale pending or failed uploads are removed only when the same artist starts another upload. There is no global sweep: objects left in `incoming/` by a replayed grant, or by account deletion, need cleanup.
- No per-project quotas, retention rules, or migration of existing local uploads.
