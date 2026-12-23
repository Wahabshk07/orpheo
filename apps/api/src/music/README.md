# music

> Folder guide · Path: `apps/api/src/music/`

## Purpose

Music catalog/provider adapters, uploads/storage, queue/playback orchestration and Socket.IO gateway. Search is PostgreSQL-first, Audius-second, and YouTube is queried only when Audius has no usable results or is unavailable. Redis shares search-result/negative caches and deduplicates concurrent provider requests.

## Files

- `external-music.adapters.spec.ts` — Automated tests.
- `external-music.adapters.ts` — Audius primary catalog and YouTube fallback adapters, plus Spotify adapter.
- `music-provider.interface.ts` — Implementation/configuration; read with its owning feature.
- `music-provider.registry.spec.ts` — Automated tests.
- `music-provider.registry.ts` — Provider registry.
- `music-catalog-cache.service.ts` — Shared Redis search cache, negative cache, and provider-request locks.

## Realtime presence and recovery

- Presence counts distinct user IDs, not sockets, so multiple tabs for one user count as one participant; closing one tab leaves the other tabs present.
- Socket reconnect joins the room again and restores the persisted queue/playback snapshot. The web client fetches all missed chat pages after its last known compound cursor and deduplicates replayed events by message ID.

## Catalog behavior

- Room joins trigger a non-blocking Audius trending seed (up to 30 metadata records, at most once every six hours).
- PostgreSQL is always checked before external providers; one-character queries never reach Audius or YouTube.
- Positive query results are cached in Redis for six hours; empty results for five minutes. Cache failures degrade to PostgreSQL plus a bounded in-process negative cache.
- Audius/YouTube metadata is persisted in `music_tracks`; audio files are not downloaded or stored by this catalog flow.
- `music-storage.service.ts` — Implementation/configuration; read with its owning feature.
- `music-storage.port.ts` — Storage boundary; `MUSIC_STORAGE_DRIVER` selects the adapter.
- `s3-music-storage.service.ts` — S3-compatible adapter with read fallback to local files.
- `music-storage.contract.spec.ts` — Contract tests for both adapters.
- `detect-audio.ts` — Audio signature detection, shared with artist assets.
- `music.controller.ts` — Implementation/configuration; read with its owning feature.
- `music.gateway.spec.ts` — Automated tests.
- `music.gateway.ts` — Implementation/configuration; read with its owning feature.
- `music.module.ts` — Implementation/configuration; read with its owning feature.
- `music.service.spec.ts` — Automated tests.
- `music.service.ts` — Implementation/configuration; read with its owning feature.
- `royalty-free.adapter.ts` — Implementation/configuration; read with its owning feature.
- `upload.adapter.ts` — Implementation/configuration; read with its owning feature.

## Child folders

- [`dto/`](dto/README.md)

## Safe change workflow

1. Read this guide and its parent guide.
2. Keep responsibilities in their owning folder; avoid duplicating domain rules.
3. Validate untrusted input and authorize on the server where applicable.
4. Add/update tests for changed behavior.
5. Update this guide and related diagrams when behavior or ownership changes.

## Navigation

- [Parent folder guide](../README.md)
