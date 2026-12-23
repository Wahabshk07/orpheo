import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../database/prisma.service';

type AuthRequest = Request & { user?: { userId: string } };

@Injectable()
export class ArtistAccessGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const userId = request.user?.userId;
    if (!userId) throw new UnauthorizedException();
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { roles: true, status: true, emailVerifiedAt: true, artistApplication: { select: { status: true } } } });
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException();
    if (user.roles.includes('ADMIN')) return true;
    if (user.artistApplication && !user.emailVerifiedAt) {
      throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email before accessing Artist Studio.' });
    }
    if (user.artistApplication?.status === 'PENDING_REVIEW' || user.artistApplication?.status === 'INFORMATION_REQUESTED') {
      throw new ForbiddenException({ code: 'ARTIST_APPLICATION_PENDING', message: 'Your artist application is under review. You cannot access Artist Studio yet.' });
    }
    if (user.artistApplication?.status === 'SUSPENDED') throw new ForbiddenException({ code: 'ARTIST_ACCESS_SUSPENDED', message: 'Artist Studio access is currently suspended.' });
    if (user.artistApplication?.status !== 'APPROVED' || !user.roles.includes('ARTIST')) {
      throw new ForbiddenException({ code: 'NOT_AN_ARTIST_YET', message: 'You are not an artist yet. Your Orpheo account does not currently have an approved artist profile.' });
    }
    return true;
  }
}