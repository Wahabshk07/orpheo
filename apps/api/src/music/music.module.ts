import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { MusicController } from './music.controller';
import { MusicService } from './music.service';
import { MusicStorageService } from './music-storage.service';
import { MUSIC_STORAGE } from './music-storage.port';
import { S3MusicStorage } from './s3-music-storage.service';
import { S3ObjectStore } from '../storage/s3-object-store';
import { MusicProviderRegistry } from './music-provider.registry';
import { RoyaltyFreeAdapter } from './royalty-free.adapter';
import { UploadAdapter } from './upload.adapter';
import { AudiusAdapter, SpotifyAdapter, YouTubeAdapter } from './external-music.adapters';
import { MusicGateway } from './music.gateway';
import { MusicCatalogCacheService } from './music-catalog-cache.service';
import { SocialModule } from '../social/social.module';

@Module({
  imports: [SocialModule, JwtModule.registerAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService) => ({ secret: config.getOrThrow<string>('JWT_ACCESS_SECRET') }),
  })],
  controllers: [MusicController],
  providers: [
    MusicService, MusicStorageService, S3ObjectStore,
    {
      provide: MUSIC_STORAGE,
      useFactory: (config: ConfigService, local: MusicStorageService, objects: S3ObjectStore) =>
        config.get<string>('MUSIC_STORAGE_DRIVER') === 's3' ? new S3MusicStorage(objects, local) : local,
      inject: [ConfigService, MusicStorageService, S3ObjectStore],
    },
    MusicGateway, MusicCatalogCacheService, RoyaltyFreeAdapter, UploadAdapter, YouTubeAdapter, SpotifyAdapter, AudiusAdapter,
    {
      provide: MusicProviderRegistry,
      useFactory: (royalty: RoyaltyFreeAdapter, upload: UploadAdapter, youtube: YouTubeAdapter, spotify: SpotifyAdapter, audius: AudiusAdapter) => new MusicProviderRegistry([royalty, upload, youtube, spotify, audius]),
      inject: [RoyaltyFreeAdapter, UploadAdapter, YouTubeAdapter, SpotifyAdapter, AudiusAdapter],
    },
  ],
  exports: [MusicService, MusicProviderRegistry, S3ObjectStore],
})
export class MusicModule {}
