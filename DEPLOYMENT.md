# Production deployment

Orpheo is a monorepo. The recommended production topology is:

- **Web:** Vercel (Next.js project)
- **API:** Docker host with a stable public HTTPS/WSS endpoint
- **PostgreSQL and Redis:** private managed services, or the persistent Compose services below
- **Socket.IO:** connect clients directly to the API origin; the API must support long-lived WebSocket connections

Vercel does not run Docker Compose. The Compose file is for the API and its dependencies, with an optional self-hosted web container.

## 1. Configure Vercel

Create a Vercel project connected to this GitHub repository.

- Framework preset: Next.js
- Root Directory: `apps/web`
- Enable **Include source files outside of the Root Directory** so the root pnpm workspace and lockfile are available.
- Install Command: `cd ../.. && pnpm install --frozen-lockfile`
- Build Command: `cd ../.. && pnpm --filter @orpheo/web build`
- Output Directory: leave the Next.js default.
- Add the production environment variable:

```env
NEXT_PUBLIC_API_URL=https://api.your-domain.com
```

Set the same variable for Preview and Development with the appropriate API URL. It is a public build-time variable, not a secret. Redeploy after changing it.

## 2. Configure the API host

Use a Linux Docker host or a container platform that supports Docker images, persistent storage, health checks, and WebSockets. Point `api.your-domain.com` to the API host and terminate HTTPS at a reverse proxy or the hosting platform.

Create a production `.env` beside `docker-compose.prod.yml`:

```env
WEB_URL=https://your-vercel-domain.vercel.app
ARTIST_WEB_URL=https://artists.your-domain.com
CORS_ORIGINS=https://your-vercel-domain.vercel.app,https://your-custom-domain.com,https://artists.your-domain.com
POSTGRES_PASSWORD=replace-with-a-long-url-safe-random-secret
REDIS_PASSWORD=replace-with-a-long-url-safe-random-secret
JWT_ACCESS_SECRET=replace-with-at-least-32-random-characters
JWT_REFRESH_SECRET=replace-with-a-different-32-random-characters
API_BIND_ADDRESS=127.0.0.1
API_EXTERNAL_PORT=4000
YOUTUBE_API_KEY=
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_MARKET=PK
RESEND_API_KEY=re_your-production-key
EMAIL_FROM=Orpheo <no-reply@your-domain.com>
```

Use URL-safe characters for the database and Redis passwords because they are embedded in connection URLs. Generate independent secrets; do not commit `.env`.

Start the backend and dependencies:

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api
```

The API binds to localhost by default so it can sit behind a TLS reverse proxy. Configure the proxy to forward both HTTP and WebSocket traffic to `127.0.0.1:4000`, including the Socket.IO path. Do not expose PostgreSQL or Redis publicly.

## 3. Production frontend/API settings

- Set `NEXT_PUBLIC_API_URL` to the public API origin, without a trailing slash.
- Set `WEB_URL`, `ARTIST_WEB_URL` and `CORS_ORIGINS` to exact frontend origins (scheme and host); include each production custom domain explicitly. Artist verification links use `ARTIST_WEB_URL`.
- Configure the API host's TLS certificate and WebSocket upgrade forwarding.
- The API always attaches the Socket.IO Redis adapter (`SOCKET_IO_ADAPTER=redis`). Keep `API_REPLICAS=1` until sticky sessions (or websocket-only clients) are verified at the load balancer; then raise replicas only after cross-instance broadcast and presence checks pass.
- Keep PostgreSQL, Redis, and `music_data` on persistent storage. Configure automated database backups and test restoration.
- The local uploaded-music directory is persistent in Compose, but a single Docker host is not highly available. For production resilience, migrate uploads to durable object storage before scaling or replacing the host.
- Use managed PostgreSQL/Redis when possible. If using the Compose databases, monitor disk space, memory, backups, and security updates.

## 4. Optional self-hosted web container

To run the Next.js container instead of Vercel, set `NEXT_PUBLIC_API_URL` in `.env` and run:

```bash
docker compose -f docker-compose.prod.yml --profile self-hosted up -d --build
```

Do not enable the `self-hosted` profile when Vercel is serving the frontend.

## 5. Verify deployment

- API liveness: `https://api.your-domain.com/api/v1/health`
- API readiness: `https://api.your-domain.com/api/v1/health/ready`
- Confirm browser API requests succeed from the deployed Vercel domain.
- Confirm Socket.IO connects over WSS and room playback/chat events work across two separate browser sessions.
- Confirm login/refresh cookies work over HTTPS. If the frontend and API are on different sites, cookie SameSite/Secure policy and browser third-party-cookie restrictions must be reviewed; CORS alone does not solve cookie policy.
- Run database backups (`./scripts/db-backup.sh`), retention (`./scripts/db-backup-retain.sh`), and a restore drill before accepting real users.
- Wire readiness alerting (`docs/operations/alerting.md`, optional `./scripts/health-alert.sh`) before inviting real traffic.
- Complete `docs/operations/release-checklist.md` and obtain explicit human approval before production cutover. Use `./scripts/release-smoke.sh` against the candidate environment.
