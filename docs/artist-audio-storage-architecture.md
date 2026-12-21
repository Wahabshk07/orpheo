# Artist audio storage foundation

## Current state

The API currently uses `MusicStorageService` backed by a local directory configured with `MUSIC_STORAGE_DIR`. It writes opaque UUID filenames and rejects path separators/traversal on reads and deletes. This is suitable as a development adapter, but a container-local directory is not a durable production store.

The browser DAW preview currently keeps projects and recordings in the browser and exports them locally. It does not yet persist DAW projects or takes through the API.

## Target architecture

Keep storage behind an application-owned port so API services do not depend on an S3 vendor:

- `MusicObjectStorage`: put, open/read, remove, head/stat and create narrowly scoped upload/download grants.
- `LocalMusicObjectStorage`: development and automated-test adapter only.
- `S3MusicObjectStorage`: production adapter targeting a private S3-compatible endpoint. SeaweedFS is the first self-hosted candidate; MinIO may be evaluated as an alternative.
- PostgreSQL metadata remains authoritative for ownership, project association, checksum, media type, codec, duration, sample rate, channels, byte size and processing state.
- Redis-backed workers receive asset IDs, not arbitrary client-provided object keys.

## Upload lifecycle

1. Authenticated artist requests an upload for a project/asset purpose.
2. API checks artist access, project ownership, quota, allowed media type and declared size.
3. API creates a pending asset record and server-generated opaque object key.
4. API returns a short-lived, content-type/size-constrained upload grant.
5. Browser uploads directly to the private object store.
6. Browser calls completion with the asset ID; API verifies object existence, actual size, checksum and sniffed media metadata.
7. Asset becomes available only after verification; failed or abandoned uploads are expired and cleaned up.

The client must never choose an object key or gain bucket credentials. Download grants are issued only after checking asset/project ownership and expire quickly.

## Security and resilience requirements

- Private buckets; block public access.
- Server-side authorization on every metadata and signed-URL request.
- Short TTL, least-privilege presigned grants; never log signed URLs or credentials.
- Enforce per-artist and per-project quotas, upload size/duration limits, MIME sniffing and checksum validation.
- Idempotent completion and cleanup; prevent one artist from replacing another artist's object.
- Keep source recordings immutable; processed renders create new assets linked to source asset and processing parameters.
- Configure lifecycle rules, encrypted backups and tested restore procedures.
- Preserve the existing local adapter for development/tests; production must fail fast if durable storage is not configured rather than silently falling back to ephemeral disk.

## Rollout sequence

1. Introduce the storage port and contract tests without changing existing upload behavior.
2. Adapt the current local implementation to the port.
3. Add S3-compatible adapter and integration tests against a local self-hosted service.
4. Add asset metadata and migration with backward-compatible reads for existing local uploads.
5. Add upload-intent/completion APIs, quotas and private signed downloads.
6. Connect DAW project/take persistence and autosave.
7. Add backup/restore, orphan cleanup and production deployment documentation.

No production bucket, data migration or deployment should be created as part of this foundation change.