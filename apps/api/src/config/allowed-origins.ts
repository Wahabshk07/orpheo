export function getAllowedOrigins(): string[] {
  const configured = [
    process.env.WEB_URL,
    process.env.ARTIST_WEB_URL,
    ...(process.env.CORS_ORIGINS?.split(',') ?? []),
  ];
  return [...new Set(configured.map((origin) => origin?.trim()).filter((origin): origin is string => Boolean(origin)))];
}

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return getAllowedOrigins().includes(origin);
}
