import { BadRequestException, Body, Controller, Get, Headers, Ip, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { LoginDto } from '../auth/dto/login.dto';
import { RegisterArtistDto } from '../auth/dto/register-artist.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { isAllowedOrigin } from '../config/allowed-origins';
import { ArtistAccessGuard } from './guards/artist-access.guard';
import { OperatorGuard } from './guards/operator.guard';
import { ReviewArtistApplicationDto } from './dto/review-artist-application.dto';
import { ListArtistApplicationsDto } from './dto/list-artist-applications.dto';
import { ArtistsService } from './artists.service';
import { MusicService } from '../music/music.service';
import { RespondArtistInformationDto } from './dto/respond-artist-information.dto';
import { UpsertArtistProfileDto } from './dto/upsert-artist-profile.dto';
import { VerifyEmailDto } from '../auth/dto/verify-email.dto';

const REFRESH_COOKIE = 'orpheo_artist_refresh';
type AuthRequest = Request & { user: { userId: string } };

@Controller('artists')
export class ArtistsController {
  constructor(private readonly artists: ArtistsService, private readonly auth: AuthService, private readonly music: MusicService) {}

  private assertTrustedOrigin(request: Request) {
    if (!isAllowedOrigin(request.headers.origin)) throw new BadRequestException('Request origin is not allowed');
  }
  private metadata(userAgent?: string, ipAddress?: string) { return { userAgent, ipAddress }; }
  private setRefreshCookie(response: Response, token: string, expiresAt: Date) {
    response.cookie(REFRESH_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1/artists/portal', expires: expiresAt });
  }
  @Post('portal/register')
  register(@Req() request: Request, @Body() dto: RegisterArtistDto) {
    this.assertTrustedOrigin(request);
    return this.auth.registerArtistApplication(dto);
  }

  @Post('portal/verify-email')
  verifyEmail(@Req() request: Request, @Body() dto: VerifyEmailDto) {
    this.assertTrustedOrigin(request);
    return this.auth.verifyEmail(dto.token);
  }

  @Post('portal/resend-verification')
  resendEmailVerification(@Req() request: Request, @Body() dto: LoginDto) {
    this.assertTrustedOrigin(request);
    return this.auth.resendArtistEmailVerification(dto);
  }

  @Post('portal/login')
  async login(@Req() request: Request, @Body() dto: LoginDto, @Headers('user-agent') userAgent: string, @Ip() ip: string, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    const result = await this.auth.loginArtistPortal(dto, this.metadata(userAgent, ip));
    this.setRefreshCookie(response, result.refreshToken, result.expiresAt);
    return { accessToken: result.accessToken, user: result.user, portalRole: result.portalRole };
  }

  @Post('portal/refresh')
  async refresh(@Req() request: Request, @Headers('user-agent') userAgent: string, @Ip() ip: string, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    const result = await this.auth.refreshArtistPortal(request.cookies?.[REFRESH_COOKIE] as string | undefined, this.metadata(userAgent, ip));
    this.setRefreshCookie(response, result.refreshToken, result.expiresAt);
    return { accessToken: result.accessToken, user: result.user, portalRole: result.portalRole };
  }

  @Post('portal/logout')
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedOrigin(request);
    await this.auth.logout(request.cookies?.[REFRESH_COOKIE] as string | undefined);
    response.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1/artists/portal' });
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get('portal/application')
  getMyApplication(@Req() request: AuthRequest) {
    return this.artists.getMyApplication(request.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('portal/application/respond')
  respondToInformationRequest(@Req() request: AuthRequest, @Body() dto: RespondArtistInformationDto) {
    return this.artists.respondToInformationRequest(request.user.userId, dto.message);
  }

  @UseGuards(JwtAuthGuard, ArtistAccessGuard)
  @Get('me/tracks')
  listMyTracks(@Req() request: AuthRequest) {
    return this.music.listArtistUploads(request.user.userId);
  }

  @UseGuards(JwtAuthGuard, ArtistAccessGuard)
  @Post('me/tracks')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }))
  async uploadMyTrack(
    @UploadedFile() file: { buffer: Buffer; size: number },
    @Body('title') title: string,
    @Body('artist') artist: string,
    @Body('licenseConfirmed') licenseConfirmed: string,
    @Req() request: AuthRequest,
  ) {
    if (!title?.trim() || title.length > 200) throw new BadRequestException('A title of up to 200 characters is required');
    return this.music.createUpload(request.user.userId, file, {
      title, artist, licenseConfirmed: licenseConfirmed === 'true',
    });
  }

  @UseGuards(JwtAuthGuard, ArtistAccessGuard)
  @Get('me')
  getMyProfile(@Req() request: AuthRequest) { return this.artists.getMyProfile(request.user.userId); }

  @UseGuards(JwtAuthGuard, ArtistAccessGuard)
  @Put('me')
  updateMyProfile(@Req() request: AuthRequest, @Body() dto: UpsertArtistProfileDto) {
    return this.artists.upsertMyProfile(request.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard, OperatorGuard)
  @Get('operator/applications')
  listApplications(@Query() query: ListArtistApplicationsDto) { return this.artists.listApplications(query); }

  @UseGuards(JwtAuthGuard, OperatorGuard)
  @Patch('operator/applications/:applicationId/review')
  reviewApplication(@Param('applicationId', ParseUUIDPipe) applicationId: string, @Req() request: AuthRequest, @Body() dto: ReviewArtistApplicationDto) {
    return this.artists.reviewApplication(applicationId, request.user.userId, dto);
  }
}