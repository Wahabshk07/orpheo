# Artists API and access control

## Artist application
- `POST /api/v1/artists/portal/register` creates an Orpheo account or securely links an existing account after verifying its password, then creates a pending artist application.
- Unverified applicants receive a single-use email link (expires in 24 hours); verification is required before portal login or operator review. `POST /api/v1/artists/portal/verify-email` consumes the link, and `/portal/resend-verification` retries delivery after password verification.
- Cookie name for portal refresh sessions is `orpheo_artist_refresh` (HttpOnly, path `/api/v1/artists/portal`).
- Existing listener roles are preserved. Registration never grants the ARTIST role.
- `POST /api/v1/artists/portal/login` issues a session to verified applicants, approved artists, operators or admins. Pending applicants remain restricted to their application; rejected and suspended applicants can sign in to view their status.
- `POST /api/v1/artists/portal/refresh` rechecks the current database authorization state before rotating a refresh session. Applicants receive a restricted `APPLICANT` portal role so they can check pending, rejected or suspended outcomes and respond to an open information request; they do not receive artist access.
- `GET /api/v1/artists/me` requires an active session and either an approved artist application plus ARTIST role, or ADMIN role.
- `PATCH /api/v1/artists/me` uses the same guards and validates/upserts the artist's own profile; the BFF exposes it at `/api/bff/artists/me`. Profile fields are normalized and genres are bounded to 12 unique values.

## Operator workflow
- `GET /api/v1/artists/operator/applications` lists pending and information-requested applications by default. Optional `status`, `search`, `page` (1-based), and `pageSize` (1–100, default 20) parameters support filtering and pagination; search covers applicant email, display/stage name and city. The response includes `items`, `total`, `page`, `pageSize`, and `totalPages`.
- `PATCH /api/v1/artists/operator/applications/:applicationId/review` accepts APPROVE, REJECT, REQUEST_INFORMATION, SUSPEND or RESTORE. Requests for information require a non-empty operator note.
- Review transitions are explicit and conditional on the status read by the reviewer; a stale concurrent review returns a conflict instead of overwriting the other operator's decision.
- `GET /api/v1/artists/portal/application` returns only the authenticated applicant's status and review history.
- `POST /api/v1/artists/portal/application/respond` lets an authenticated applicant answer an open information request. It atomically returns the application to `PENDING_REVIEW` and records an `ARTIST_RESPONSE` history item.
- Only OPERATOR and ADMIN roles can review applications. Each decision and applicant response is recorded in `artist_reviews` with actor ID, note, and timestamp; the operator queue resolves actor names/emails for the audit history.
- Approval atomically sets application status to APPROVED and adds ARTIST role. Rejection or suspension removes ARTIST role. Approval, rejection, suspension and restoration revoke active sessions so permission changes require fresh authentication. The guard also checks application status and email verification on every protected request.

## Private audio assets
- `artist-media.controller.ts` and `artist-media.service.ts` serve `/api/v1/artists/me/assets` behind `ArtistAccessGuard`, scoped to the signed-in user. Requires `MUSIC_STORAGE_DRIVER=s3`; see [private audio storage](../../../../docs/private-audio-storage.md).

## Existing-user backfill and operator bootstrap
The migration adds a non-null `roles` column with LISTENER as its default. Existing accounts are therefore backfilled as listeners; no account is automatically promoted.

There is intentionally no public API for granting ADMIN or OPERATOR. Bootstrap the first operator through a trusted database administration session after verifying the account owner. Example (replace the email with the verified account):

```sql
UPDATE "users"
SET "roles" = array_append("roles", 'OPERATOR'::"UserRole")
WHERE "email" = lower('verified-operator@example.com')
  AND NOT ('OPERATOR'::"UserRole" = ANY("roles"));
```

Do not grant ADMIN to routine reviewers. Keep database access restricted and record who performed the bootstrap.

## Security boundaries
- Frontend Origin and application URL are not authorization credentials.
- Roles and application status are read from PostgreSQL by backend guards.
- `APPLICANT` sessions are restricted: they can only access their own application status/response endpoints; artist resources still require `ArtistAccessGuard`.
- Refresh sessions are re-authorized on every Artist Portal refresh.
- Refresh tokens are HttpOnly in the Artist Studio BFF; access tokens are not persisted to localStorage or sessionStorage.
- Operator review endpoints are protected independently from artist endpoints.

- Rejecting or suspending an application revokes all active auth sessions in the same transaction. The user can sign in again with a restricted `APPLICANT` session to see the outcome; protected artist APIs remain denied.
