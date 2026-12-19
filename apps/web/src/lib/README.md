# lib

> Folder guide · Path: `apps/web/src/lib/`

## Purpose

Browser-safe API, auth-session and server BFF helpers. Keep browser/server boundaries explicit.

## Files

- `api-errors.ts` — Normalizes API responses and exposes safe, user-facing request errors.
- `auth-session.ts` — In-memory access-token session, single-flight refresh and bounded authenticated requests.
- `bff-auth.ts` — Server-side auth proxy and HttpOnly refresh-cookie handling.
- `rooms-api.ts` — Authenticated room API client.

## Safe change workflow

1. Read this guide and its parent guide.
2. Keep responsibilities in their owning folder; avoid duplicating domain rules.
3. Validate untrusted input and authorize on the server where applicable.
4. Add/update tests for changed behavior.
5. Update this guide and related diagrams when behavior or ownership changes.

## Navigation

- [Parent folder guide](../README.md)
