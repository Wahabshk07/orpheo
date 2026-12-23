import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { isMissingObject, S3ObjectStore } from '../storage/s3-object-store';
import type { MusicStoragePort } from './music-storage.port';
import { isSafeStorageKey, MusicStorageService } from './music-storage.service';

const objectKey = (key: string) => `music/${key}`;

/**
 * S3-compatible adapter. Keys keep the same opaque shape as the local adapter, and
 * reads fall back to local files so uploads made before the switch keep playing.
 */
export class S3MusicStorage implements MusicStoragePort {
  constructor(
    private readonly objects: S3ObjectStore,
    private readonly legacy: MusicStorageService,
  ) {}

  async save(buffer: Buffer, extension: string): Promise<string> {
    const key = `${randomUUID()}.${extension}`;
    await this.objects.put(objectKey(key), buffer);
    if (await this.objects.size(objectKey(key)) !== buffer.length) {
      await this.objects.remove(objectKey(key));
      throw new Error('Stored audio does not match the uploaded size');
    }
    return key;
  }

  async open(key: string): Promise<Readable> {
    if (!isSafeStorageKey(key)) throw new Error('Invalid storage key');
    try {
      return await this.objects.get(objectKey(key));
    } catch (error) {
      if (!isMissingObject(error)) throw error;
      if (await this.legacy.exists(key)) return this.legacy.open(key);
      throw new NotFoundException('Audio file not found');
    }
  }

  async remove(key: string): Promise<void> {
    if (!isSafeStorageKey(key)) return;
    await this.objects.remove(objectKey(key));
    await this.legacy.remove(key);
  }
}
