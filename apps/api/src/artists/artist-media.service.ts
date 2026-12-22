import {
  BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ArtistAsset } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { detectAudio } from '../music/detect-audio';
import { isMissingObject, S3ObjectStore } from '../storage/s3-object-store';
import { CreateArtistAssetUploadDto } from './dto/create-artist-asset-upload.dto';

const MAX_PENDING_UPLOADS = 10;
const STALE_GRACE_MS = 60 * 60_000;

/** The only key a client grant can write to. It is never served. */
const incomingKey = (asset: { id: string; ownerUserId: string }) => `incoming/${asset.ownerUserId}/${asset.id}`;

@Injectable()
export class ArtistMediaService {
  private readonly maxUploadBytes: number;
  private readonly quotaBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly objects: S3ObjectStore,
    config: ConfigService,
  ) {
    this.maxUploadBytes = Number(config.get('ARTIST_MEDIA_MAX_UPLOAD_BYTES') ?? 50 * 1024 * 1024);
    this.quotaBytes = Number(config.get('ARTIST_MEDIA_QUOTA_BYTES') ?? 1024 * 1024 * 1024);
  }

  async createUploadIntent(userId: string, dto: CreateArtistAssetUploadDto) {
    this.requireStorage();
    if (dto.sizeBytes > this.maxUploadBytes) {
      throw new BadRequestException(`Audio files must be ${this.maxUploadBytes} bytes or smaller.`);
    }
    await this.removeStaleUploads(userId);

    const id = randomUUID();
    const asset = await this.prisma.$transaction(async (tx) => {
      // Serialises quota checks for one artist across API instances.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const usage = await tx.artistAsset.aggregate({
        where: { ownerUserId: userId, status: { not: 'FAILED' } }, _sum: { sizeBytes: true },
      });
      if (Number(usage._sum.sizeBytes ?? 0) + dto.sizeBytes > this.quotaBytes) {
        throw new ConflictException('This upload would exceed your storage quota.');
      }
      const pending = await tx.artistAsset.count({ where: { ownerUserId: userId, status: 'PENDING_UPLOAD' } });
      if (pending >= MAX_PENDING_UPLOADS) throw new ConflictException('Finish or delete your pending uploads first.');
      return tx.artistAsset.create({
        data: {
          id,
          ownerUserId: userId,
          storageKey: `artists/${userId}/assets/${id}`,
          originalName: this.safeFileName(dto.fileName),
          mimeType: dto.mimeType,
          sizeBytes: BigInt(dto.sizeBytes),
          checksumSha256: dto.checksumSha256,
        },
      });
    });

    const url = await this.objects.presignPut(incomingKey(asset), dto.mimeType, dto.sizeBytes);
    return {
      asset: this.serialize(asset),
      upload: { method: 'PUT', url, headers: { 'Content-Type': dto.mimeType }, expiresIn: this.objects.urlTtlSeconds },
    };
  }

  async completeUpload(userId: string, assetId: string) {
    this.requireStorage();
    const asset = await this.findOwnedAsset(userId, assetId);
    if (asset.status === 'READY') return this.serialize(asset);
    if (asset.status !== 'PENDING_UPLOAD') throw new ConflictException('This upload failed. Start a new upload.');

    const source = incomingKey(asset);
    // A fresh key per attempt: verified bytes can never be overwritten by the upload grant or a parallel call.
    const target = `${asset.storageKey}/${randomUUID()}`;
    let sizeMatches: boolean;
    try {
      sizeMatches = await this.objects.size(source) === Number(asset.sizeBytes);
      if (sizeMatches) await this.objects.copy(source, target);
    } catch (error) {
      if (!isMissingObject(error)) throw error;
      const current = await this.findOwnedAsset(userId, assetId);
      if (current.status === 'READY') return this.serialize(current);
      throw new BadRequestException('The audio upload is not available yet. Finish uploading and try again.');
    }

    if (!sizeMatches || !await this.matchesDeclaration(target, asset)) {
      await this.prisma.artistAsset.updateMany({
        where: { id: asset.id, status: 'PENDING_UPLOAD' }, data: { status: 'FAILED' },
      });
      await Promise.all([this.objects.remove(source), this.objects.remove(target)]);
      throw new BadRequestException('The uploaded audio could not be verified. Please upload the file again.');
    }

    const { count } = await this.prisma.artistAsset.updateMany({
      where: { id: asset.id, ownerUserId: userId, status: 'PENDING_UPLOAD' },
      data: { status: 'READY', storageKey: target },
    });
    // Zero rows: another call finished first, or the asset was deleted meanwhile.
    if (!count) await this.objects.remove(target);
    else await this.objects.remove(source);
    return this.serialize(await this.findOwnedAsset(userId, assetId));
  }

  async listAssets(userId: string) {
    const items = await this.prisma.artistAsset.findMany({
      where: { ownerUserId: userId }, orderBy: { createdAt: 'desc' }, take: 100,
    });
    return { items: items.map((item) => this.serialize(item)) };
  }

  async createDownloadUrl(userId: string, assetId: string) {
    this.requireStorage();
    const asset = await this.findOwnedAsset(userId, assetId);
    if (asset.status !== 'READY') throw new ConflictException('This audio file is not ready to download.');
    const url = await this.objects.presignGet(asset.storageKey, asset.originalName, asset.mimeType);
    return { url, expiresIn: this.objects.urlTtlSeconds };
  }

  async deleteAsset(userId: string, assetId: string) {
    this.requireStorage();
    const asset = await this.findOwnedAsset(userId, assetId);
    await this.removeAsset(asset);
    return { id: asset.id, deleted: true };
  }

  /** Objects go first: if storage fails, the row survives and deletion can be retried. */
  private async removeAsset(asset: ArtistAsset) {
    await this.objects.remove(incomingKey(asset));
    await this.objects.remove(asset.storageKey);
    await this.prisma.artistAsset.deleteMany({ where: { id: asset.id } });
  }

  private async removeStaleUploads(userId: string) {
    const cutoff = new Date(Date.now() - this.objects.urlTtlSeconds * 1000 - STALE_GRACE_MS);
    const stale = await this.prisma.artistAsset.findMany({
      where: { ownerUserId: userId, status: { not: 'READY' }, createdAt: { lt: cutoff } }, take: 20,
    });
    for (const asset of stale) await this.removeAsset(asset);
  }

  private async matchesDeclaration(key: string, asset: ArtistAsset): Promise<boolean> {
    const hash = createHash('sha256');
    let header = Buffer.alloc(0);
    let size = 0;
    for await (const chunk of await this.objects.get(key)) {
      const bytes = chunk as Buffer;
      hash.update(bytes);
      size += bytes.length;
      if (header.length < 12) header = Buffer.concat([header, bytes.subarray(0, 12 - header.length)]);
    }
    return size === Number(asset.sizeBytes)
      && hash.digest('base64') === asset.checksumSha256
      && detectAudio(header)?.mime === asset.mimeType;
  }

  private async findOwnedAsset(userId: string, assetId: string) {
    const asset = await this.prisma.artistAsset.findFirst({ where: { id: assetId, ownerUserId: userId } });
    if (!asset) throw new NotFoundException('Audio file not found.');
    return asset;
  }

  private requireStorage() {
    if (!this.objects.enabled) throw new ServiceUnavailableException('Private media storage is not configured.');
  }

  private safeFileName(value: string) {
    // eslint-disable-next-line no-control-regex
    const name = value.replace(/\\/g, '/').split('/').pop()?.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return (name || 'audio').slice(0, 255);
  }

  private serialize(asset: ArtistAsset) {
    return {
      id: asset.id,
      fileName: asset.originalName,
      mimeType: asset.mimeType,
      sizeBytes: Number(asset.sizeBytes),
      checksumSha256: asset.checksumSha256,
      status: asset.status,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
    };
  }
}
