import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MusicModule } from '../music/music.module';
import { ArtistsController } from './artists.controller';
import { ArtistsService } from './artists.service';
import { ArtistMediaController } from './artist-media.controller';
import { ArtistMediaService } from './artist-media.service';
import { ArtistAccessGuard } from './guards/artist-access.guard';
import { OperatorGuard } from './guards/operator.guard';

@Module({
  imports: [AuthModule, MusicModule],
  controllers: [ArtistsController, ArtistMediaController],
  providers: [ArtistsService, ArtistMediaService, ArtistAccessGuard, OperatorGuard],
})
export class ArtistsModule {}
