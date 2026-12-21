import { UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const prisma = {
    user: { findUnique: jest.fn(), create: jest.fn(), findUniqueOrThrow: jest.fn() },
    authSession: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    passwordResetToken: { deleteMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    artistEmailVerificationToken: { deleteMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('access-token') };
  const email = { sendPasswordReset: jest.fn().mockResolvedValue(undefined), sendArtistEmailVerification: jest.fn().mockResolvedValue(undefined) };
  const config = { get: jest.fn().mockReturnValue('http://localhost:3000') };
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(prisma as never, jwt as never, email as never, config as never);
  });

  it('creates no reviewable application until a new artist verifies email ownership', async () => {
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'new-artist' }) },
      artistProfile: { create: jest.fn().mockResolvedValue({}) },
      artistApplication: { create: jest.fn() },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
    prisma.artistEmailVerificationToken.findFirst.mockResolvedValue(null);
    prisma.artistEmailVerificationToken.updateMany.mockResolvedValue({ count: 0 });
    prisma.artistEmailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });
    prisma.artistEmailVerificationToken.create.mockImplementation(async ({ data }) => {
      expect(data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(data.expiresAt.getTime()).toBeGreaterThan(Date.now());
      return {};
    });

    const result = await service.registerArtistApplication({
      email: 'NEW@EXAMPLE.COM', password: 'valid-password-123', displayName: 'New Artist',
      stageName: 'Stage', city: 'Lahore', genres: ['Pop'],
    });

    expect(result.status).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(tx.artistApplication.create).not.toHaveBeenCalled();
    expect(email.sendArtistEmailVerification).toHaveBeenCalledWith('new@example.com', expect.stringContaining('/verify-email?token='));
  });

  it('allows an existing verified listener to apply without creating a duplicate user', async () => {
    const password = 'valid-existing-password';
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'listener-1', passwordHash: await argon2.hash(password), status: 'ACTIVE',
        emailVerifiedAt: new Date(), artistApplication: null, artistProfile: null,
      }), create: jest.fn() },
      artistProfile: { create: jest.fn().mockResolvedValue({}) },
      artistApplication: { create: jest.fn().mockResolvedValue({ status: 'PENDING_REVIEW' }) },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    const result = await service.registerArtistApplication({
      email: 'listener@example.com', password, displayName: 'Listener',
      stageName: 'Artist Name', city: 'Lahore', genres: ['Pop'],
    });

    expect(result).toMatchObject({ applicationId: 'application-1', status: 'PENDING_REVIEW', existingAccount: true });
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.artistApplication.create).toHaveBeenCalledWith({ data: { userId: 'listener-1', status: 'PENDING_REVIEW' }, select: { id: true } });
    expect(email.sendArtistEmailVerification).not.toHaveBeenCalled();
  });

  it('holds an existing unverified listener outside the review queue until email confirmation', async () => {
    const password = 'valid-existing-password';
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'unverified-listener', passwordHash: await argon2.hash(password), status: 'ACTIVE',
        emailVerifiedAt: null, artistApplication: null, artistProfile: null,
      }), create: jest.fn() },
      artistProfile: { create: jest.fn().mockResolvedValue({}) },
      artistApplication: { create: jest.fn() },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
    prisma.artistEmailVerificationToken.findFirst.mockResolvedValue(null);
    prisma.artistEmailVerificationToken.updateMany.mockResolvedValue({ count: 0 });
    prisma.artistEmailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });
    prisma.artistEmailVerificationToken.create.mockResolvedValue({});

    const result = await service.registerArtistApplication({
      email: 'listener@example.com', password, displayName: 'Listener',
      stageName: 'Artist Name', city: 'Lahore', genres: ['Pop'],
    });

    expect(result.status).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.artistApplication.create).not.toHaveBeenCalled();
    expect(email.sendArtistEmailVerification).toHaveBeenCalled();
  });

  it('does not reveal whether a resend address exists and throttles repeat sends', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.resendArtistEmailVerification('unknown@example.com')).resolves.toBeUndefined();
    expect(email.sendArtistEmailVerification).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValue({
      id: 'artist-1', email: 'artist@example.com', status: 'ACTIVE', emailVerifiedAt: null,
      artistApplication: null, artistProfile: { id: 'profile-1' },
    });
    prisma.artistEmailVerificationToken.findFirst.mockResolvedValue({ id: 'recent-token' });
    await expect(service.resendArtistEmailVerification('artist@example.com')).resolves.toBeUndefined();
    expect(prisma.artistEmailVerificationToken.create).not.toHaveBeenCalled();
    expect(email.sendArtistEmailVerification).not.toHaveBeenCalled();
  });

  it('creates exactly one pending application when a valid email token is verified', async () => {
    const rawToken = 'one-time-verification-token-123456';
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const tx = {
      artistEmailVerificationToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 'token-1', userId: 'artist-1', usedAt: null, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ emailVerifiedAt: null, artistApplication: null, artistProfile: { id: 'profile-1' } }),
        update: jest.fn().mockResolvedValue({}),
      },
      artistApplication: { create: jest.fn().mockResolvedValue({ id: 'application-1' }) },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    await expect(service.verifyArtistEmail(rawToken)).resolves.toEqual({ verified: true, status: 'PENDING_REVIEW' });
    expect(tx.artistEmailVerificationToken.findUnique).toHaveBeenCalledWith({ where: { tokenHash } });
    expect(tx.artistEmailVerificationToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'token-1', usedAt: null, expiresAt: { gt: expect.any(Date) } },
    }));
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'artist-1' }, data: { emailVerifiedAt: expect.any(Date) } });
    expect(tx.artistApplication.create).toHaveBeenCalledWith({ data: { userId: 'artist-1', status: 'PENDING_REVIEW' }, select: { status: true } });
  });

  it('treats a replay after successful verification as idempotent without creating another application', async () => {
    const tx = {
      artistEmailVerificationToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 'token-1', userId: 'artist-1', usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn(),
      },
      user: { findUnique: jest.fn().mockResolvedValue({
        emailVerifiedAt: new Date(), artistApplication: { status: 'PENDING_REVIEW' },
      }) },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
    await expect(service.verifyArtistEmail('replayed-token-value-123456789'))
      .resolves.toEqual({ verified: true, status: 'PENDING_REVIEW' });
    expect(tx.artistEmailVerificationToken.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an expired token and does not claim it', async () => {
    const tx = {
      artistEmailVerificationToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 'expired-token', userId: 'artist-1', usedAt: null, expiresAt: new Date(Date.now() - 1_000) }),
        updateMany: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
    await expect(service.verifyArtistEmail('expired-token-value-123456789'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.artistEmailVerificationToken.updateMany).not.toHaveBeenCalled();
  });

  it('handles concurrent verification when another request claims the token first', async () => {
    const tx = {
      artistEmailVerificationToken: {
        findUnique: jest.fn().mockResolvedValue({ id: 'token-1', userId: 'artist-1', usedAt: null, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      user: { findUnique: jest.fn().mockResolvedValue({
        emailVerifiedAt: new Date(), artistApplication: { status: 'PENDING_REVIEW' },
      }) },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
    await expect(service.verifyArtistEmail('concurrent-token-value-123456789'))
      .resolves.toEqual({ verified: true, status: 'PENDING_REVIEW' });
  });

  it('issues a restricted applicant session for an information-requested application', async () => {
    const password = 'valid-applicant-password';
    const user = {
      id: 'applicant-1',
      email: 'applicant@example.com',
      passwordHash: await argon2.hash(password),
      status: 'ACTIVE',
      roles: ['LISTENER'],
      artistApplication: { status: 'INFORMATION_REQUESTED' },
    };
    const expiresAt = new Date(Date.now() + 60_000);
    prisma.user.findUnique.mockResolvedValue(user);
    prisma.authSession.create.mockResolvedValue({ id: 'session-1', expiresAt });
    prisma.user.findUniqueOrThrow.mockResolvedValue({
      id: user.id, email: user.email, profile: { displayName: 'Applicant', avatarUrl: null },
    });

    const result = await service.loginArtistPortal({ email: user.email, password });

    expect(result.portalRole).toBe('APPLICANT');
    expect(result.accessToken).toBe('access-token');
    expect(prisma.authSession.create).toHaveBeenCalled();
  });

  it('rejects refresh when the cookie is missing', async () => {
    await expect(service.refresh()).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
  });

  it('rejects refresh when the stored session does not exist', async () => {
    prisma.authSession.findUnique.mockResolvedValue(null);
    await expect(service.refresh('not-a-real-token')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects login for an unknown email without revealing account existence', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.login({ email: 'missing@example.com', password: 'incorrect' }))
      .rejects.toThrow('Email or password is incorrect');
  });

  it('does not create reset tokens for unknown email addresses', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.forgotPassword('missing@example.com')).resolves.toBeUndefined();
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
    expect(email.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('sends a reset URL only after storing a hashed, expiring token', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'listener@example.com', status: 'ACTIVE' });
    prisma.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });
    prisma.passwordResetToken.create.mockResolvedValue({});
    await service.forgotPassword(' LISTENER@example.com ');
    expect(prisma.passwordResetToken.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'user-1', tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/), expiresAt: expect.any(Date) }),
    }));
    expect(email.sendPasswordReset).toHaveBeenCalledWith('listener@example.com', expect.stringMatching(/^http:\/\/localhost:3000\/reset-password\?token=/));
  });
});
