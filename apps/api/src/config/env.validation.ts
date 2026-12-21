import { z } from 'zod';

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
  if (result.data.NODE_ENV === 'production' && !result.data.RESEND_API_KEY) throw new Error('RESEND_API_KEY is required in production to send password reset emails');
  if (result.data.API_REPLICAS > 1 && result.data.SOCKET_IO_ADAPTER !== 'redis') {
    throw new Error('API_REPLICAS > 1 requires SOCKET_IO_ADAPTER=redis and sticky sessions (or websocket-only clients) at the load balancer');
  }
  return result.data;
}
