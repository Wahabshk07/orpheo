# architecture

> Folder guide · Path: `docs/architecture/`

## Purpose

System boundaries, state ownership and decisions. Keep diagrams aligned with source.

## Files

- `overview.md` — Implementation/configuration; read with its owning feature.
- `phase-1.md` — Implementation/configuration; read with its owning feature.
- `phase-4-music.md` — Implementation/configuration; read with its owning feature.
- `artist-studio-audio-engine.md` — DAW engine evaluation, licensing constraints and target Artist Studio audio architecture.

## Safe change workflow

1. Read this guide and its parent guide.
2. Keep responsibilities in their owning folder; avoid duplicating domain rules.
3. Validate untrusted input and authorize on the server where applicable.
4. Add/update tests for changed behavior.
5. Update this guide and related diagrams when behavior or ownership changes.

## Navigation

- [Parent folder guide](../README.md)
