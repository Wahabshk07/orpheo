import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ArtistApplicationStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ListArtistApplicationsDto } from './dto/list-artist-applications.dto';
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

  async listApplications(query: ListArtistApplicationsDto = new ListArtistApplicationsDto()) {
    const search = query.search?.trim();
    const where: Prisma.ArtistApplicationWhereInput = {
      status: query.status ?? { in: ['PENDING_REVIEW', 'INFORMATION_REQUESTED'] },
      user: {
        is: {
          emailVerifiedAt: { not: null },
          ...(search ? { OR: [
            { email: { contains: search, mode: 'insensitive' } },
            { profile: { is: { displayName: { contains: search, mode: 'insensitive' } } } },
            { artistProfile: { is: { stageName: { contains: search, mode: 'insensitive' } } } },
            { artistProfile: { is: { city: { contains: search, mode: 'insensitive' } } } },
          ] } : {}),
        },
      },
    };
    const [items, total] = await Promise.all([
      this.prisma.artistApplication.findMany({
        where,
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true, status: true, submittedAt: true, reviewedAt: true, operatorNote: true,
          reviews: { orderBy: { createdAt: 'desc' }, select: { action: true, note: true, createdAt: true, reviewerId: true } },
          user: { select: { id: true, email: true, profile: { select: { displayName: true } }, artistProfile: true } },
        },
      }),
      this.prisma.artistApplication.count({ where }),
    ]);
    const reviewerIds = [...new Set(items.flatMap(({ reviews }) => reviews.map(({ reviewerId }) => reviewerId)))];
    const reviewers = reviewerIds.length ? await this.prisma.user.findMany({
      where: { id: { in: reviewerIds } },
      select: { id: true, email: true, profile: { select: { displayName: true } } },
    }) : [];
    const reviewerById = new Map(reviewers.map((reviewer) => [reviewer.id, reviewer]));
    return {
      items: items.map((application) => ({
        ...application,
        reviews: application.reviews.map((review) => ({
          ...review,
          reviewer: reviewerById.get(review.reviewerId) ?? null,
        })),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async getMyApplication(userId: string) {
    const application = await this.prisma.artistApplication.findUnique({
      where: { userId },
      select: {
        id: true, status: true, submittedAt: true, operatorNote: true,
        user: { select: { emailVerifiedAt: true } },
        reviews: { orderBy: { createdAt: 'asc' }, select: { action: true, note: true, createdAt: true } },
      },
    });
    if (!application) throw new NotFoundException('Artist application not found');
    const { user, ...details } = application;
    if (!user.emailVerifiedAt) throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email before viewing your artist application.' });
    return details;
  }

  async respondToInformationRequest(userId: string, message: string) {
    const application = await this.prisma.artistApplication.findUnique({
      where: { userId }, select: { id: true, status: true, user: { select: { emailVerifiedAt: true } } },
    });
    if (!application) throw new NotFoundException('Artist application not found');
    if (!application.user.emailVerifiedAt) throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email before responding to an application request.' });
    if (application.status !== 'INFORMATION_REQUESTED') {
      throw new ConflictException('There is no open information request for this application.');
    }
    const note = message.trim();
    if (note.length < 3) throw new BadRequestException('Please provide a little more detail in your response.');
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.artistApplication.updateMany({
        where: { id: application.id, status: 'INFORMATION_REQUESTED' },
        data: { status: 'PENDING_REVIEW', reviewedAt: null, reviewedById: null, operatorNote: null },
      });
      if (claimed.count !== 1) throw new ConflictException('This application has already been updated. Refresh and try again.');
      await tx.artistReview.create({
        data: { applicationId: application.id, reviewerId: userId, action: 'ARTIST_RESPONSE', note },
      });
      return { id: application.id, status: 'PENDING_REVIEW' as const };
    });
  }

  async reviewApplication(applicationId: string, reviewerId: string, dto: ReviewArtistApplicationDto) {
    const application = await this.prisma.artistApplication.findUnique({
      where: { id: applicationId }, select: { id: true, userId: true, status: true, user: { select: { emailVerifiedAt: true } } },
    });
    if (!application) throw new NotFoundException('Artist application not found');
    if (application.userId === reviewerId) throw new ForbiddenException('You cannot review your own artist application');
    if (!application.user.emailVerifiedAt) throw new ConflictException('The applicant must verify their email before the application can be reviewed.');

    const transitions: Record<ArtistApplicationStatus, ReviewArtistApplicationDto['action'][]> = {
      PENDING_REVIEW: ['APPROVE', 'REJECT', 'REQUEST_INFORMATION'],
      INFORMATION_REQUESTED: ['APPROVE', 'REJECT'],
      APPROVED: ['SUSPEND'],
      REJECTED: [],
      SUSPENDED: ['RESTORE'],
    };
    if (!transitions[application.status].includes(dto.action)) {
      throw new BadRequestException('This action is not valid for the current application status.');
    }
    const nextStatus: ArtistApplicationStatus = {
      APPROVE: 'APPROVED', REJECT: 'REJECTED', REQUEST_INFORMATION: 'INFORMATION_REQUESTED',
      SUSPEND: 'SUSPENDED', RESTORE: 'APPROVED',
    }[dto.action] as ArtistApplicationStatus;
    const note = dto.note?.trim() || null;

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.artistApplication.updateMany({
        where: { id: applicationId, status: application.status },
        data: { status: nextStatus, reviewedAt: new Date(), reviewedById: reviewerId, operatorNote: note },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Another operator has already updated this application. Refresh the queue and try again.');
      }
      const updated = await tx.artistApplication.findUniqueOrThrow({
        where: { id: applicationId }, select: { id: true, status: true, reviewedAt: true },
      });
      await tx.artistReview.create({ data: { applicationId, reviewerId, action: dto.action, note } });
      const user = await tx.user.findUniqueOrThrow({ where: { id: application.userId }, select: { roles: true } });
      const roles = new Set<UserRole>(user.roles);
      if (nextStatus === 'APPROVED') roles.add('ARTIST'); else roles.delete('ARTIST');
      await tx.user.update({ where: { id: application.userId }, data: { roles: { set: [...roles] } } });
      if (nextStatus === 'APPROVED' || nextStatus === 'REJECTED' || nextStatus === 'SUSPENDED') {
        await tx.authSession.updateMany({
          where: { userId: application.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return updated;
    });
  }
}