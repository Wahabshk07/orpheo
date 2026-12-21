import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ArtistApplicationStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ReviewArtistApplicationDto } from './dto/review-artist-application.dto';
import { UpsertArtistProfileDto } from './dto/upsert-artist-profile.dto';

@Injectable()
export class ArtistsService {
  constructor(private readonly prisma: PrismaService) {}

  getMyProfile(userId: string) {
    return this.prisma.artistProfile.findUnique({ where: { userId } });
  }

  upsertMyProfile(userId: string, dto: UpsertArtistProfileDto) {
    const data = {
      stageName: dto.stageName.trim(),
      city: dto.city.trim(),
      genres: [...new Set(dto.genres.map((genre) => genre.trim()).filter(Boolean))],
      bio: dto.bio?.trim() || null,
      instagramUrl: dto.instagramUrl?.trim() || null,
      spotifyUrl: dto.spotifyUrl?.trim() || null,
      youtubeUrl: dto.youtubeUrl?.trim() || null,
    };
    return this.prisma.artistProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }

  listApplications(status?: string) {
    const validStatuses = Object.values(ArtistApplicationStatus);
    if (status && !validStatuses.includes(status as ArtistApplicationStatus)) throw new BadRequestException('Invalid application status');
    return this.prisma.artistApplication.findMany({
      where: status ? { status: status as ArtistApplicationStatus } : { status: { in: ['PENDING_REVIEW', 'INFORMATION_REQUESTED'] } },
      orderBy: { submittedAt: 'asc' },
      select: { id: true, status: true, submittedAt: true, reviewedAt: true, operatorNote: true,
        user: { select: { id: true, email: true, profile: { select: { displayName: true } }, artistProfile: true } } },
    });
  }

  async reviewApplication(applicationId: string, reviewerId: string, dto: ReviewArtistApplicationDto) {
    const application = await this.prisma.artistApplication.findUnique({ where: { id: applicationId }, select: { id: true, userId: true, status: true } });
    if (!application) throw new NotFoundException('Artist application not found');
    if (application.userId === reviewerId) throw new ForbiddenException('You cannot review your own artist application');
    if (application.status === 'REJECTED') throw new BadRequestException('Rejected applications cannot be changed');
    const nextStatus: ArtistApplicationStatus = {
      APPROVE: 'APPROVED', REJECT: 'REJECTED', REQUEST_INFORMATION: 'INFORMATION_REQUESTED',
      SUSPEND: 'SUSPENDED', RESTORE: 'APPROVED',
    }[dto.action] as ArtistApplicationStatus;
    if ((dto.action === 'SUSPEND' && application.status !== 'APPROVED') || (dto.action === 'RESTORE' && application.status !== 'SUSPENDED')) {
      throw new BadRequestException('This action is not valid for the current application status');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.artistApplication.update({ where: { id: applicationId }, data: {
        status: nextStatus, reviewedAt: new Date(), reviewedById: reviewerId, operatorNote: dto.note?.trim() || null,
      } });
      await tx.artistReview.create({ data: { applicationId, reviewerId, action: dto.action, note: dto.note?.trim() || null } });
      const user = await tx.user.findUniqueOrThrow({ where: { id: application.userId }, select: { roles: true } });
      const roles = new Set<UserRole>(user.roles);
      if (nextStatus === 'APPROVED') roles.add('ARTIST'); else roles.delete('ARTIST');
      await tx.user.update({ where: { id: application.userId }, data: { roles: { set: [...roles] } } });
      return { id: updated.id, status: updated.status, reviewedAt: updated.reviewedAt };
    });
  }
}