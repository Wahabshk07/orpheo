import {
  ConflictException, ForbiddenException, Injectable, Logger, UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Prisma, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { EmailService } from './email.service';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_DAYS = 30;
const RESET_TOKEN_MINUTES = 30;
const ARTIST_EMAIL_TOKEN_MINUTES = 30;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async issueSession(userId: string, metadata?: { userAgent?: string; ipAddress?: string }) {
    const refreshToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
    const session = await this.prisma.authSession.create({
      data: {
        userId, tokenHash: this.hashToken(refreshToken), expiresAt,
        userAgent: metadata?.userAgent?.slice(0, 512), ipAddress: metadata?.ipAddress?.slice(0, 64),
      },
    });
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, profile: { select: { displayName: true, avatarUrl: true } } },
    });
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, sid: session.id, email: user.email }, { expiresIn: ACCESS_TOKEN_TTL },
    );
    return { accessToken, refreshToken, expiresAt: session.expiresAt, user };
  }

  async register(dto: RegisterDto, metadata?: { userAgent?: string; ipAddress?: string }) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('An account with this email already exists');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    let user: { id: string };
    try {
      user = await this.prisma.user.create({
        data: { email, passwordHash, profile: { create: { displayName: dto.displayName.trim() } } },
        select: { id: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
    return this.issueSession(user.id, metadata);
  }

  private async sendArtistEmailVerification(userId: string, email: string) {
    const recent = await this.prisma.artistEmailVerificationToken.findFirst({
      where: { userId, createdAt: { gt: new Date(Date.now() - 60_000) } },
      select: { id: true },
    });
    if (recent) return;
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + ARTIST_EMAIL_TOKEN_MINUTES * 60 * 1000);
    const tokenHash = this.hashToken(token);
    const rotated = await this.prisma.artistEmailVerificationToken.updateMany({
      where: { userId, createdAt: { lte: new Date(Date.now() - 60_000) } },
      data: { tokenHash, expiresAt, usedAt: null, createdAt: new Date() },
    });
    if (rotated.count === 0) {
      try {
        await this.prisma.artistEmailVerificationToken.create({ data: { userId, tokenHash, expiresAt } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
        throw error;
      }
    }
    const webUrl = this.config.get<string>('ARTIST_WEB_URL', this.config.get<string>('WEB_URL', 'http://localhost:3001')).replace(/\\/$/, '');
    try {
      await this.email.sendArtistEmailVerification(email, `${webUrl}/verify-email?token=${encodeURIComponent(token)}`);
    } catch (error) {
      await this.prisma.artistEmailVerificationToken.deleteMany({ where: { userId } });
      this.logger.error('Artist email verification delivery failed', error instanceof Error ? error.message : undefined);
      throw new ConflictException('We could not send the verification email. Please try again shortly.');
    }
  }

  async registerArtistApplication(dto: { email: string; password: string; displayName: string; stageName: string; city: string; genres: string[]; bio?: string; instagramUrl?: string; spotifyUrl?: string; youtubeUrl?: string }) {
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email },
        select: { id: true, passwordHash: true, status: true, emailVerifiedAt: true,
          artistApplication: { select: { id: true } }, artistProfile: { select: { id: true } } },
      });
      let userId: string;
      let isVerified = false;
      if (existing) {
        if (existing.status !== UserStatus.ACTIVE || !await argon2.verify(existing.passwordHash, dto.password)) {
          throw new UnauthorizedException('Email or password is incorrect');
        }
        if (existing.artistApplication || existing.artistProfile) {
          throw new ConflictException('An artist application or profile already exists for this account. Sign in to check its status.');
        }
        userId = existing.id;
        isVerified = Boolean(existing.emailVerifiedAt);
      } else {
        const created = await tx.user.create({
          data: { email, passwordHash, profile: { create: { displayName: dto.displayName.trim() } } },
          select: { id: true, emailVerifiedAt: true },
        });
        userId = created.id;
      }
      await tx.artistProfile.create({ data: {
        userId, stageName: dto.stageName.trim(), city: dto.city.trim(),
        genres: [...new Set(dto.genres.map((genre) => genre.trim()).filter(Boolean))],
        bio: dto.bio?.trim() || null, instagramUrl: dto.instagramUrl || null,
        spotifyUrl: dto.spotifyUrl || null, youtubeUrl: dto.youtubeUrl || null,
      } });
      if (isVerified) {
        const application = await tx.artistApplication.create({ data: { userId, status: 'PENDING_REVIEW' }, select: { id: true } });
        return { userId, email, applicationId: application.id, existingAccount: Boolean(existing), needsVerification: false };
      }
      return { userId, email, applicationId: null, existingAccount: Boolean(existing), needsVerification: true };
    });
    if (user.needsVerification) {
      await this.sendArtistEmailVerification(user.userId, user.email);
      return { status: 'EMAIL_VERIFICATION_REQUIRED' as const, existingAccount: user.existingAccount };
    }
    return { applicationId: user.applicationId, status: 'PENDING_REVIEW' as const, existingAccount: user.existingAccount };
  }

  async resendArtistEmailVerification(rawEmail: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: rawEmail.trim().toLowerCase() },
      select: { id: true, email: true, status: true, emailVerifiedAt: true,
        artistApplication: { select: { id: true } }, artistProfile: { select: { id: true } } },
    });
    if (!user || user.status !== UserStatus.ACTIVE || user.emailVerifiedAt || user.artistApplication || !user.artistProfile) return;
    try {
      await this.sendArtistEmailVerification(user.id, user.email);
    } catch (error) {
      this.logger.warn('Artist verification resend could not be delivered', error instanceof Error ? error.message : undefined);
    }
  }

  async verifyArtistEmail(token: string) {
    const now = new Date();
    const tokenHash = this.hashToken(token);
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.artistEmailVerificationToken.findUnique({ where: { tokenHash } });
      if (!record) throw new UnauthorizedException('This verification link is invalid or has expired. Request a new one.');
      const alreadyVerified = async () => {
        const user = await tx.user.findUnique({
          where: { id: record.userId },
          select: { emailVerifiedAt: true, artistApplication: { select: { status: true } } },
        });
        return user?.emailVerifiedAt && user.artistApplication
          ? { verified: true as const, status: user.artistApplication.status }
          : null;
      };
      if (record.usedAt) {
        const result = await alreadyVerified();
        if (result) return result;
        throw new UnauthorizedException('This verification link is invalid or has expired. Request a new one.');
      }
      if (record.expiresAt <= now) throw new UnauthorizedException('This verification link is invalid or has expired. Request a new one.');
      const claimed = await tx.artistEmailVerificationToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        const result = await alreadyVerified();
        if (result) return result;
        throw new UnauthorizedException('This verification link is invalid or has expired. Request a new one.');
      }
      const user = await tx.user.findUniqueOrThrow({
        where: { id: record.userId },
        select: { emailVerifiedAt: true, artistApplication: { select: { id: true, status: true } }, artistProfile: { select: { id: true } } },
      });
      if (!user.emailVerifiedAt) await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: now } });
      let status = user.artistApplication?.status;
      if (user.artistProfile && !user.artistApplication) {
        const application = await tx.artistApplication.create({
          data: { userId: record.userId, status: 'PENDING_REVIEW' }, select: { status: true },
        });
        status = application.status;
      }
      await tx.artistEmailVerificationToken.deleteMany({ where: { userId: record.userId, id: { not: record.id } } });
      return { verified: true as const, status: status ?? 'VERIFIED' as const };
    });
  }

  private async resolveArtistPortalRole(userId: string): Promise<'ADMIN' | 'OPERATOR' | 'ARTIST' | 'APPLICANT'> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { status: true, roles: true, artistApplication: { select: { status: true } } },
    });
    if (!user || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Account is unavailable');
    if (user.roles.includes('ADMIN')) return 'ADMIN';
    if (user.roles.includes('OPERATOR')) return 'OPERATOR';
    if (user.artistApplication?.status === 'APPROVED' && user.roles.includes('ARTIST')) return 'ARTIST';
    if (user.artistApplication) return 'APPLICANT';
    throw new ForbiddenException({ code: 'NOT_AN_ARTIST_YET', message: 'You are not an artist yet. Your Orpheo account does not currently have an approved artist profile.' });
  }

  async loginArtistPortal(dto: LoginDto, metadata?: { userAgent?: string; ipAddress?: string }) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.trim().toLowerCase() } });
    if (!user || user.status !== UserStatus.ACTIVE || !await argon2.verify(user.passwordHash, dto.password)) throw new UnauthorizedException('Email or password is incorrect');
    const portalRole = await this.resolveArtistPortalRole(user.id);
    const session = await this.issueSession(user.id, metadata);
    return { ...session, portalRole };
  }

  async refreshArtistPortal(refreshToken?: string, metadata?: { userAgent?: string; ipAddress?: string }) {
    if (!refreshToken) throw new UnauthorizedException('Refresh session is missing');
    const existing = await this.prisma.authSession.findUnique({ where: { tokenHash: this.hashToken(refreshToken) }, select: { userId: true, revokedAt: true, expiresAt: true } });
    if (!existing || existing.revokedAt || existing.expiresAt <= new Date()) throw new UnauthorizedException('Refresh session is invalid or expired');
    const portalRole = await this.resolveArtistPortalRole(existing.userId);
    const session = await this.refresh(refreshToken, metadata);
    return { ...session, portalRole };
  }

  async login(dto: LoginDto, metadata?: { userAgent?: string; ipAddress?: string }) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Email or password is incorrect');
    if (!await argon2.verify(user.passwordHash, dto.password)) throw new UnauthorizedException('Email or password is incorrect');
    return this.issueSession(user.id, metadata);
  }

  async forgotPassword(rawEmail: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: rawEmail.trim().toLowerCase() },
      select: { id: true, email: true, status: true },
    });
    if (!user || user.status !== UserStatus.ACTIVE) return;

    const recentRequest = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } },
      select: { id: true },
    });
    if (recentRequest) return;

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + RESET_TOKEN_MINUTES * 60 * 1000);
    await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: this.hashToken(token), expiresAt },
    });

    const webUrl = this.config.get<string>('WEB_URL', 'http://localhost:3000').replace(/\/$/, '');
    try {
      await this.email.sendPasswordReset(user.email, `${webUrl}/reset-password?token=${encodeURIComponent(token)}`);
    } catch (error) {
      await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
      this.logger.error('Password reset email delivery failed', error instanceof Error ? error.message : undefined);
    }
  }

  async resetPassword(token: string, password: string) {
    const tokenHash = this.hashToken(token);
    const now = new Date();
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.prisma.$transaction(async (tx) => {
      const reset = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!reset || reset.usedAt || reset.expiresAt <= now) {
        throw new UnauthorizedException('This password reset link is invalid or has expired');
      }
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: reset.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw new UnauthorizedException('This password reset link is invalid or has expired');
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
      await tx.authSession.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: now } });
      await tx.passwordResetToken.deleteMany({ where: { userId: reset.userId, id: { not: reset.id } } });
    });
  }

  async refresh(refreshToken?: string, metadata?: { userAgent?: string; ipAddress?: string }) {
    if (!refreshToken) throw new UnauthorizedException('Refresh session is missing');
    const tokenHash = this.hashToken(refreshToken);
    const existing = await this.prisma.authSession.findUnique({ where: { tokenHash } });
    if (!existing || existing.revokedAt || existing.expiresAt <= new Date()) throw new UnauthorizedException('Refresh session is invalid or expired');
    const nextToken = randomBytes(48).toString('base64url');
    const nextHash = this.hashToken(nextToken);
    const now = new Date();
    const nextExpiry = new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
    const rotated = await this.prisma.authSession.updateMany({
      where: { id: existing.id, tokenHash, revokedAt: null, expiresAt: { gt: now } },
      data: { tokenHash: nextHash, expiresAt: nextExpiry, userAgent: metadata?.userAgent?.slice(0, 512), ipAddress: metadata?.ipAddress?.slice(0, 64) },
    });
    if (rotated.count !== 1) throw new UnauthorizedException('Refresh session has already been used');
    const user = await this.prisma.user.findUnique({
      where: { id: existing.userId },
      select: { id: true, email: true, status: true, profile: { select: { displayName: true, avatarUrl: true } } },
    });
    if (!user || user.status !== UserStatus.ACTIVE) {
      await this.prisma.authSession.updateMany({ where: { id: existing.id }, data: { revokedAt: now } });
      throw new UnauthorizedException('Account is not active');
    }
    const accessToken = await this.jwt.signAsync({ sub: user.id, sid: existing.id, email: user.email }, { expiresIn: ACCESS_TOKEN_TTL });
    return { accessToken, refreshToken: nextToken, expiresAt: nextExpiry, user };
  }

  async logout(refreshToken?: string) {
    if (!refreshToken) return;
    await this.prisma.authSession.updateMany({ where: { tokenHash: this.hashToken(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, createdAt: true, profile: { select: { displayName: true, avatarUrl: true, bio: true } } },
    });
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
