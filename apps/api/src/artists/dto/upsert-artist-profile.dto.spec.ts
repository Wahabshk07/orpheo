import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpsertArtistProfileDto } from './upsert-artist-profile.dto';

describe('UpsertArtistProfileDto', () => {
  it('accepts blank optional fields and trims valid profile data', async () => {
    const dto = plainToInstance(UpsertArtistProfileDto, {
      stageName: ' Nova ',
      city: ' Lahore ',
      genres: [' Pop ', 'R&B'],
      bio: '',
      instagramUrl: '',
      spotifyUrl: '',
      youtubeUrl: '',
    });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.stageName).toBe('Nova');
    expect(dto.city).toBe('Lahore');
    expect(dto.genres).toEqual(['Pop', 'R&B']);
    expect(dto.bio).toBeUndefined();
    expect(dto.instagramUrl).toBeUndefined();
    expect(dto.spotifyUrl).toBeUndefined();
    expect(dto.youtubeUrl).toBeUndefined();
  });

  it('rejects more than twelve genres', async () => {
    const dto = plainToInstance(UpsertArtistProfileDto, {
      stageName: 'Nova',
      city: 'Lahore',
      genres: Array.from({ length: 13 }, (_, index) => `Genre ${index}`),
    });
    expect((await validate(dto)).some((error) => error.property === 'genres')).toBe(true);
  });

  it('rejects malformed social profile URLs', async () => {
    const dto = plainToInstance(UpsertArtistProfileDto, {
      stageName: 'Nova',
      city: 'Lahore',
      genres: [],
      instagramUrl: 'not-a-url',
    });
    expect((await validate(dto)).some((error) => error.property === 'instagramUrl')).toBe(true);
  });
});
