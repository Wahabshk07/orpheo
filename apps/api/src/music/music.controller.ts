import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Req, Res,
  UploadedFile, UseGuards, UseInterceptors, BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response, Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MusicService } from './music.service';
import { MusicSearchDto } from './dto/music-search.dto';
import { AddQueueItemDto } from './dto/add-queue-item.dto';
import { PlaybackCommandDto } from './dto/playback-command.dto';
import { SocialService } from '../social/social.service';

type AuthRequest = Request & { user: { userId: string } };
type UploadedAudioFile = { buffer: Buffer; size: number };

@Controller()
@UseGuards(JwtAuthGuard)
export class MusicController {
  constructor(private readonly music: MusicService, private readonly social: SocialService) {}

  @Get('music/providers')
  providers() {
    return this.music.availableProviders();
  }

  @Get('music/tracks')
  async search(@Query() query: MusicSearchDto, @Req() req: AuthRequest) {
    await this.social.throttleMusicSearch(req.user.userId);
    return this.music.search(query, req.user.userId);
  }

  @Post('music/uploads')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }))
  upload(
    @UploadedFile() file: UploadedAudioFile,
    @Body('title') title: string,
    @Body('artist') artist: string,
    @Body('licenseConfirmed') licenseConfirmed: string,
    @Req() req: AuthRequest,
  ) {
    if (!title?.trim() || title.length > 200) throw new BadRequestException('A title of up to 200 characters is required');
    return this.social.throttleUpload(req.user.userId).then(() => this.music.createUpload(req.user.userId, file, {
      title, artist, licenseConfirmed: licenseConfirmed === 'true',
    }));
  }

  @Get('music/tracks/:trackId/audio')
  async stream(@Param('trackId', ParseUUIDPipe) trackId: string, @Req() req: AuthRequest, @Res() res: Response) {
    const audio = await this.music.streamTrack(trackId, req.user.userId);
    res.setHeader('Content-Type', audio.mimeType);
    if (audio.size !== undefined) res.setHeader('Content-Length', audio.size);
    res.setHeader('Cache-Control', 'private, no-store');
    audio.stream.on('error', () => { if (!res.headersSent) res.status(404); res.end(); });
    res.on('close', () => audio.stream.destroy());
    audio.stream.pipe(res);
  }

  @Get('rooms/:roomId/music/tracks/:trackId/audio')
  async streamRoomTrack(@Param('roomId', ParseUUIDPipe) roomId: string, @Param('trackId', ParseUUIDPipe) trackId: string, @Req() req: AuthRequest, @Res() res: Response) {
    const audio = await this.music.streamTrack(trackId, req.user.userId, roomId);
    res.setHeader('Content-Type', audio.mimeType);
    if (audio.size !== undefined) res.setHeader('Content-Length', audio.size);
    res.setHeader('Cache-Control', 'private, no-store');
    audio.stream.on('error', () => { if (!res.headersSent) res.status(404); res.end(); });
    res.on('close', () => audio.stream.destroy());
    audio.stream.pipe(res);
  }

  @Get('rooms/:roomId/queue')
  async queue(@Param('roomId', ParseUUIDPipe) roomId: string, @Req() req: AuthRequest) {
    await this.social.throttleQueueRead(roomId, req.user.userId);
    return this.music.getQueue(roomId, req.user.userId);
  }

  @Post('rooms/:roomId/queue')
  async addQueue(@Param('roomId', ParseUUIDPipe) roomId: string, @Req() req: AuthRequest, @Body() dto: AddQueueItemDto) {
    await this.social.throttleQueueWrite(roomId, req.user.userId);
    return this.music.addQueueItem(roomId, req.user.userId, dto.trackId);
  }

  @Delete('rooms/:roomId/queue/:itemId')
  async removeQueue(@Param('roomId', ParseUUIDPipe) roomId: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Req() req: AuthRequest) {
    await this.social.throttleQueueWrite(roomId, req.user.userId);
    return this.music.removeQueueItem(roomId, itemId, req.user.userId);
  }

  @Get('rooms/:roomId/playback')
  async playback(@Param('roomId', ParseUUIDPipe) roomId: string, @Req() req: AuthRequest) {
    await this.social.throttlePlaybackRead(roomId, req.user.userId);
    return this.music.getPlayback(roomId, req.user.userId);
  }

  @Post('rooms/:roomId/playback')
  async command(@Param('roomId', ParseUUIDPipe) roomId: string, @Req() req: AuthRequest, @Body() dto: PlaybackCommandDto) {
    await this.social.throttlePlayback(roomId, req.user.userId);
    return this.music.commandPlayback(roomId, req.user.userId, dto);
  }
}
