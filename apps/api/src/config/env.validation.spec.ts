import { validateEnvironment } from './env.validation';

describe('API deployment topology validation', () => {
  const required = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://localhost/orpheo',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };
  const previous = process.env.API_REPLICAS;

  afterAll(() => {
    if (previous === undefined) delete process.env.API_REPLICAS;
    else process.env.API_REPLICAS = previous;
  });

  it('defaults to a single API replica', () => {
    delete process.env.API_REPLICAS;
    expect(validateEnvironment(required).API_REPLICAS).toBe(1);
  });

  it('requires Resend credentials in production', () => {
    expect(() => validateEnvironment({ ...required, NODE_ENV: 'production' })).toThrow(/RESEND_API_KEY is required/);
  });

  it('requires the Artist Studio URL in production', () => {
    expect(() => validateEnvironment({
      ...required, NODE_ENV: 'production', RESEND_API_KEY: 're_test',
    })).toThrow(/ARTIST_WEB_URL is required/);
    expect(validateEnvironment({
      ...required, NODE_ENV: 'production', RESEND_API_KEY: 're_test', ARTIST_WEB_URL: 'https://artists.example.com',
    }).ARTIST_WEB_URL).toBe('https://artists.example.com');
  });

  it('allows multiple API replicas when the Redis socket adapter is configured', () => {
    process.env.API_REPLICAS = '2';
    expect(validateEnvironment({
      ...required,
      SOCKET_IO_ADAPTER: 'redis',
    }).API_REPLICAS).toBe(2);
  });
});

describe('Music storage validation', () => {
  const base = {
    DATABASE_URL: 'postgresql://localhost/orpheo',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };
  const s3 = {
    ...base,
    MUSIC_STORAGE_DRIVER: 's3',
    MUSIC_S3_ENDPOINT: 'http://127.0.0.1:8333',
    MUSIC_S3_BUCKET: 'orpheo-media',
    MUSIC_S3_ACCESS_KEY_ID: 'test-key',
    MUSIC_S3_SECRET_ACCESS_KEY: 'test-secret',
  };

  it('stays on local storage by default, including blank passthrough variables', () => {
    expect(validateEnvironment(base).MUSIC_STORAGE_DRIVER).toBe('local');
    expect(validateEnvironment({ ...base, MUSIC_STORAGE_DRIVER: '', MUSIC_S3_ENDPOINT: '' }).MUSIC_STORAGE_DRIVER).toBe('local');
  });

  it('requires complete S3 settings when enabled', () => {
    expect(() => validateEnvironment({ ...s3, MUSIC_S3_SECRET_ACCESS_KEY: '' })).toThrow(/MUSIC_S3_SECRET_ACCESS_KEY/);
    expect(validateEnvironment(s3).MUSIC_S3_URL_TTL_SECONDS).toBe(300);
  });

  it('requires HTTPS in production', () => {
    expect(() => validateEnvironment({
      ...s3, NODE_ENV: 'production', RESEND_API_KEY: 're_test', ARTIST_WEB_URL: 'https://artists.example.com',
    })).toThrow(/HTTPS/);
  });
});
