# migrations

> Folder guide · Path: `apps/api/prisma/migrations/`

## Purpose

Ordered SQL migrations managed by Prisma. Each child folder is one schema change.

## Files

- `migration_lock.toml` — Implementation/configuration; read with its owning feature.

## Child folders

- [`202611300001_init_identity/`](202611300001_init_identity/README.md)
- [`20261130150000_rooms_membership_invites/`](20261130150000_rooms_membership_invites/README.md)
- [`20261130160000_phase_4_music/`](20261130160000_phase_4_music/README.md)
- [`20261201090000_phase_6_social/`](20261201090000_phase_6_social/README.md)
- [`20261201095525_hot_fixses/`](20261201095525_hot_fixses/README.md)
- [`20261201100000_add_room_message_cursor_index/`](20261201100000_add_room_message_cursor_index/README.md)
- [`20261202090000_password_reset_tokens/`](20261202090000_password_reset_tokens/README.md)
- `20261223160000_artist_email_verification/` — hashed, expiring email-verification tokens.

## Safe change workflow

1. Read this guide and its parent guide.
2. Keep responsibilities in their owning folder; avoid duplicating domain rules.
3. Validate untrusted input and authorize on the server where applicable.
4. Add/update tests for changed behavior.
5. Update this guide and related diagrams when behavior or ownership changes.

## Navigation

- [Parent folder guide](../README.md)
