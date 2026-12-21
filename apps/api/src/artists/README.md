# Artists API and access control

## Artist application
- `POST /api/v1/artists/portal/register` creates an Orpheo account or securely links an existing account after verifying its password, then creates a pending artist application.
- Cookie name for portal refresh sessions is `orpheo_artist_refresh` (HttpOnly, path `/api/v1/artists/portal`).
- Existing listener roles are preserved. Registration never grants the ARTIST role.
- `POST /api/v1/artists/portal/login` only issues a session to an approved artist, an operator or an admin. Pending, rejected, suspended and ordinary listener accounts are denied.
- `POST /api/v1/artists/portal/refresh` rechecks the current database authorization state before rotating a refresh session.
- `GET /api/v1/artists/me` requires an active session and either an approved artist application plus ARTIST role, or ADMIN role.
- `PATCH /api/v1/artists/me` uses the same guards and validates/upserts the artist's own profile; the BFF exposes it at `/api/bff/artists/me`. Profile fields are normalized and genres are bounded to 12 unique values.

## Operator workflow
- `GET /api/v1/artists/operator/applications` lists pending and information-requested applications by default.
- `PATCH /api/v1/artists/operator/applications/:applicationId/review` accepts APPROVE, REJECT, REQUEST_INFORMATION, SUSPEND or RESTORE.
- Only OPERATOR and ADMIN roles can review applications. Each decision is recorded in `artist_reviews`.
- Approval atomically sets application status to APPROVED and adds ARTIST role. Rejection or suspension removes ARTIST role. The guard also checks application status on every protected request, so role changes alone cannot bypass suspension.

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
- Refresh sessions are re-authorized on every Artist Portal refresh.
- Refresh tokens are HttpOnly in the Artist Studio BFF; access tokens are not persisted to localStorage or sessionStorage.
- Operator review endpoints are protected independently from artist endpoints.
