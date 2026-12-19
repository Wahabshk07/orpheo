# observability

> Folder guide · Path: `apps/api/src/observability/`

## Purpose

Low-overhead Prometheus text metrics, request correlation, privacy-safe HTTP access logs and normalized HTTP exception responses.

## Files

- `api-exception.filter.ts` — Stable public error envelope; hides internal 5xx details and preserves safe domain error codes.
- `api-exception.filter.spec.ts` — Error envelope and information-disclosure tests.
- `metrics.controller.ts` — Protected scrape endpoint.
- `metrics.interceptor.ts` — HTTP request duration and status instrumentation.
- `metrics.module.ts` — Global metrics provider and interceptor registration.
- `metrics.service.ts` — Bounded in-process counters and histograms.
- `request-context.middleware.ts` — `x-request-id` correlation and privacy-safe HTTP access logs.
- `request-context.middleware.spec.ts` — Request-id acceptance tests.

Socket connect/disconnect correlation lives on `MusicGateway`. Operational baselines: `docs/operations/observability-baseline.md`, `docs/operations/alerting.md`.

## Limitations

Metrics are process-local. Scrape every replica separately and aggregate in the monitoring backend. They are not a substitute for distributed tracing or database/Redis-native telemetry.
