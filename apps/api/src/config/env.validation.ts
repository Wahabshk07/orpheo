import { z } from 'zod';

// Compose passes unset variables through as empty strings.
const optionalString = <T extends z.ZodType>(schema: T) => z.preprocess((value) => value === '' ? undefined : value, schema);

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_REPLICAS: z.coerce.number().int().min(1).default(1),
  SOCKET_IO_ADAPTER: z.enum(['redis']).default('redis'),
  METRICS_TOKEN: z.string().min(32).optional(),
  WEB_URL: z.string().url().default('http://localhost:3000'),
  ARTIST_WEB_URL: z.string().url().default('http://localhost:3001'),
  CORS_ORIGINS: z.string().optional().refine(
    (value) => !value || value.split(',').every((origin) => z.string().url().safeParse(origin.trim()).success),
    'CORS_ORIGINS must be a comma-separated list of valid URLs',
  ),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  MUSIC_STORAGE_DIR: z.string().min(1).default('.data/music'),
  MUSIC_STORAGE_DRIVER: optionalString(z.enum(['local', 's3']).default('local')),
  MUSIC_S3_ENDPOINT: optionalString(z.string().url().optional()),
  MUSIC_S3_REGION: optionalString(z.string().default('us-east-1')),
  MUSIC_S3_BUCKET: optionalString(z.string().min(3).max(63).optional()),
  MUSIC_S3_ACCESS_KEY_ID: optionalString(z.string().optional()),
  MUSIC_S3_SECRET_ACCESS_KEY: optionalString(z.string().optional()),
  MUSIC_S3_URL_TTL_SECONDS: optionalString(z.coerce.number().int().min(60).max(900).default(300)),
  ARTIST_MEDIA_MAX_UPLOAD_BYTES: optionalString(z.coerce.number().int().min(1024).max(500 * 1024 * 1024).default(50 * 1024 * 1024)),
  ARTIST_MEDIA_QUOTA_BYTES: optionalString(z.coerce.number().int().min(1024).default(1024 * 1024 * 1024)),
  YOUTUBE_API_KEY: z.string().optional(),
  AUDIUS_API_KEY: z.string().optional(),
  SPOTIFY_CLIENT_ID: z.string().optional(),
  SPOTIFY_CLIENT_SECRET: z.string().optional(),
  SPOTIFY_MARKET: z.string().length(2).default('PK'),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().min(3).default('Orpheo <onboarding@resend.dev>'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
});

export function validateEnvironment(config: Record<string, unknown>) {
  // Explicit input must win over the ambient process environment so callers and tests
  // can validate a specific deployment configuration deterministically.
  const source = { ...process.env, ...config };
  const result = environmentSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`).join('; ');
    throw new Error(`API environment validation failed: ${issues}`);
  }
  if (result.data.NODE_ENV === 'production' && !result.data.RESEND_API_KEY) throw new Error('RESEND_API_KEY is required in production to send account emails');
  if (result.data.NODE_ENV === 'production' && !source.ARTIST_WEB_URL) throw new Error('ARTIST_WEB_URL is required in production to send artist email verification links');
  if (result.data.MUSIC_STORAGE_DRIVER === 's3') {
    const missing = (['MUSIC_S3_ENDPOINT', 'MUSIC_S3_BUCKET', 'MUSIC_S3_ACCESS_KEY_ID', 'MUSIC_S3_SECRET_ACCESS_KEY'] as const)
      .filter((name) => !result.data[name]);
    if (missing.length) throw new Error(`MUSIC_STORAGE_DRIVER=s3 requires: ${missing.join(', ')}`);
    if (result.data.NODE_ENV === 'production' && !result.data.MUSIC_S3_ENDPOINT?.startsWith('https://')) {
      throw new Error('MUSIC_S3_ENDPOINT must use HTTPS in production');
    }
  }
  if (result.data.API_REPLICAS > 1 && result.data.SOCKET_IO_ADAPTER !== 'redis') {
    throw new Error('API_REPLICAS > 1 requires SOCKET_IO_ADAPTER=redis and sticky sessions (or websocket-only clients) at the load balancer');
  }
  return result.data;
}
