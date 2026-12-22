import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { S3ObjectStore } from '../storage/s3-object-store';
import type { MusicStoragePort } from './music-storage.port';
import { MusicStorageService } from './music-storage.service';
import { S3MusicStorage } from './s3-music-storage.service';

// S3 cases run only against a real gateway: see docs/private-audio-storage.md.
const endpoint = process.env.TEST_S3_ENDPOINT;
const env: Record<string, string | undefined> = {
  MUSIC_STORAGE_DRIVER: 's3',
  MUSIC_S3_ENDPOINT: endpoint,
  MUSIC_S3_BUCKET: process.env.TEST_S3_BUCKET,
  MUSIC_S3_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID,
  MUSIC_S3_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY,
};

const read = async (stream: Readable) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
};

let root: string;
let local: MusicStorageService;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'orpheo-storage-'));
  local = new MusicStorageService({ get: () => root } as never);
  await local.onModuleInit();
});
afterAll(() => rm(root, { recursive: true, force: true }));

function contract(create: () => MusicStoragePort) {
  it('round-trips and removes an object', async () => {
    const storage = create();
    const key = await storage.save(Buffer.from('ID3 contract'), 'mp3');
    expect(await read(await storage.open(key))).toBe('ID3 contract');
    await storage.remove(key);
    await storage.remove(key);
    await expect(async () => read(await storage.open(key))).rejects.toThrow();
  });

  it('rejects traversal keys', async () => {
    await expect(async () => create().open('../secret.mp3')).rejects.toThrow('Invalid storage key');
  });
}

describe('MusicStoragePort contract: local filesystem', () => contract(() => local));

(endpoint ? describe : describe.skip)('MusicStoragePort contract: S3-compatible', () => {
  const objects = new S3ObjectStore({ get: (name: string) => env[name], getOrThrow: (name: string) => env[name] } as never);
  afterAll(() => objects.onModuleDestroy());
  contract(() => new S3MusicStorage(objects, local));

  it('uses a gateway that rejects bytes not matching the declared SHA-256', async () => {
    const client = new S3Client({
      endpoint,
      region: 'us-east-1',
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      credentials: { accessKeyId: env.MUSIC_S3_ACCESS_KEY_ID!, secretAccessKey: env.MUSIC_S3_SECRET_ACCESS_KEY! },
    });
    await expect(client.send(new PutObjectCommand({
      Bucket: env.MUSIC_S3_BUCKET,
      Key: 'contract/bad-checksum',
      Body: Buffer.from('actual bytes'),
      ChecksumSHA256: createHash('sha256').update('other bytes').digest('base64'),
    }))).rejects.toThrow();
    client.destroy();
  });

  it('keeps serving files uploaded before the switch to S3', async () => {
    const key = await local.save(Buffer.from('ID3 legacy'), 'mp3');
    expect(await read(await new S3MusicStorage(objects, local).open(key))).toBe('ID3 legacy');
  });
});
