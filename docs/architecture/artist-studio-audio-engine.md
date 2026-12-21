# Artist Studio audio engine evaluation

**Status:** Evaluation in progress  
**Owner:** Artist Studio  
**Tracking:** [#84](https://github.com/Wahabshk07/orpheo/issues/84), [#85](https://github.com/Wahabshk07/orpheo/issues/85), [#86](https://github.com/Wahabshk07/orpheo/issues/86)

## Product direction

Orpheo Artist Studio is intended to provide a browser-based music creation workspace, not just a file uploader. The target workflow is:

1. Create a private project and record vocals or instruments.
2. Arrange multiple takes and imported audio on a timeline.
3. Edit clips non-destructively and mix tracks.
4. Apply effects and vocal tuning, audition changes, and revert them.
5. Export a mix or stems, then submit a release to the Orpheo music catalogue.

The DAW engine must run in the artist's browser and its assets must be served by Orpheo. No artist audio should be sent to a third-party hosted editor or AI service by default.

## Current repository constraints

- The portal is a Next.js 16 / React 19 app at `apps/artist-web`.
- The monorepo uses pnpm 10.24.0 and a pnpm v9 lockfile.
- The API is NestJS with Prisma/PostgreSQL. Existing `MusicTrack` storage metadata is for catalogue/room playback; it is not a DAW project model.
- Artist authorization already exists at the API boundary. New project, media and render endpoints must enforce artist access and resource ownership on every request.
- The current Artist Studio overview still labels music management and analytics as future work.
- The current `MusicStorageService` writes files to local `MUSIC_STORAGE_DIR` (default `.data/music`). That is not durable on an ephemeral container unless a persistent volume is attached; DAW assets must move behind a storage adapter before production.
- The root CI currently builds API and listener web Docker images; the Artist Portal needs its own build and browser E2E coverage before production rollout.

## Engine candidates

| Candidate | License / evidence | Fit | Risks / decision |
|---|---|---|---|
| [Toneflix Studio](https://github.com/toneflix/studio) | MIT. Modular packages for timeline, waveform cache, audio engine, recorder, controls, plugin rack and project exchange. README documents recording, mixer, automation, MIDI and WAV mixdown. | Best feature coverage and a plain-data engine that can be embedded in a custom portal UI. The published `@toneflix/studio` package is MIT-licensed and bundles its modular `@toneflix/studio-*` packages; its API covers timeline, recording, mixer, effects, instruments, MIDI, WAM plugins and WAV mixdown. | Very young/small upstream project (1 GitHub star at review), so upstream maintenance and API stability are risks. The package declares Node >=22.18; Orpheo's CI uses Node 22, so verify the exact CI minor version. The upstream monorepo uses pnpm 12.16.1 for its own development, but consumers do not need to adopt that package manager. Check package tarball, transitive dependencies, bundle size and npm publication before adoption. |
| [Waveform Playlist](https://github.com/naomiaro/waveform-playlist) | MIT. Established project with multitrack waveforms, recording, clip editing, effects and WAV export. | Strong fallback with a React 19 integration path and broader project history. | More UI/component-oriented; confirm exact editing, persistence, project interchange and extension points against Orpheo's requirements. Its current README distinguishes stable and prerelease lines; do not accidentally mix package tags. |
| [SoundCraft](https://github.com/soundcraft-desktop/soundcraft) | Public open-source DAW with a browser build; license and embedding surface must be checked at the exact revision selected. | Potential longer-term option for a fuller workstation. | Treat as a separate product/runtime until its browser embed API, deployment size, sandboxing and license are verified. Not the first integration target. |

### Provisional direction

Use the MIT-licensed published `@toneflix/studio` package as the first embedded DAW candidate. It is framework-independent and covers recording, multitrack editing, instruments/MIDI, mixer, plugins and mixdown. The upstream root repository is marked private, but the studio package manifest is separately publishable; consume the released npm package rather than depending on the upstream monorepo's pnpm workspace. For pitch correction, evaluate `pitchpin` as a separately isolated offline render worker; it is MIT-licensed, uses the BSD-licensed WORLD vocoder, preserves formants/timing, but is monophonic and offline-only. Do not advertise live autotune until a real-time browser DSP implementation passes quality/latency tests.

Do not merge the DAW package as a production dependency until all of the following pass:

- Install the published package and build inside this exact pnpm 10 workspace without upgrading the monorepo package manager or destabilizing the lockfile.
- Render in the Artist Portal under Next.js client-only boundaries (no server-side access to `window`, audio devices or AudioContext).
- Record, import, edit, save, reload and export a short test session in Chromium and Firefox.
- Confirm browser permission-denied, device-disconnect, tab-suspend and memory-pressure behavior.
- Audit the package tarball, transitive dependencies, licenses, security advisories and self-hosted assets.
- Confirm project state is serializable and stable enough for versioned persistence.

If it fails any hard gate, evaluate Waveform Playlist's stable package line as the fallback. Do not fork or copy an entire DAW before a package-level spike proves necessary.

## Offline render worker

The API should enqueue expensive operations instead of rendering audio in HTTP handlers. Phase 19 evaluates a Redis-backed queue (BullMQ is a candidate for the Node API) and an isolated Python worker for pitchpin. Jobs must be idempotent, cancellable, resource-bounded and recoverable after restarts. Keep original assets immutable and record source checksum, parameters and DSP/worker version for every derived asset.

## Vocal tuning and effects

Pitch correction is a separate DSP capability; a VST3, CLAP or Audio Unit plugin is not directly loadable by a browser DAW.

- [pitchpin](https://github.com/isndotbiz/pitchpin) is MIT-licensed, clean-room, offline monophonic correction built on the BSD-licensed WORLD vocoder and MIT pyworld. It snaps F0 to a selected scale while preserving the spectral envelope/formants and timing. It is the leading first candidate for an isolated Python render worker. Limitations: it is batch/offline, mono, and can artifact on noisy/breathy recordings. Keep the original stereo take, render a new mono vocal asset, and compare quality before release.
- [openDAW](https://github.com/andremichelle/openDAW) has a real-time monophonic autotune stock device, but the whole project is AGPL-3.0-or-later and requires Node >=23 plus Rust nightly to build its WASM engine. It is a separate full DAW, not a plug-in to Toneflix. Consider only as a separately hosted product after an AGPL compliance review and a proven SSO/private-media integration.
- [Autotone](https://github.com/alexcrist/autotone) is MIT-licensed and uses CREPE/TensorFlow.js plus WASM pitch shifting, but its README documents an old Node 14 build, microphone-only input, mono processing and no file upload. Treat it as research/reference code, not a production dependency without a substantial rewrite and quality review.
- [Open Auto Pitch](https://hamelatoire-plugins.github.io/open-auto-pitch/) is GPL-3.0-or-later and distributes native VST3/CLAP/AU plugins. This is not a browser integration by itself. Any WASM port, derivative work or server-side deployment needs a deliberate license review.
- AGPL/GPL native plugin projects may be useful references, but must not be pulled into the Orpheo web/API binaries without a reviewed compatibility and distribution decision.

Initial browser effects should use a reviewed Web Audio / Web Audio Module plugin set. Keep original takes immutable; every render must create a new version with parameters, source hash, engine version and timestamps.

## Target architecture

```text
Artist browser
  └─ Artist Studio DAW (client-only)
       ├─ Timeline / clips / undo-redo
       ├─ Recorder / device selection / metronome
       ├─ Mixer / effects / vocal processing
       └─ Local autosave + recovery snapshot
              │
              ├─ Artist BFF (same-origin session boundary)
              │     └─ NestJS Artists API (artist guard + ownership checks)
              │            ├─ Project / track / take / render metadata (PostgreSQL)
              │            ├─ Private media object storage (S3-compatible adapter)
              │            └─ Render job queue (only for offline DSP)
              │
              └─ Direct, short-lived signed upload/download to private object storage
```

The API stores metadata and authorization; it should not proxy large audio streams. Uploads use short-lived signed URLs, checksums, size/type/duration validation, quotas and private-by-default object keys. Never trust a client-supplied storage key or project ID without checking ownership.

### Self-hosted storage candidate

[SeaweedFS](https://github.com/seaweedfs/seaweedfs) is the leading storage candidate: Apache-2.0, self-hosted and S3-compatible, with presigned URLs, multipart uploads, checksums, lifecycle/versioning, bucket policies and encryption options. Use its S3 gateway behind a storage adapter, not SeaweedFS-specific APIs in the artist domain. Keep local filesystem storage for development/tests only. The service needs persistent volumes, backups and restore drills; a single-node deployment is not automatically highly available.

## Data model to design before migrations

- `ArtistProject`: artist owner, title, tempo, meter, sample rate, status, timestamps and optimistic version.
- `ArtistProjectTrack`: project, stable order, type, name, gain/pan/mute/solo and track settings.
- `ArtistAudioAsset`: owner, project, private storage key, MIME/codec, duration, channels, sample rate, byte size, checksum and lifecycle state.
- `ArtistClip`: track, asset, start/offset/duration, fades, gain and edit metadata.
- `ArtistRenderJob`: source project version, processing engine/version, validated parameters, status, progress and safe error code.
- `ArtistProjectRevision`: immutable serialized edit snapshot and revision number.

Do not add these models until the engine spike establishes the project-state format. Use explicit ownership constraints, bounded JSON validation and concurrency-safe revisions.

## Delivery sequence

1. **#84 Engine spike:** compatibility, browser tests, license/SBOM and architecture decision.
2. **#85 Recording/editor MVP:** project persistence, device selection, multitrack recording, timeline edits, mixer and WAV export.
3. **#86 Vocal processing:** non-destructive effects and pitch correction; offline jobs first if live processing is not reliable.
4. Catalogue integration: artists explicitly choose a final master, confirm rights/metadata and submit a release. Keep DAW drafts private.
5. Hardening: quotas, retention/deletion, audit logs, malware/content scanning where appropriate, backups, observability, accessibility and load tests.

## Non-goals for the first release

- Claiming parity with Pro Tools, Logic or FL Studio.
- Real-time server-side audio relay or streaming copyrighted audio through the API.
- Uploading artist recordings to external AI services without explicit consent.
- Automatic publishing of a draft or processed take.
- Payouts or royalty calculations before the business/legal model is approved.

## Source references reviewed

- Toneflix Studio repository, package manifest and MIT license: https://github.com/toneflix/studio
- Toneflix Studio recording guide: https://toneflix.github.io/studio/guide/recording
- Toneflix Studio curated WAM package and self-host `base` option: https://github.com/toneflix/studio/blob/main/packages/wams/README.md
- openDAW repository and AGPL-3.0 license: https://github.com/andremichelle/openDAW
- pitchpin repository and MIT license: https://github.com/isndotbiz/pitchpin
- SeaweedFS repository and Apache-2.0 license: https://github.com/seaweedfs/seaweedfs
- Toneflix published package manifest: https://github.com/toneflix/studio/blob/main/packages/studio/package.json
- Waveform Playlist repository and MIT license: https://github.com/naomiaro/waveform-playlist
- Waveform Playlist browser package manifest and React 19 peer requirements: https://github.com/naomiaro/waveform-playlist/blob/main/packages/browser/package.json
- pitchpin repository and MIT license: https://github.com/isndotbiz/pitchpin
- Open Auto Pitch project and GPL-3.0-or-later license: https://hamelatoire-plugins.github.io/open-auto-pitch/
