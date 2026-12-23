import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ArtistsService } from './artists.service';

describe('ArtistsService application review workflow', () => {
  const prisma = {
    artistApplication: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    user: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new ArtistsService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('filters and paginates verified applications and resolves audit actors', async () => {
    prisma.artistApplication.findMany.mockResolvedValue([{
      id: 'application-1',
      reviews: [{ action: 'APPROVE', note: null, createdAt: new Date(), reviewerId: 'operator-1' }],
    }]);
    prisma.artistApplication.count.mockResolvedValue(21);
    prisma.user.findMany.mockResolvedValue([{
      id: 'operator-1', email: 'operator@example.com', profile: { displayName: 'Operator' },
    }]);

    const result = await service.listApplications({
      status: 'PENDING_REVIEW', search: '  artist  ', page: 2, pageSize: 10,
    });

    expect(prisma.artistApplication.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'PENDING_REVIEW',
        user: { is: expect.objectContaining({
          emailVerifiedAt: { not: null },
          OR: expect.arrayContaining([
            { email: { contains: 'artist', mode: 'insensitive' } },
            { artistProfile: { is: { stageName: { contains: 'artist', mode: 'insensitive' } } } },
          ]),
        }) },
      }),
      skip: 10,
      take: 10,
    }));
    expect(result).toMatchObject({
      total: 21, page: 2, pageSize: 10, totalPages: 3,
      items: [{ reviews: [{ reviewer: { email: 'operator@example.com' } }] }],
    });
  });

  it('does not allow review before the applicant verifies their email', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'artist-1', status: 'PENDING_REVIEW', user: { emailVerifiedAt: null },
    });
    await expect(service.reviewApplication('application-1', 'operator-1', { action: 'APPROVE' }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not expose application status or response actions before email verification', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', status: 'INFORMATION_REQUESTED',
      user: { emailVerifiedAt: null },
    });
    await expect(service.getMyApplication('artist-1')).rejects.toMatchObject({
      response: { code: 'EMAIL_NOT_VERIFIED' },
    });
    await expect(service.respondToInformationRequest('artist-1', 'A useful response'))
      .rejects.toMatchObject({ response: { code: 'EMAIL_NOT_VERIFIED' } });
  });

  it('returns application status without exposing the verification timestamp', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', status: 'PENDING_REVIEW', submittedAt: new Date(), operatorNote: null,
      reviews: [], user: { emailVerifiedAt: new Date() },
    });
    const application = await service.getMyApplication('artist-1');
    expect(application).toMatchObject({ id: 'application-1', status: 'PENDING_REVIEW' });
    expect(application).not.toHaveProperty('user');
  });

  it('records an approval and grants the artist role atomically', async () => {
    const tx = {
      artistApplication: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'application-1', status: 'APPROVED', reviewedAt: new Date() }),
      },
      artistReview: { create: jest.fn().mockResolvedValue({}) },
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ roles: ['LISTENER'] }),
        update: jest.fn().mockResolvedValue({}),
      },
      authSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'artist-1', status: 'PENDING_REVIEW', user: { emailVerifiedAt: new Date() },
    });
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    await service.reviewApplication('application-1', 'operator-1', { action: 'APPROVE' });

    expect(tx.artistApplication.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'application-1', status: 'PENDING_REVIEW' },
      data: expect.objectContaining({ status: 'APPROVED', reviewedById: 'operator-1' }),
    }));
    expect(tx.artistReview.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'APPROVE', reviewerId: 'operator-1' }),
    }));
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'artist-1' },
      data: { roles: { set: ['LISTENER', 'ARTIST'] } },
    });
    expect(tx.authSession.updateMany).toHaveBeenCalled();
  });

  it('rejects a stale concurrent review without recording a second decision', async () => {
    const tx = {
      artistApplication: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      artistReview: { create: jest.fn() },
      user: { findUniqueOrThrow: jest.fn(), update: jest.fn() },
    };
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'artist-1', status: 'PENDING_REVIEW', user: { emailVerifiedAt: new Date() },
    });
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    await expect(service.reviewApplication('application-1', 'operator-1', { action: 'APPROVE' }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.artistReview.create).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('rejects transitions that are not valid for the current status', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'artist-1', status: 'APPROVED', user: { emailVerifiedAt: new Date() },
    });
    await expect(service.reviewApplication('application-1', 'operator-1', { action: 'APPROVE' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires an applicant response before another information request can be issued', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'artist-1', status: 'INFORMATION_REQUESTED', user: { emailVerifiedAt: new Date() },
    });
    await expect(service.reviewApplication('application-1', 'operator-1', {
      action: 'REQUEST_INFORMATION', note: 'Please provide another document.',
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('revokes active sessions when an approved artist is suspended', async () => {
    const tx = {
      artistApplication: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'application-1', status: 'SUSPENDED', reviewedAt: new Date() }),
      },
      artistReview: { create: jest.fn().mockResolvedValue({}) },
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ roles: ['LISTENER', 'ARTIST'] }),
        update: jest.fn().mockResolvedValue({}),
      },
      authSession: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'artist-1', status: 'APPROVED', user: { emailVerifiedAt: new Date() },
    });
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    await service.reviewApplication('application-1', 'operator-1', { action: 'SUSPEND' });

    expect(tx.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'artist-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'artist-1' },
      data: { roles: { set: ['LISTENER'] } },
    });
  });

  it('prevents an artist from reviewing their own application', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', userId: 'operator-1', status: 'PENDING_REVIEW', user: { emailVerifiedAt: new Date() },
    });
    await expect(service.reviewApplication('application-1', 'operator-1', { action: 'APPROVE' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('moves an information-requested application back to review after recording the artist response', async () => {
    const tx = {
      artistApplication: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      artistReview: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', status: 'INFORMATION_REQUESTED', user: { emailVerifiedAt: new Date() },
    });
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    await expect(service.respondToInformationRequest('artist-1', '  Here are the requested details.  '))
      .resolves.toEqual({ id: 'application-1', status: 'PENDING_REVIEW' });
    expect(tx.artistApplication.updateMany).toHaveBeenCalledWith({
      where: { id: 'application-1', status: 'INFORMATION_REQUESTED' },
      data: { status: 'PENDING_REVIEW', reviewedAt: null, reviewedById: null, operatorNote: null },
    });
    expect(tx.artistReview.create).toHaveBeenCalledWith({
      data: { applicationId: 'application-1', reviewerId: 'artist-1', action: 'ARTIST_RESPONSE', note: 'Here are the requested details.' },
    });
  });

  it('does not accept a response when no information request is open', async () => {
    prisma.artistApplication.findUnique.mockResolvedValue({
      id: 'application-1', status: 'PENDING_REVIEW', user: { emailVerifiedAt: new Date() },
    });
    await expect(service.respondToInformationRequest('artist-1', 'Here is my response'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
