# Orpheo Artist Studio

Separately deployable Next.js frontend on port 3001. Talks to the Nest API through same-origin BFF routes under `/api/bff/*`.

## Local development
- Ensure root `.env` includes `API_URL` (Nest origin) and `CORS_ORIGINS` with `http://localhost:3001`.
- Run `pnpm --filter @orpheo/artist-web dev` from the repository root.
- Open `http://localhost:3001`.

## Access workflow
1. An artist applies with account + profile details via `/register` → `POST /api/v1/artists/portal/register`.
2. Unverified accounts must follow the single-use 24-hour link at `/verify-email`; the BFF submits it to `POST /api/v1/artists/portal/verify-email`. Existing verified listeners can apply with their account password.
3. Verified applicants can sign in to `/application-pending`; they remain blocked from `/studio` until approval.
4. An operator/admin signs in and reviews only verified applications at `/operator`.
5. Approval grants `ARTIST`, revokes prior sessions and unlocks Artist Studio after the artist signs in again.

The operator queue supports status filters, search by applicant email/name/city, 20-item pagination, information requests and review history with actor and timestamp.

Refresh cookie: `orpheo_artist_refresh` (HttpOnly). Origin is a CSRF signal only; backend roles are authoritative.
If verification email delivery fails, the registration screen can resend it after confirming the account password.

## Roles
- LISTENER: Orpheo account without Artist Studio access.
- ARTIST: granted only by operator approval while application stays `APPROVED`.
- OPERATOR: can review applications.
- ADMIN: Artist Studio and operator tools.

Bootstrap the first operator with the SQL procedure in `apps/api/src/artists/README.md`.

## Experimental browser music studio
- `/studio/music` is an experimental browser multitrack workspace built with the MIT-licensed `@toneflix/studio` package.
- The Artist Portal build/dev scripts copy the curated MIT WAM effect assets into `public/studio-wams`; the page points the plugin catalog at that same-origin path. No third-party plugin CDN is used.
- The preview supports local audio import, microphone recording, multitrack arrangement, playback, mixer/effects and local project/WAV export.
- Preview projects are not uploaded or autosaved to the Orpheo API yet. Artists must export a local project file to keep work. Do not use this preview as the only copy of a production recording.
- Current guardrails: 50 MB maximum per imported file and five minutes per recorded take. Microphone access requires browser permission and HTTPS (localhost is allowed).
- Real-time autotune, private cloud projects, autosave, collaboration, and release publishing are not implemented in this preview. Offline pitch correction is planned as a separate self-hosted worker after storage/job infrastructure is ready.
