import type { Readable } from 'node:stream';

/** Application-owned boundary for private audio object storage. */
export const MUSIC_STORAGE = Symbol('MUSIC_STORAGE');

export interface MusicStoragePort {
  save(buffer: Buffer, extension: string): Promise<string>;
  open(key: string): Readable | Promise<Readable>;
  remove(key: string): Promise<void>;
}
