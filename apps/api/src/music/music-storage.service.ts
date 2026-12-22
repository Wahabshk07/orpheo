import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, promises as fs } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ReadStream } from 'node:fs';
import type { MusicStoragePort } from './music-storage.port';

export function isSafeStorageKey(key: string): boolean {
  return key === key.split(/[\\/]/).pop() && !key.includes('..');
}

@Injectable()
export class MusicStorageService implements OnModuleInit, MusicStoragePort {
  private root = '';

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    this.root = resolve(this.config.get<string>('MUSIC_STORAGE_DIR') ?? '.data/music');
    await fs.mkdir(this.root, { recursive: true });
  }

  async save(buffer: Buffer, extension: string): Promise<string> {
    const key = `${randomUUID()}.${extension}`;
    await fs.writeFile(join(this.root, key), buffer, { flag: 'wx', mode: 0o600 });
    return key;
  }

  open(key: string): ReadStream {
    if (!isSafeStorageKey(key)) throw new Error('Invalid storage key');
    return createReadStream(join(this.root, key));
  }

  async exists(key: string): Promise<boolean> {
    if (!isSafeStorageKey(key)) return false;
    return fs.access(join(this.root, key)).then(() => true, () => false);
  }

  async remove(key: string): Promise<void> {
    if (!isSafeStorageKey(key)) return;
    await fs.rm(join(this.root, key), { force: true });
  }
}
