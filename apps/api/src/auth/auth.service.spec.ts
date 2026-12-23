import { UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const prisma = {
    user: { findUnique: jest.fn(), create: jest.fn(), findUniqueOrThrow: jest.fn() },
    authSession: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    passwordResetToken: { deleteMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    emailVerificationToken: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('access-token') };
  const email = {
    sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    sendEmailVerification: jest.fn().mockResolvedValue(undefined),
  };
  const config = { get: jest.fn().mockReturnValue('http://localhost:3000') };
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(prisma as never, jwt as never, email as never, config as never);
  });

  it('issues a restricted applicant session for an information-requested application', async () => {
    const password = 'valid-applicant-password';
    const user = {
      id: 'applicant-1',
      email: 'applicant@example.com',
      passwordHash: await argon2.hash(password),
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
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

  it('creates a hashed, expiring verification token before delivering an artist application link', async () => {
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'artist-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      artistApplication: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'application-1' }) },
      emailVerificationToken: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    const result = await service.registerArtistApplication({
      email: 'new-artist@example.com', password: 'valid-artist-password', displayName: 'New Artist',
      stageName: 'New Artist', city: 'Lahore', genres: ['Pop'],
    });

    expect(result).toEqual({
      applicationId: 'application-1', status: 'PENDING_REVIEW',
      existingAccount: false, emailVerificationRequired: true,
    });
    const token = new URL(email.sendEmailVerification.mock.calls[0][1] as string).searchParams.get('token')!;
    expect(tx.emailVerificationToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'artist-1',
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: expect.any(Date),
      }),
    });
    expect(JSON.stringify(result)).not.toContain(token);

    tx.emailVerificationToken.findUnique.mockResolvedValue({
      id: 'verification-1', userId: 'artist-1', expiresAt: new Date(Date.now() + 60_000), usedAt: null,
    });
    await expect(service.verifyEmail(token)).resolves.toEqual({ verified: true });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'artist-1' }, data: { emailVerifiedAt: expect.any(Date) },
    });
  });

  it('blocks portal access to an unverified applicant', async () => {
    const password = 'valid-applicant-password';
    prisma.user.findUnique.mockResolvedValue({
      id: 'artist-1', passwordHash: await argon2.hash(password), status: 'ACTIVE', emailVerifiedAt: null, roles: ['LISTENER'],
      artistApplication: { status: 'PENDING_REVIEW' },
    });
    await expect(service.loginArtistPortal({ email: 'artist@example.com', password }))
      .rejects.toMatchObject({ response: { code: 'EMAIL_NOT_VERIFIED' } });
    expect(prisma.authSession.create).not.toHaveBeenCalled();
  });

  it('links a verified listener account without changing its existing roles or sending another verification email', async () => {
    const password = 'valid-listener-password';
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'listener-1', passwordHash: await argon2.hash(password), status: 'ACTIVE',
          emailVerifiedAt: new Date(), artistApplication: null, artistProfile: null,
        }),
      },
      artistProfile: { create: jest.fn().mockResolvedValue({}) },
      artistApplication: { create: jest.fn().mockResolvedValue({ id: 'application-1' }) },
      emailVerificationToken: { deleteMany: jest.fn(), create: jest.fn() },
    };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));
    const result = await service.registerArtistApplication({
      email: 'listener@example.com', password, displayName: 'Listener',
      stageName: 'Listener Artist', city: 'Lahore', genres: ['Pop'],
    });

    expect(result).toMatchObject({ existingAccount: true, emailVerificationRequired: false });
    expect(tx.emailVerificationToken.create).not.toHaveBeenCalled();
    expect(email.sendEmailVerification).not.toHaveBeenCalled();
  });

  it('resends verification only after confirming the applicant password', async () => {
    const password = 'valid-applicant-password';
    prisma.user.findUnique.mockResolvedValue({
      id: 'artist-1', email: 'artist@example.com', passwordHash: await argon2.hash(password),
      status: 'ACTIVE', emailVerifiedAt: null, artistApplication: { id: 'application-1' },
    });
    const tx = { emailVerificationToken: { deleteMany: jest.fn(), create: jest.fn() } };
    prisma.$transaction.mockImplementation((work: (client: typeof tx) => unknown) => work(tx));

    await expect(service.resendArtistEmailVerification({ email: 'artist@example.com', password }))
      .resolves.toEqual({ emailVerificationRequired: true });
    expect(tx.emailVerificationToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'artist-1', tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) }),
    });
    expect(email.sendEmailVerification).toHaveBeenCalledTimes(1);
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
