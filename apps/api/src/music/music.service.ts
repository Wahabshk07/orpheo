import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional,
} from '@nestjs/common';
import { MusicProvider, Prisma, RoomMemberRole, PlaybackStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { MUSIC_STORAGE } from './music-storage.port';
import type { MusicStoragePort } from './music-storage.port';
import { MusicProviderRegistry } from './music-provider.registry';
import { MusicSearchDto } from './dto/music-search.dto';
import { PlaybackCommandDto } from './dto/playback-command.dto';
import { SocialService } from '../social/social.service';
import { MusicCatalogCacheService } from './music-catalog-cache.service';
import { detectAudio } from './detect-audio';

const trackSelect = {
  id: true, provider: true, providerTrackId: true, title: true, artist: true,
  album: true, durationMs: true, artworkUrl: true, mimeType: true, fileSizeBytes: true,
  licenseName: true, licenseUrl: true, attribution: true, uploadedById: true,
  createdAt: true,
} satisfies Prisma.MusicTrackSelect;

@Injectable()
export class MusicService {
  private static readonly negativeSearchCache = new Map<string, number>();
  private static readonly NEGATIVE_SEARCH_TTL_MS = 5 * 60_000;
  private static catalogSeedStartedAt = 0;
  private static catalogSeedTask: Promise<void> | null = null;
  private static readonly CATALOG_SEED_COOLDOWN_MS = 6 * 60 * 60_000;
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MUSIC_STORAGE) private readonly storage: MusicStoragePort,
    private readonly providers: MusicProviderRegistry,
    private readonly social: SocialService,
    @Optional() private readonly catalogCache?: MusicCatalogCacheService,
  ) {}

  availableProviders() {
    return this.providers.list();
  }

  async search(dto: MusicSearchDto, userId: string) {
    const q = dto.q?.trim() ?? '';
    const limit = Math.min(Math.max(dto.limit ?? 20, 1), 50);
    const where: Prisma.MusicTrackWhereInput = {
      isAvailable: true,
      OR: [
        { provider: MusicProvider.ROYALTY_FREE, storageKey: { not: null }, licenseName: { not: null }, licenseUrl: { not: null } },
        { provider: MusicProvider.UPLOAD, uploadedById: userId },
        { provider: MusicProvider.AUDIUS, providerTrackId: { not: null } },
        { provider: MusicProvider.YOUTUBE, providerTrackId: { not: null } },
      ],
      ...(q ? { AND: [{ OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { artist: { contains: q, mode: 'insensitive' } },
      ] }] } : {}),
    };
    const local = await this.prisma.musicTrack.findMany({
      where, select: trackSelect, take: limit,
      orderBy: q ? [{ title: 'asc' }, { id: 'asc' }] : [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    if (!q) {
      if (local.length > 0) return local;
      await this.preloadCatalog();
      return this.prisma.musicTrack.findMany({
        where, select: trackSelect, take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
    }
    if (local.length > 0 || q.length < 2) return local;

    const normalizedQuery = q.toLocaleLowerCase().replace(/\s+/g, ' ');
    const cachedIds = await this.catalogCache?.getSearchResult(normalizedQuery, limit);
    if (cachedIds !== null && cachedIds !== undefined) {
      if (cachedIds.length === 0) return local;
      const cachedTracks = await this.prisma.musicTrack.findMany({
        where: { id: { in: cachedIds }, isAvailable: true }, select: trackSelect,
      });
      if (cachedTracks.length > 0) return cachedTracks;
    }

    const fallbackExpiry = MusicService.negativeSearchCache.get(normalizedQuery);
    if (fallbackExpiry && fallbackExpiry > Date.now()) return local;
    if (fallbackExpiry) MusicService.negativeSearchCache.delete(normalizedQuery);

    const lock = await this.catalogCache?.acquireLock(`search:${limit}:${normalizedQuery}`, 15_000);
    if (lock?.available && !lock.token) {
      // Another API instance is already resolving this exact search. Wait briefly
      // for its persisted result instead of spending another provider request.
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 125));
        const sharedIds = await this.catalogCache?.getSearchResult(normalizedQuery, limit);
        if (sharedIds !== null && sharedIds !== undefined) {
          if (sharedIds.length === 0) return local;
          const sharedTracks = await this.prisma.musicTrack.findMany({
            where: { id: { in: sharedIds }, isAvailable: true }, select: trackSelect,
          });
          if (sharedTracks.length > 0) return sharedTracks;
        }
      }
      return local;
    }

    try {
      let external: import('./music-provider.interface').ProviderTrack[] = [];
      try {
        external = (await this.providers.get('AUDIUS')?.search(q, limit)) ?? [];
      } catch {
        // Audius is primary; only an empty or unavailable result triggers YouTube.
      }
      if (!external.length) {
        try {
          external = (await this.providers.get('YOUTUBE')?.search(q, limit)) ?? [];
        } catch {
          // Preserve the local catalog when the fallback provider is unavailable.
        }
      }

      if (!external.length) {
        await this.catalogCache?.setSearchResult(normalizedQuery, limit, [], 5 * 60);
        MusicService.negativeSearchCache.set(normalizedQuery, Date.now() + MusicService.NEGATIVE_SEARCH_TTL_MS);
        if (MusicService.negativeSearchCache.size > 500) {
          const oldestKey = MusicService.negativeSearchCache.keys().next().value;
          if (oldestKey) MusicService.negativeSearchCache.delete(oldestKey);
        }
        return local;
      }

      const imported = await Promise.all(external.map(track =>
        this.prisma.musicTrack.upsert({
          where: { provider_providerTrackId: { provider: track.provider as MusicProvider, providerTrackId: track.providerTrackId } },
          create: {
            provider: track.provider as MusicProvider, providerTrackId: track.providerTrackId,
            title: track.title, artist: track.artist, durationMs: track.durationMs, artworkUrl: track.artworkUrl,
          },
          update: { title: track.title, artist: track.artist, durationMs: track.durationMs, artworkUrl: track.artworkUrl, isAvailable: true },
          select: trackSelect,
        }),
      ));
      await this.catalogCache?.setSearchResult(normalizedQuery, limit, imported.map(track => track.id), 6 * 60 * 60);
      MusicService.negativeSearchCache.delete(normalizedQuery);
      return [...local, ...imported].slice(0, limit);
    } finally {
      if (lock?.token) await this.catalogCache?.releaseLock(`search:${limit}:${normalizedQuery}`, lock.token);
    }
  }

  /**
   * Seed a small shared Audius discovery catalog at most once per six hours.
   * Called in the background after a successful room join; it never delays joining.
   */
  async preloadCatalog(): Promise<void> {
    if (MusicService.catalogSeedTask) return MusicService.catalogSeedTask;
    const task = this.seedCatalog();
    MusicService.catalogSeedTask = task;
    try {
      await task;
    } finally {
      if (MusicService.catalogSeedTask === task) MusicService.catalogSeedTask = null;
    }
  }

  private async seedCatalog(): Promise<void> {
    const now = Date.now();
    if (now - MusicService.catalogSeedStartedAt < MusicService.CATALOG_SEED_COOLDOWN_MS) return;
    if (await this.catalogCache?.isCatalogSeedFresh()) return;

    const lock = await this.catalogCache?.acquireLock('catalog-seed', 30_000);
    if (lock?.available && !lock.token) {
      // Another API instance is seeding. Give it time to publish the shared marker.
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 250));
        if (await this.catalogCache?.isCatalogSeedFresh()) return;
      }
      return;
    }

    MusicService.catalogSeedStartedAt = now;
    try {
      if (await this.catalogCache?.isCatalogSeedFresh()) return;
      const existing = await this.prisma.musicTrack.count({
        where: { provider: MusicProvider.AUDIUS, isAvailable: true },
      });
      if (existing >= 30) {
        await this.catalogCache?.markCatalogSeedFresh(6 * 60 * 60);
        return;
      }

      const trending = (await this.providers.get('AUDIUS')?.trending?.(30)) ?? [];
      if (trending.length > 0) {
        await Promise.all(trending.map(track => this.prisma.musicTrack.upsert({
          where: { provider_providerTrackId: { provider: MusicProvider.AUDIUS, providerTrackId: track.providerTrackId } },
          create: {
            provider: MusicProvider.AUDIUS, providerTrackId: track.providerTrackId,
            title: track.title, artist: track.artist, durationMs: track.durationMs, artworkUrl: track.artworkUrl,
          },
          update: {
            title: track.title, artist: track.artist, durationMs: track.durationMs,
            artworkUrl: track.artworkUrl, isAvailable: true,
          },
          select: { id: true },
        })));
      }
      await this.catalogCache?.markCatalogSeedFresh(6 * 60 * 60);
    } catch {
      // Back off briefly after provider/Redis failures rather than retrying on every room join.
      MusicService.catalogSeedStartedAt = Date.now() - MusicService.CATALOG_SEED_COOLDOWN_MS + 5 * 60_000;
    } finally {
      if (lock?.token) await this.catalogCache?.releaseLock('catalog-seed', lock.token);
    }
  }

  async createUpload(userId: string, file: { buffer: Buffer; size: number }, metadata: {
    title: string; artist?: string; licenseConfirmed: boolean;
  }) {
    if (!file?.buffer?.length) throw new BadRequestException('Audio file is required');
    if (file.size !== file.buffer.length) throw new BadRequestException('Audio file size does not match its content');
    if (file.buffer.length > 25 * 1024 * 1024) throw new BadRequestException('Audio file exceeds the 25 MB limit');
    if (!metadata.licenseConfirmed) throw new BadRequestException('You must confirm that you have the rights to upload this audio');
    if (!metadata.title?.trim() || metadata.title.trim().length > 200 || (metadata.artist?.length ?? 0) > 200) throw new BadRequestException('Invalid audio title or artist');
    const detected = detectAudio(file.buffer);
    if (!detected) throw new BadRequestException('Unsupported audio content. Upload MP3, WAV, FLAC or M4A audio.');
    const key = await this.storage.save(file.buffer, detected.extension);
    try {
      return await this.prisma.musicTrack.create({
        data: {
          provider: MusicProvider.UPLOAD, title: metadata.title.trim(),
          artist: metadata.artist?.trim() || null, durationMs: 0,
          storageKey: key, mimeType: detected.mime, fileSizeBytes: file.size,
          uploadedById: userId, rightsConfirmedAt: new Date(),
        },
        select: trackSelect,
      });
    } catch (error) {
      await this.storage.remove(key);
      throw error;
    }
  }

  private detectAudio(buffer: Buffer): { extension: string; mime: string } | null {
    if (buffer.length >= 3 && buffer.subarray(0, 3).toString() === 'ID3') return { extension: 'mp3', mime: 'audio/mpeg' };
    if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return { extension: 'mp3', mime: 'audio/mpeg' };
    if (buffer.length >= 12 && buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WAVE') return { extension: 'wav', mime: 'audio/wav' };
    if (buffer.length >= 4 && buffer.subarray(0, 4).toString() === 'fLaC') return { extension: 'flac', mime: 'audio/flac' };
    if (buffer.length >= 12 && buffer.subarray(4, 8).toString() === 'ftyp' && ['M4A ', 'M4B ', 'M4P '].includes(buffer.subarray(8, 12).toString())) return { extension: 'm4a', mime: 'audio/mp4' };
    return null;
  }

  listArtistUploads(userId: string) {
    return this.prisma.musicTrack.findMany({
      where: { provider: MusicProvider.UPLOAD, uploadedById: userId, isAvailable: true },
      select: trackSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
  }

  async streamTrack(trackId: string, userId: string, roomId?: string) {
    const track = await this.prisma.musicTrack.findUnique({ where: { id: trackId } });
    if (!track || !track.isAvailable) throw new NotFoundException('Track not found');
    if (track.provider === MusicProvider.UPLOAD) {
      if (track.uploadedById !== userId) {
        if (!roomId) throw new ForbiddenException('You cannot access this upload');
        await this.requireMember(roomId, userId);
        const [queued, current] = await Promise.all([
          this.prisma.roomQueueItem.findFirst({ where: { roomId, trackId } }),
          this.prisma.roomPlaybackState.findFirst({ where: { roomId, trackId } }),
        ]);
        if (!queued && !current) throw new ForbiddenException('This upload is not shared in this room');
      }
      if (!track.storageKey) throw new NotFoundException('Audio file not found');
      return { stream: await this.storage.open(track.storageKey), mimeType: track.mimeType ?? 'application/octet-stream', size: track.fileSizeBytes ?? undefined };
    }
    if (track.provider === MusicProvider.ROYALTY_FREE && track.storageKey && track.licenseName && track.licenseUrl) {
      return { stream: await this.storage.open(track.storageKey), mimeType: track.mimeType ?? 'application/octet-stream', size: track.fileSizeBytes ?? undefined };
    }
    throw new BadRequestException('This provider uses its own playback mechanism or has no licensed audio asset');
  }

  private async requireMember(roomId: string, userId: string) {
    const membership = await this.prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId, userId } }, select: { role: true },
    });
    if (!membership) throw new NotFoundException('Room not found');
    return membership;
  }

  async getQueue(roomId: string, userId: string) {
    await this.requireMember(roomId, userId);
    return this.prisma.roomQueueItem.findMany({
      where: { roomId }, orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { track: { select: trackSelect }, addedBy: { select: { id: true, profile: { select: { displayName: true } } } } },
    });
  }

  private async lockRoom(tx: Prisma.TransactionClient, roomId: string): Promise<void> {
    // Lock the stable parent row: unlike playback state, it exists before the first command.
    await tx.$queryRaw`SELECT id FROM rooms WHERE id = ${roomId}::uuid FOR UPDATE`;
  }

  private async serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        const retryable = error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code);
        if (!retryable || attempt === 2) throw error;
      }
    }
    throw new Error('Serializable transaction retry limit reached');
  }

  async addQueueItem(roomId: string, userId: string, trackId: string) {
    await this.requireMember(roomId, userId);
    const track = await this.prisma.musicTrack.findFirst({
      where: { id: trackId, isAvailable: true, OR: [
        { provider: MusicProvider.ROYALTY_FREE, storageKey: { not: null }, licenseName: { not: null }, licenseUrl: { not: null } },
        { provider: MusicProvider.UPLOAD, uploadedById: userId },
        { provider: MusicProvider.YOUTUBE, providerTrackId: { not: null } },
      ] },
    });
    if (!track) throw new NotFoundException('Track not found or not accessible');
    return this.serializable(async tx => {
      await this.lockRoom(tx, roomId);
      const currentMember = await tx.roomMember.findUnique({ where: { roomId_userId: { roomId, userId } }, select: { id: true } });
      if (!currentMember) throw new NotFoundException('Room not found');
      const aggregate = await tx.roomQueueItem.aggregate({ where: { roomId }, _max: { position: true }, _count: { _all: true } });
      if (aggregate._count._all >= 100) throw new BadRequestException('Room queue is full (100 tracks maximum)');
      return tx.roomQueueItem.create({
        data: { roomId, trackId, addedById: userId, position: (aggregate._max.position ?? -1) + 1 },
        include: { track: { select: trackSelect } },
      });
    });
  }

  async removeQueueItem(roomId: string, itemId: string, userId: string) {
    return this.serializable(async tx => {
      await this.lockRoom(tx, roomId);
      const item = await tx.roomQueueItem.findFirst({ where: { id: itemId, roomId } });
      if (!item) throw new NotFoundException('Queue item not found');
      const currentMember = await tx.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } }, select: { role: true },
      });
      if (!currentMember) throw new NotFoundException('Room not found');
      if (currentMember.role !== RoomMemberRole.HOST && item.addedById !== userId) {
        throw new ForbiddenException('You can only remove tracks you added');
      }
      await tx.roomQueueItem.delete({ where: { id: itemId } });
      // Compact positions while holding the room lock so concurrent inserts/reorders cannot collide.
      const remaining = await tx.roomQueueItem.findMany({
        where: { roomId }, orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true },
      });
      for (let index = 0; index < remaining.length; index += 1) {
        await tx.roomQueueItem.update({ where: { id: remaining[index].id }, data: { position: -(index + 1) } });
      }
      for (let index = 0; index < remaining.length; index += 1) {
        await tx.roomQueueItem.update({ where: { id: remaining[index].id }, data: { position: index } });
      }
      return { success: true };
    });
  }

  async getPlayback(roomId: string, userId: string) {
    await this.requireMember(roomId, userId);
    return (await this.prisma.roomPlaybackState.findUnique({ where: { roomId } })) ?? {
      roomId, trackId: null, status: 'STOPPED' as const, positionMs: 0, anchorAt: new Date(), playbackRate: 1, version: 0,
    };
  }

  async commandPlayback(roomId: string, userId: string, dto: PlaybackCommandDto) {
    await this.requireMember(roomId, userId);

    if (dto.action === 'PLAY' && dto.trackId) {
      const track = await this.prisma.musicTrack.findFirst({ where: { id: dto.trackId, isAvailable: true } });
      if (!track) throw new NotFoundException('Track not found');
      if (track.provider === MusicProvider.SPOTIFY) throw new BadRequestException('Spotify playback is controlled in Spotify and cannot be synchronized');
      if (track.provider === MusicProvider.ROYALTY_FREE && (!track.storageKey || !track.licenseName || !track.licenseUrl)) throw new NotFoundException('Track has no verified licensed audio asset');
      if (track.provider === MusicProvider.UPLOAD && track.uploadedById !== userId) {
        const queued = await this.prisma.roomQueueItem.findFirst({ where: { roomId, trackId: track.id } });
        if (!queued) throw new NotFoundException('Track is not available in this room queue');
      }
    }

    return this.serializable(async tx => {
      await this.lockRoom(tx, roomId);
      const currentMember = await tx.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId } }, select: { role: true },
      });
      if (!currentMember) throw new NotFoundException('Room not found');
      if (currentMember.role !== RoomMemberRole.HOST && !['PLAY', 'PAUSE'].includes(dto.action)) {
        throw new ForbiddenException('Only the host can skip, stop, or seek playback');
      }
      const current = await tx.roomPlaybackState.findUnique({ where: { roomId } });
      if ((current?.version ?? 0) !== dto.expectedVersion) {
        throw new ConflictException('Playback state changed. Sync the latest state before retrying.');
      }
      const now = new Date();
      const elapsed = current?.status === PlaybackStatus.PLAYING
        ? Math.max(0, now.getTime() - current.anchorAt.getTime()) * current.playbackRate
        : 0;
      let trackId = current?.trackId ?? null;
      let status: PlaybackStatus = current?.status ?? PlaybackStatus.STOPPED;
      let positionMs = Math.floor((current?.positionMs ?? 0) + elapsed);

      if (dto.action === 'PLAY') {
        if (dto.trackId) {
          trackId = dto.trackId;
          positionMs = 0;
        }
        if (!trackId) {
          const queue = await tx.roomQueueItem.findMany({
            where: { roomId },
            select: { trackId: true, position: true, votes: { select: { value: true } } },
          });
          queue.sort((a, b) =>
            b.votes.reduce((sum, vote) => sum + vote.value, 0) -
            a.votes.reduce((sum, vote) => sum + vote.value, 0) || a.position - b.position || a.trackId.localeCompare(b.trackId),
          );
          if (!queue[0]) throw new BadRequestException('Queue is empty');
          trackId = queue[0].trackId;
        }
        status = PlaybackStatus.PLAYING;
      } else if (dto.action === 'PAUSE') {
        if (!trackId || status !== PlaybackStatus.PLAYING) {
          throw new BadRequestException('Only an active track can be paused');
        }
        status = PlaybackStatus.PAUSED;
      } else if (dto.action === 'STOP') {
        status = PlaybackStatus.STOPPED;
        positionMs = 0;
      } else if (dto.action === 'SEEK') {
        if (!trackId) throw new BadRequestException('No track is currently selected');
        if (dto.positionMs === undefined) throw new BadRequestException('positionMs is required for seek');
        const track = await tx.musicTrack.findUnique({
          where: { id: trackId },
          select: { durationMs: true },
        });
        if (!track) throw new NotFoundException('Current track not found');
        if (track.durationMs > 0 && dto.positionMs > track.durationMs) {
          throw new BadRequestException('Seek position exceeds the track duration');
        }
        positionMs = dto.positionMs;
      } else if (dto.action === 'NEXT') {
        const items = await tx.roomQueueItem.findMany({
          where: { roomId },
          select: { trackId: true, position: true, votes: { select: { value: true } } },
        });
        items.sort((a, b) =>
          b.votes.reduce((sum, vote) => sum + vote.value, 0) -
          a.votes.reduce((sum, vote) => sum + vote.value, 0) || a.position - b.position || a.trackId.localeCompare(b.trackId),
        );
        const index = items.findIndex(item => item.trackId === trackId);
        const next = items[index + 1];
        trackId = next?.trackId ?? null;
        status = next ? PlaybackStatus.PLAYING : PlaybackStatus.STOPPED;
        positionMs = 0;
      }

      return tx.roomPlaybackState.upsert({
        where: { roomId },
        create: { roomId, trackId, status, positionMs, anchorAt: now, version: 1 },
        update: { trackId, status, positionMs, anchorAt: now, version: { increment: 1 } },
      });
    });
  }

  async isSessionActive(sessionId: string, userId: string) {
    return Boolean(await this.prisma.authSession.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() }, user: { is: { status: UserStatus.ACTIVE } } },
      select: { id: true },
    }));
  }

  async canAccessRoom(roomId: string, userId: string) {
    await this.requireMember(roomId, userId);
    return true;
  }
}
