import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const prisma = {
    user: { findUnique: jest.fn(), create: jest.fn(), findUniqueOrThrow: jest.fn() },
    authSession: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    passwordResetToken: { deleteMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('access-token') };
  const email = { sendPasswordReset: jest.fn().mockResolvedValue(undefined) };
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
