import { BadRequestException, Body, Controller, Get, Headers, Ip, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { LoginDto } from '../auth/dto/login.dto';
import { RegisterArtistDto } from '../auth/dto/register-artist.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { isAllowedOrigin } from '../config/allowed-origins';
import { ArtistAccessGuard } from './guards/artist-access.guard';
import { OperatorGuard } from './guards/operator.guard';
import { ReviewArtistApplicationDto } from './dto/review-artist-application.dto';
import { ArtistsService } from './artists.service';
import { RespondArtistInformationDto } from './dto/respond-artist-information.dto';
import { ArtistEmailVerificationDto, ResendArtistEmailVerificationDto } from '../auth/dto/artist-email-verification.dto';

const REFRESH_COOKIE = 'orpheo_artist_refresh';
type AuthRequest = Request & { user: { userId: string } };

@Controller('artists')
export class ArtistsController {
  constructor(private readonly artists: ArtistsService, private readonly auth: AuthService) {}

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
  verifyEmail(@Req() request: Request, @Body() dto: ArtistEmailVerificationDto) {
    this.assertTrustedOrigin(request);
    return this.auth.verifyArtistEmail(dto.token);
  }

  @Post('portal/resend-verification')
  async resendVerification(@Req() request: Request, @Body() dto: ResendArtistEmailVerificationDto) {
    this.assertTrustedOrigin(request);
    await this.auth.resendArtistEmailVerification(dto.email);
    return { message: 'If this address has a pending Artist Portal verification, a new link will be sent.' };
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
  @Get('me')
  getMyProfile(@Req() request: AuthRequest) { return this.artists.getMyProfile(request.user.userId); }

  @UseGuards(JwtAuthGuard, OperatorGuard)
  @Get('operator/applications')
  listApplications(@Query('status') status?: string) { return this.artists.listApplications(status); }

  @UseGuards(JwtAuthGuard, OperatorGuard)
  @Patch('operator/applications/:applicationId/review')
  reviewApplication(@Param('applicationId', ParseUUIDPipe) applicationId: string, @Req() request: AuthRequest, @Body() dto: ReviewArtistApplicationDto) {
    return this.artists.reviewApplication(applicationId, request.user.userId, dto);
  }
}