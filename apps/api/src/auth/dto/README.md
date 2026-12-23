# dto

> Folder guide · Path: `apps/api/src/auth/dto/`

## Purpose

Validated transport DTOs for auth endpoints. Business rules belong in services and guards.

## Files

- `forgot-password.dto.ts` — Implementation/configuration; read with its owning feature.
- `login.dto.ts` — Implementation/configuration; read with its owning feature.
- `register.dto.ts` — Implementation/configuration; read with its owning feature.
- `reset-password.dto.ts` — Implementation/configuration; read with its owning feature.
- `verify-email.dto.ts` — Validates one-time email verification tokens.

## Safe change workflow

1. Read this guide and its parent guide.
2. Keep responsibilities in their owning folder; avoid duplicating domain rules.
3. Validate untrusted input and authorize on the server where applicable.
4. Add/update tests for changed behavior.
5. Update this guide and related diagrams when behavior or ownership changes.

## Navigation

- [Parent folder guide](../README.md)
