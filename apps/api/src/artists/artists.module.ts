import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ArtistsController } from './artists.controller';
import { ArtistsService } from './artists.service';
import { ArtistMediaController } from './artist-media.controller';
import { ArtistMediaService } from './artist-media.service';
import { S3ObjectStore } from '../storage/s3-object-store';
import { ArtistAccessGuard } from './guards/artist-access.guard';
import { OperatorGuard } from './guards/operator.guard';

@Module({
  imports: [AuthModule],
  controllers: [ArtistsController, ArtistMediaController],
  providers: [ArtistsService, ArtistMediaService, S3ObjectStore, ArtistAccessGuard, OperatorGuard],
})
export class ArtistsModule {}