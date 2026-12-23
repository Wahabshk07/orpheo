import { ForbiddenException } from '@nestjs/common';
import { ArtistAccessGuard } from './artist-access.guard';

describe('ArtistAccessGuard', () => {
  const prisma = { user: { findUnique: jest.fn() } };
  const guard = new ArtistAccessGuard(prisma as never);
  const context = (userId = 'user-1') => ({
    switchToHttp: () => ({ getRequest: () => ({ user: { userId } }) }),
  }) as never;

  beforeEach(() => jest.clearAllMocks());

  it('denies an ordinary listener', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: ['LISTENER'], artistApplication: null });
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies a pending artist application', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', emailVerifiedAt: new Date(), roles: ['LISTENER'], artistApplication: { status: 'PENDING_REVIEW' } });
    await expect(guard.canActivate(context())).rejects.toMatchObject({ response: { code: 'ARTIST_APPLICATION_PENDING' } });
  });

  it('denies an unverified applicant before access checks', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', emailVerifiedAt: null, roles: ['LISTENER'], artistApplication: { status: 'PENDING_REVIEW' } });
    await expect(guard.canActivate(context())).rejects.toMatchObject({ response: { code: 'EMAIL_NOT_VERIFIED' } });
  });

  it('keeps information-requested applicants outside Artist Studio', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', emailVerifiedAt: new Date(), roles: ['LISTENER'], artistApplication: { status: 'INFORMATION_REQUESTED' } });
    await expect(guard.canActivate(context())).rejects.toMatchObject({ response: { code: 'ARTIST_APPLICATION_PENDING' } });
  });

  it('denies a suspended artist even if the ARTIST role remains', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', emailVerifiedAt: new Date(), roles: ['ARTIST'], artistApplication: { status: 'SUSPENDED' } });
    await expect(guard.canActivate(context())).rejects.toMatchObject({ response: { code: 'ARTIST_ACCESS_SUSPENDED' } });
  });

  it('allows only an approved artist with the ARTIST role', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', emailVerifiedAt: new Date(), roles: ['LISTENER', 'ARTIST'], artistApplication: { status: 'APPROVED' } });
    await expect(guard.canActivate(context())).resolves.toBe(true);
  });

  it('allows an admin independently of artist application status', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: ['ADMIN'], artistApplication: null });
    await expect(guard.canActivate(context())).resolves.toBe(true);
  });
});
