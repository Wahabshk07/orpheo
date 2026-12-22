import { ConflictException, ForbiddenException } from '@nestjs/common';
import { MusicService } from './music.service';

describe('MusicService audio validation', () => {
  const service = Object.create(MusicService.prototype) as MusicService;
  const detect = (buffer: Buffer) => service['detectAudio'](buffer);

  it('accepts MP3 ID3 headers', () => {
    expect(detect(Buffer.from('ID3payload'))).toEqual({ extension: 'mp3', mime: 'audio/mpeg' });
  });

  it('accepts RIFF/WAVE signatures', () => {
    const buffer = Buffer.alloc(12);
    buffer.write('RIFF', 0);
    buffer.write('WAVE', 8);
    expect(detect(buffer)).toEqual({ extension: 'wav', mime: 'audio/wav' });
  });

  it('accepts FLAC signatures', () => {
    expect(detect(Buffer.from('fLaCpayload'))).toEqual({ extension: 'flac', mime: 'audio/flac' });
  });

  it('rejects MP4 video brands instead of treating every ISO media file as audio', () => {
    const buffer = Buffer.alloc(12);
    buffer.write('ftyp', 4);
    buffer.write('isom', 8);
    expect(detect(buffer)).toBeNull();
  });

  it('rejects files with a renamed audio extension but invalid content', () => {
    expect(detect(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });
});


describe('MusicService playback authorization', () => {
  it('allows any room member to pause and resume shared playback', async () => {
    const now = new Date();
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      roomPlaybackState: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({ roomId: 'room-id', trackId: 'track-a', status: 'PLAYING', positionMs: 12_000, anchorAt: now, playbackRate: 1, version: 2 })
          .mockResolvedValueOnce({ roomId: 'room-id', trackId: 'track-a', status: 'PAUSED', positionMs: 12_000, anchorAt: now, playbackRate: 1, version: 3 }),
        upsert: jest.fn().mockImplementation(({ update }) => ({ ...update, version: update.version.increment === 1 ? 3 : 4 })),
      },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.commandPlayback('room-id', 'member-id', { action: 'PAUSE', expectedVersion: 2 })).resolves.toMatchObject({ status: 'PAUSED' });
    await expect(service.commandPlayback('room-id', 'member-id', { action: 'PLAY', expectedVersion: 3 })).resolves.toMatchObject({ status: 'PLAYING' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('keeps skip, stop, and seek restricted to the host', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);
    await expect(service.commandPlayback('room-id', 'member-id', { action: 'NEXT', expectedVersion: 0 })).rejects.toThrow(ForbiddenException);
    await expect(service.commandPlayback('room-id', 'member-id', { action: 'STOP', expectedVersion: 0 })).rejects.toThrow(ForbiddenException);
    await expect(service.commandPlayback('room-id', 'member-id', { action: 'SEEK', positionMs: 1000, expectedVersion: 0 })).rejects.toThrow(ForbiddenException);
  });
});


describe('MusicService external provider queue access', () => {
  it('allows embeddable YouTube tracks in a room queue', async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue([]), roomMember: { findUnique: jest.fn().mockResolvedValue({ id: 'member-id', role: 'HOST' }) }, roomQueueItem: {
      aggregate: jest.fn().mockResolvedValue({ _max: { position: null }, _count: { _all: 0 } }),
      create: jest.fn().mockResolvedValue({ id: 'queue-item' }),
    } };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      musicTrack: { findFirst: jest.fn().mockResolvedValue({ id: 'youtube-track' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);
    await service.addQueueItem('room-id', 'member-id', 'youtube-track');
    expect(prisma.musicTrack.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: expect.arrayContaining([
        { provider: 'YOUTUBE', providerTrackId: { not: null } },
      ]) }),
    }));
  });
});


describe('MusicService playback concurrency', () => {
  it('reads and writes playback state inside a serializable transaction', async () => {
    const snapshot = { roomId: 'room-id', trackId: 'track-a', status: 'PLAYING', version: 1 };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      roomPlaybackState: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue(snapshot),
      },
      roomQueueItem: {
        findMany: jest.fn().mockResolvedValue([
          { trackId: 'track-a', position: 0, votes: [{ value: 1 }] },
        ]),
      },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.commandPlayback('room-id', 'host-id', { action: 'PLAY', expectedVersion: 0 })).resolves.toEqual(snapshot);

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'Serializable' },
    );
    expect(tx.roomPlaybackState.findUnique).toHaveBeenCalledWith({ where: { roomId: 'room-id' } });
    expect(tx.roomPlaybackState.upsert).toHaveBeenCalled();
  });
});


describe('MusicService playback version guard', () => {
  it('rejects a command based on a stale playback version without writing', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      roomPlaybackState: {
        findUnique: jest.fn().mockResolvedValue({ roomId: 'room-id', trackId: 'track-a', status: 'PLAYING', positionMs: 0, anchorAt: new Date(), playbackRate: 1, version: 4 }),
        upsert: jest.fn(),
      },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.commandPlayback('room-id', 'host-id', {
      action: 'NEXT', expectedVersion: 3,
    })).rejects.toThrow(ConflictException);
    expect(tx.roomPlaybackState.upsert).not.toHaveBeenCalled();
  });
});


describe('MusicService playback transitions', () => {
  it('rejects pausing when no track is actively playing', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      roomPlaybackState: {
        findUnique: jest.fn().mockResolvedValue({
          roomId: 'room-id', trackId: null, status: 'STOPPED', positionMs: 0,
          anchorAt: new Date(), playbackRate: 1, version: 0,
        }),
        upsert: jest.fn(),
      },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.commandPlayback('room-id', 'host-id', {
      action: 'PAUSE', expectedVersion: 0,
    })).rejects.toThrow('Only an active track can be paused');
    expect(tx.roomPlaybackState.upsert).not.toHaveBeenCalled();
  });

  it('rejects seeking beyond the selected track duration', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      roomPlaybackState: {
        findUnique: jest.fn().mockResolvedValue({
          roomId: 'room-id', trackId: 'track-a', status: 'PLAYING', positionMs: 0,
          anchorAt: new Date(), playbackRate: 1, version: 2,
        }),
        upsert: jest.fn(),
      },
      musicTrack: { findUnique: jest.fn().mockResolvedValue({ durationMs: 90_000 }) },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.commandPlayback('room-id', 'host-id', {
      action: 'SEEK', positionMs: 90_001, expectedVersion: 2,
    })).rejects.toThrow('Seek position exceeds the track duration');
    expect(tx.roomPlaybackState.upsert).not.toHaveBeenCalled();
  });
});


describe('MusicService concurrent playback commands', () => {
  it('allows only one command from the same playback version to commit', async () => {
    const state: { current: Record<string, unknown> | null } = { current: null };
    let tail = Promise.resolve();
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      roomPlaybackState: {
        findUnique: jest.fn(async () => state.current ? { ...state.current } : null),
        upsert: jest.fn(async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
          state.current = state.current
            ? { ...state.current, ...update, version: Number(state.current.version) + 1 }
            : { ...create };
          return { ...state.current };
        }),
      },
      roomQueueItem: {
        findMany: jest.fn().mockResolvedValue([
          { trackId: 'track-a', position: 0, votes: [{ value: 1 }] },
        ]),
      },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'HOST' }) },
      $transaction: jest.fn(async (work: (client: unknown) => Promise<unknown>) => {
        let release!: () => void;
        const previous = tail;
        tail = new Promise<void>(resolve => { release = resolve; });
        await previous;
        try { return await work(tx); } finally { release(); }
      }),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    const results = await Promise.allSettled([
      service.commandPlayback('room-id', 'host-id', { action: 'PLAY', expectedVersion: 0 }),
      service.commandPlayback('room-id', 'host-id', { action: 'PLAY', expectedVersion: 0 }),
    ]);

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    expect(state.current?.version).toBe(1);
    expect(tx.roomPlaybackState.upsert).toHaveBeenCalledTimes(1);
  });
});


describe('MusicService queue removal consistency', () => {
  it('rechecks ownership in the locked transaction and compacts positions', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomQueueItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'remove-me', roomId: 'room-id', addedById: 'member-id' }),
        delete: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([{ id: 'remaining-a' }, { id: 'remaining-b' }]),
        update: jest.fn().mockResolvedValue({}),
      },
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.removeQueueItem('room-id', 'remove-me', 'member-id')).resolves.toEqual({ success: true });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.roomQueueItem.delete).toHaveBeenCalledWith({ where: { id: 'remove-me' } });
    expect(tx.roomQueueItem.update).toHaveBeenCalledTimes(4);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
  });

  it('does not delete another member\'s queue item', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      roomQueueItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'item', roomId: 'room-id', addedById: 'other-user' }),
        delete: jest.fn(),
      },
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
    };
    const prisma = {
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.removeQueueItem('room-id', 'item', 'member-id')).rejects.toThrow(ForbiddenException);
    expect(tx.roomQueueItem.delete).not.toHaveBeenCalled();
  });
});

describe('MusicService upload byte validation', () => {
  const metadata = { title: 'Test upload', licenseConfirmed: true };
  const serviceWith = (storage = { save: jest.fn(), remove: jest.fn() }) =>
    new MusicService({} as never, storage as never, {} as never, {} as never);

  it('rejects a claimed file size that differs from the actual buffer length', async () => {
    const service = serviceWith();
    await expect(service.createUpload('user-id', {
      buffer: Buffer.from('ID3audio'), size: 999,
    }, metadata)).rejects.toThrow('Audio file size does not match its content');
  });

  it('rejects oversized content based on actual bytes before storage', async () => {
    const storage = { save: jest.fn(), remove: jest.fn() };
    const service = serviceWith(storage);
    const buffer = Buffer.alloc(25 * 1024 * 1024 + 1);
    buffer.write('ID3');
    await expect(service.createUpload('user-id', {
      buffer, size: buffer.length,
    }, metadata)).rejects.toThrow('Audio file exceeds the 25 MB limit');
    expect(storage.save).not.toHaveBeenCalled();
  });
});


describe('MusicService uploaded audio access control', () => {
  const upload = {
    id: 'track-id', provider: 'UPLOAD', uploadedById: 'owner-id',
    isAvailable: true, storageKey: 'private-audio.mp3',
    mimeType: 'audio/mpeg', fileSizeBytes: 128,
  };
  const makeService = (overrides: Record<string, unknown> = {}) => {
    const storage = { open: jest.fn().mockReturnValue({ pipe: jest.fn(), on: jest.fn() }) };
    const prisma = {
      musicTrack: { findUnique: jest.fn().mockResolvedValue(upload) },
      roomMember: { findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }) },
      roomQueueItem: { findFirst: jest.fn().mockResolvedValue({ id: 'queue-item' }) },
      roomPlaybackState: { findFirst: jest.fn().mockResolvedValue(null) },
      ...overrides,
    };
    return { service: new MusicService(prisma as never, storage as never, {} as never, {} as never), storage, prisma };
  };

  it('allows the upload owner to stream their own file', async () => {
    const { service, storage } = makeService();
    const result = await service.streamTrack('track-id', 'owner-id');
    expect(storage.open).toHaveBeenCalledWith('private-audio.mp3');
    expect(result.mimeType).toBe('audio/mpeg');
  });

  it('denies another user without room context', async () => {
    const { service, storage } = makeService();
    await expect(service.streamTrack('track-id', 'other-user')).rejects.toThrow('You cannot access this upload');
    expect(storage.open).not.toHaveBeenCalled();
  });

  it('denies a room member when the upload is neither queued nor playing', async () => {
    const { service, storage, prisma } = makeService({
      roomQueueItem: { findFirst: jest.fn().mockResolvedValue(null) },
      roomPlaybackState: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    await expect(service.streamTrack('track-id', 'other-user', 'room-id')).rejects.toThrow('This upload is not shared in this room');
    expect(prisma.roomMember.findUnique).toHaveBeenCalled();
    expect(storage.open).not.toHaveBeenCalled();
  });

  it('allows a room member to stream an upload shared in that room', async () => {
    const { service, storage } = makeService();
    await service.streamTrack('track-id', 'other-user', 'room-id');
    expect(storage.open).toHaveBeenCalledWith('private-audio.mp3');
  });

  it('denies users who are not members of the requested room', async () => {
    const { service, storage } = makeService({
      roomMember: { findUnique: jest.fn().mockResolvedValue(null) },
    });
    await expect(service.streamTrack('track-id', 'other-user', 'room-id')).rejects.toThrow('Room not found');
    expect(storage.open).not.toHaveBeenCalled();
  });
});


describe('MusicService artist catalogue', () => {
  it('lists only available uploads owned by the authenticated artist', async () => {
    const tracks = [{ id: 'track-1', title: 'First release' }];
    const prisma = { musicTrack: { findMany: jest.fn().mockResolvedValue(tracks) } };
    const service = new MusicService(prisma as never, {} as never, {} as never, {} as never);

    await expect(service.listArtistUploads('artist-user-id')).resolves.toEqual(tracks);
    expect(prisma.musicTrack.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: 'UPLOAD', uploadedById: 'artist-user-id', isAvailable: true },
      take: 100,
    }));
  });
});
