import { ArtistsService } from './artists.service';

describe('ArtistsService profile management', () => {
  const prisma = {
    artistProfile: { findUnique: jest.fn(), upsert: jest.fn() },
  };
  const service = new ArtistsService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('creates a profile for an approved artist when no profile exists', async () => {
    const profile = { userId: 'artist-1', stageName: 'Nova', city: 'Lahore', genres: ['Pop'] };
    prisma.artistProfile.upsert.mockResolvedValue(profile);

    await expect(service.upsertMyProfile('artist-1', {
      stageName: ' Nova ',
      city: ' Lahore ',
      genres: ['Pop', ' Pop ', ''],
      bio: '  Vocalist  ',
      instagramUrl: ' https://instagram.com/nova ',
    })).resolves.toEqual(profile);

    expect(prisma.artistProfile.upsert).toHaveBeenCalledWith({
      where: { userId: 'artist-1' },
      create: {
        userId: 'artist-1',
        stageName: 'Nova',
        city: 'Lahore',
        genres: ['Pop'],
        bio: 'Vocalist',
        instagramUrl: 'https://instagram.com/nova',
        spotifyUrl: null,
        youtubeUrl: null,
      },
      update: {
        stageName: 'Nova',
        city: 'Lahore',
        genres: ['Pop'],
        bio: 'Vocalist',
        instagramUrl: 'https://instagram.com/nova',
        spotifyUrl: null,
        youtubeUrl: null,
      },
    });
  });

  it('clears optional fields when the artist removes them', async () => {
    prisma.artistProfile.upsert.mockResolvedValue({ userId: 'artist-1', bio: null });
    await service.upsertMyProfile('artist-1', {
      stageName: 'Nova', city: 'Lahore', genres: [],
    });
    expect(prisma.artistProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ bio: null, instagramUrl: null, spotifyUrl: null, youtubeUrl: null }),
    }));
  });
});
