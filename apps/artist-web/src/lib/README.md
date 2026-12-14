# lib

> Folder guide · Path: `apps/artist-web/src/lib/`

## Purpose

Shared browser-side request handling for Artist Studio. Keep refresh-token cookies server-managed and access tokens in memory only.

## Files

- `api-client.ts` — Single-flight session refresh, bounded authenticated retry, request timeouts and safe user-facing errors.

## Safe change workflow

1. Keep refresh credentials in the HttpOnly BFF cookie; never store them in browser storage.
2. Never retry a request more than once after a 401.
3. Do not retry non-replayable request bodies.
4. Preserve artist application error codes so pending, suspended and unauthorized states remain distinct.
5. Add tests when request behavior changes.
