# auth

> Folder guide · Path: `apps/api/src/auth/`

## Purpose

Authentication: registration/login, access-token validation, refresh sessions, password reset, artist email verification, email, guards and tests. Never log raw credentials or tokens.

## Files

- `access-token.strategy.spec.ts` — Automated tests.
- `access-token.strategy.ts` — Implementation/configuration; read with its owning feature.
- `auth.controller.ts` — Implementation/configuration; read with its owning feature.
- `auth.e2e.spec.ts` — Automated tests.
- `auth.module.ts` — Implementation/configuration; read with its owning feature.
- `auth.service.spec.ts` — Automated tests.
- `auth.service.ts` — Implementation/configuration; read with its owning feature.
- `email.service.ts` — Implementation/configuration; read with its owning feature.
- `jwt-auth.guard.ts` — Implementation/configuration; read with its owning feature.
- `optional-jwt-auth.guard.ts` — Implementation/configuration; read with its owning feature.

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
