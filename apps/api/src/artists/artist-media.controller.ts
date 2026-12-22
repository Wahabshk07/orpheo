import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ArtistMediaService } from './artist-media.service';
import { CreateArtistAssetUploadDto } from './dto/create-artist-asset-upload.dto';
import { ArtistAccessGuard } from './guards/artist-access.guard';

type AuthRequest = Request & { user: { userId: string } };

/** Every route is scoped to the signed-in artist; object keys are never accepted or returned. */
@Controller('artists/me/assets')
@UseGuards(JwtAuthGuard, ArtistAccessGuard)
export class ArtistMediaController {
  constructor(private readonly media: ArtistMediaService) {}

  @Post()
  createUpload(@Req() request: AuthRequest, @Body() dto: CreateArtistAssetUploadDto) {
    return this.media.createUploadIntent(request.user.userId, dto);
  }

  @Get()
  list(@Req() request: AuthRequest) {
    return this.media.listAssets(request.user.userId);
  }

  @Post(':assetId/complete')
  complete(@Req() request: AuthRequest, @Param('assetId', ParseUUIDPipe) assetId: string) {
    return this.media.completeUpload(request.user.userId, assetId);
  }

  @Get(':assetId/download')
  download(@Req() request: AuthRequest, @Param('assetId', ParseUUIDPipe) assetId: string) {
    return this.media.createDownloadUrl(request.user.userId, assetId);
  }

  @Delete(':assetId')
  remove(@Req() request: AuthRequest, @Param('assetId', ParseUUIDPipe) assetId: string) {
    return this.media.deleteAsset(request.user.userId, assetId);
  }
}
