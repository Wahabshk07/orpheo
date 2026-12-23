# e2e

> Folder guide · Path: `apps/web/e2e/`

## Purpose

Playwright end-to-end tests for authentication, rooms, accessibility, realtime recovery, and the separately deployed Artist Portal.

## Files

- `accessibility.spec.ts` — axe WCAG gates and keyboard smoke.
- `artist-studio.spec.ts` — Artist Portal sign-in, applicant/operator routing and backend-denied artist access.
- `auth.spec.ts` — Authentication workflows and duplicate-submit guard.
- `helpers.ts` — Console/pageerror production gates.
- `marketing.spec.ts` — Marketing routes.
- `realtime-recovery.spec.ts` — API process-restart persistence and reconnect storms.
- `room-music-layout.spec.ts` — Long track titles must not widen the room music page.
- `rooms.spec.ts` — Room and multi-user workflows.

## Projects

Configured in `playwright.config.ts`:

- `chromium` — Desktop Chrome
- `mobile-chrome` — Pixel 7

The configuration starts the API, listener web app and Artist Portal. Artist Portal tests target port 3001 and mock only the authentication/authorization responses needed to exercise the browser access boundary.

Manual accessibility checklist: `docs/operations/frontend-quality.md`.

## Safe change workflow

1. Read this guide and its parent guide.
2. Keep responsibilities in their owning folder; avoid duplicating domain rules.
3. Validate untrusted input and authorize on the server where applicable.
4. Add/update tests for changed behavior.
5. Update this guide and related diagrams when behavior or ownership changes.

## Navigation

- [Parent folder guide](../README.md)
