import {
  CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';

export function isMissingObject(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NoSuchKey' || name === 'NotFound';
}

/** Thin client for one private S3-compatible bucket. Inert unless MUSIC_STORAGE_DRIVER=s3. */
@Injectable()
export class S3ObjectStore implements OnModuleDestroy {
  private readonly client?: S3Client;
  private readonly bucket: string = '';
  readonly urlTtlSeconds: number;

  constructor(config: ConfigService) {
    this.urlTtlSeconds = Number(config.get('MUSIC_S3_URL_TTL_SECONDS') ?? 300);
    if (config.get<string>('MUSIC_STORAGE_DRIVER') !== 's3') return;
    this.bucket = config.getOrThrow<string>('MUSIC_S3_BUCKET');
    this.client = new S3Client({
      endpoint: config.getOrThrow<string>('MUSIC_S3_ENDPOINT'),
      region: config.get<string>('MUSIC_S3_REGION') ?? 'us-east-1',
      forcePathStyle: true,
      // The SDK's default CRC32 trailers are not supported by every S3-compatible server.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: config.getOrThrow<string>('MUSIC_S3_ACCESS_KEY_ID'),
        secretAccessKey: config.getOrThrow<string>('MUSIC_S3_SECRET_ACCESS_KEY'),
      },
    });
  }

  get enabled(): boolean {
    return Boolean(this.client);
  }

  async put(key: string, body: Buffer): Promise<void> {
    const sha256 = createHash('sha256').update(body).digest('base64');
    await this.requireClient().send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: body, ChecksumSHA256: sha256, Metadata: { sha256 },
    }));
  }

  async size(key: string): Promise<number | undefined> {
    const head = await this.requireClient().send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
    return head.ContentLength;
  }

  async get(key: string): Promise<Readable> {
    const result = await this.requireClient().send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return result.Body as Readable;
  }

  async copy(sourceKey: string, targetKey: string): Promise<void> {
    await this.requireClient().send(new CopyObjectCommand({
      Bucket: this.bucket, Key: targetKey, CopySource: `${this.bucket}/${sourceKey}`,
    }));
  }

  async remove(key: string): Promise<void> {
    await this.requireClient().send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /** Content type and length are signed, so the grant cannot be used for a different payload size. */
  presignPut(key: string, contentType: string, contentLength: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: contentLength,
    });
    return getSignedUrl(this.requireClient(), command, {
      expiresIn: this.urlTtlSeconds,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
  }

  presignGet(key: string, fileName: string, contentType: string): Promise<string> {
    const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentType: contentType,
      ResponseContentDisposition: `attachment; filename="${ascii}"`,
    });
    return getSignedUrl(this.requireClient(), command, { expiresIn: this.urlTtlSeconds });
  }

  onModuleDestroy() {
    this.client?.destroy();
  }

  private requireClient(): S3Client {
    if (!this.client) throw new ServiceUnavailableException('Private media storage is not configured.');
    return this.client;
  }
}
