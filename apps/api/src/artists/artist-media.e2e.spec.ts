import 'reflect-metadata';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NestFactory } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaService } from '../database/prisma.service';

// Needs PostgreSQL, Redis and a real S3 gateway: see docs/private-audio-storage.md.
const endpoint = process.env.TEST_S3_ENDPOINT;

(endpoint ? describe : describe.skip)('Artist private media HTTP flow (S3 integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const userIds: string[] = [];
  const previous = { ...process.env };
  const wav = Buffer.concat([Buffer.from('RIFF\x24\0\0\0WAVEfmt ', 'latin1'), Buffer.alloc(2048, 7)]);
  const sha256 = (body: Buffer) => createHash('sha256').update(body).digest('base64');
  const intent = { fileName: 'take 1.wav', mimeType: 'audio/wav', sizeBytes: wav.length, checksumSha256: sha256(wav) };

  beforeAll(async () => {
    Object.assign(process.env, {
      MUSIC_STORAGE_DRIVER: 's3',
      MUSIC_S3_ENDPOINT: endpoint,
      MUSIC_S3_BUCKET: process.env.TEST_S3_BUCKET,
      MUSIC_S3_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID,
      MUSIC_S3_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY,
      ARTIST_MEDIA_QUOTA_BYTES: String(wav.length * 3),
    });
    // ConfigModule reads the environment on import, so import after setting it.
    const { AppModule } = await import('../app.module');
    app = await NestFactory.create(AppModule, { logger: ['error'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    await app?.close();
    process.env = previous;
  });

  async function account(approved: boolean) {
    const user = await prisma.user.create({
      data: {
        email: `media-${randomUUID()}@example.com`,
        passwordHash: 'unused',
        roles: approved ? ['LISTENER', 'ARTIST'] : ['LISTENER'],
        artistApplication: { create: { status: approved ? 'APPROVED' : 'PENDING_REVIEW' } },
        sessions: { create: { tokenHash: sha256(Buffer.from(randomUUID())).padEnd(64, '0'), expiresAt: new Date(Date.now() + 3_600_000) } },
      },
      include: { sessions: true },
    });
    userIds.push(user.id);
    const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET });
    const token = jwt.sign({ sub: user.id, email: user.email, sid: user.sessions[0].id }, { expiresIn: '5m' });
    return { id: user.id, auth: { Authorization: `Bearer ${token}` } };
  }

  const api = () => request(app.getHttpServer());
  const start = async (auth: Record<string, string>) =>
    (await api().post('/artists/me/assets').set(auth).send(intent).expect(201)).body;
  const put = (url: string, body: Buffer) =>
    fetch(url, { method: 'PUT', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(body) });

  it('requires a signed-in, approved artist', async () => {
    await api().get('/artists/me/assets').expect(401);
    const pending = await account(false);
    await api().post('/artists/me/assets').set(pending.auth).send(intent).expect(403);
  });

  it('uploads, verifies, downloads and deletes, isolated per artist', async () => {
    const owner = await account(true);
    const other = await account(true);
    const { asset, upload } = await start(owner.auth);
    const path = `/artists/me/assets/${asset.id}`;

    await api().post(`${path}/complete`).set(owner.auth).expect(400);
    expect((await put(upload.url, Buffer.concat([wav, wav]))).ok).toBe(false);
    expect((await put(upload.url, wav)).status).toBe(200);
    await api().post(`${path}/complete`).set(other.auth).expect(404);
    const completions = await Promise.all([1, 2].map(() => api().post(`${path}/complete`).set(owner.auth)));
    expect(completions.map((response) => response.body.status)).toEqual(['READY', 'READY']);

    await api().get(`${path}/download`).set(other.auth).expect(404);
    await api().delete(path).set(other.auth).expect(404);
    expect((await api().get('/artists/me/assets').set(other.auth).expect(200)).body.items).toEqual([]);

    // Replaying the still-valid upload grant must not change the verified file.
    await put(upload.url, Buffer.alloc(wav.length, 1));
    const { url } = (await api().get(`${path}/download`).set(owner.auth).expect(200)).body;
    const downloaded = await fetch(url);
    expect(downloaded.headers.get('content-disposition')).toBe('attachment; filename="take 1.wav"');
    expect(sha256(Buffer.from(await downloaded.arrayBuffer()))).toBe(intent.checksumSha256);
    expect((await fetch(url.split('?')[0])).status).toBe(403);
    expect((await fetch(url.replace(/X-Amz-Signature=\w{4}/, 'X-Amz-Signature=0000'))).status).toBe(403);

    await api().delete(path).set(owner.auth).expect(200);
    expect((await fetch(url)).status).toBe(404);
  });

  it('fails an upload whose bytes do not match the declared checksum', async () => {
    const owner = await account(true);
    const { asset, upload } = await start(owner.auth);
    await put(upload.url, Buffer.alloc(wav.length, 1));
    await api().post(`/artists/me/assets/${asset.id}/complete`).set(owner.auth).expect(400);
    await api().post(`/artists/me/assets/${asset.id}/complete`).set(owner.auth).expect(409);
    await api().get(`/artists/me/assets/${asset.id}/download`).set(owner.auth).expect(409);
  });

  it('enforces the quota under concurrent requests and rejects client object keys', async () => {
    const owner = await account(true);
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => api().post('/artists/me/assets').set(owner.auth).send(intent)));
    expect(results.map((response) => response.status).sort()).toEqual([201, 201, 201, 409, 409]);
    await api().post('/artists/me/assets').set(owner.auth).send({ ...intent, storageKey: 'artists/x' }).expect(400);
  });
});
