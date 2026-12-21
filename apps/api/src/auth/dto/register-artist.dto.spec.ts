import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterArtistDto } from './register-artist.dto';

const validRegistration = {
  email: '  Artist@Example.com ',
  password: 'a-secure-password',
  displayName: '  Artist Name  ',
  stageName: '  Stage Name  ',
  city: '  Lahore  ',
  genres: [' Pop ', 'R&B'],
};

describe('RegisterArtistDto', () => {
  it('normalizes registration identity and artist metadata', async () => {
    const dto = plainToInstance(RegisterArtistDto, validRegistration);
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.email).toBe('artist@example.com');
    expect(dto.displayName).toBe('Artist Name');
    expect(dto.stageName).toBe('Stage Name');
    expect(dto.city).toBe('Lahore');
    expect(dto.genres).toEqual(['Pop', 'R&B']);
  });

  it('rejects empty, missing or excessive genre selections', async () => {
    for (const genres of [[], ['   '], Array.from({ length: 13 }, (_, index) => `Genre ${index}`)]) {
      const dto = plainToInstance(RegisterArtistDto, { ...validRegistration, genres });
      expect((await validate(dto)).some((error) => error.property === 'genres')).toBe(true);
    }
  });

  it('rejects malformed social links and trims blank optional values', async () => {
    const invalid = plainToInstance(RegisterArtistDto, {
      ...validRegistration,
      instagramUrl: 'not-a-url',
    });
    expect((await validate(invalid)).some((error) => error.property === 'instagramUrl')).toBe(true);

    const blank = plainToInstance(RegisterArtistDto, {
      ...validRegistration,
      bio: '  ',
      spotifyUrl: '  ',
    });
    expect(await validate(blank)).toHaveLength(0);
    expect(blank.bio).toBeUndefined();
    expect(blank.spotifyUrl).toBeUndefined();
  });

  it('enforces password and bounded profile fields', async () => {
    const dto = plainToInstance(RegisterArtistDto, {
      ...validRegistration,
      password: 'short',
      stageName: 'x'.repeat(81),
    });
    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'password')).toBe(true);
    expect(errors.some((error) => error.property === 'stageName')).toBe(true);
  });
});
