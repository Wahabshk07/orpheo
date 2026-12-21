import 'reflect-metadata';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from './email.service';

function firstSetCookie(raw: string | string[] | undefined) {
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (!header) throw new Error('Expected the response to set a refresh cookie');
  return header;
}

describe('Authentication HTTP flow (integration)', () => {
  let app: INestApplication | undefined;
  let server: ReturnType<INestApplication['getHttpServer']> | undefined;
  let prisma: PrismaService | undefined;
  const cleanupEmails: string[] = [];
  let verificationUrl = '';
  let sendVerificationSpy: jest.SpyInstance;
  const origin = process.env.WEB_URL ?? 'http://localhost:3000';

  beforeAll(async () => {
    sendVerificationSpy = jest.spyOn(EmailService.prototype, 'sendArtistEmailVerification').mockImplementation(async (_to, url) => { verificationUrl = url; });
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.enableCors({
      origin: process.env.WEB_URL ?? 'http://localhost:3000',
      credentials: true,
    });
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma && cleanupEmails.length) {
      await prisma.user.deleteMany({ where: { email: { in: cleanupEmails } } });
    }
    sendVerificationSpy?.mockRestore();
    await app?.close();
  });

  it('returns the same password reset confirmation for an unknown email', async () => {
    await request(server!)
      .post('/api/v1/auth/forgot-password')
      .send({ email: `missing-${randomUUID()}@example.com` })
      .expect(201)
      .expect(({ body }) => expect(body.message).toBe(
        'If an account exists for that email, a password reset link has been sent.',
      ));
  });

  it('registers, authenticates, rotates refresh sessions, and logs out', async () => {
    const email = `ci-${randomUUID()}@example.com`;
    const password = 'Orpheo-test-password-2026';
    const displayName = 'CI Listener';

    const registration = await request(server!)
      .post('/api/v1/auth/register')
      .send({ email, password, displayName })
      .expect(201);

    expect(registration.body.accessToken).toEqual(expect.any(String));
    expect(registration.body.user.email).toBe(email);
    expect(registration.body.user.profile.displayName).toBe(displayName);
    const registrationCookie = firstSetCookie(registration.headers['set-cookie']);
    expect(registrationCookie).toContain('HttpOnly');
    expect(registrationCookie).toContain('orpheo_refresh=');
    expect(registration.body).not.toHaveProperty('refreshToken');

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${registration.body.accessToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.id).toBe(registration.body.user.id);
        expect(body.email).toBe(email);
      });

    await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password, displayName })
      .expect(409);

    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password' })
      .expect(401);

    const login = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(201);

    expect(login.body.accessToken).toEqual(expect.any(String));
    const loginCookie = firstSetCookie(login.headers['set-cookie']).split(';')[0];

    const refreshed = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', loginCookie)
      .expect(201);

    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    const rotatedCookie = firstSetCookie(refreshed.headers['set-cookie']).split(';')[0];

    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', loginCookie)
      .expect(401);

    await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', rotatedCookie)
      .expect(201)
      .expect(({ body }) => expect(body.success).toBe(true));

    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookie)
      .expect(401);

    await request(server)
      .get('/api/v1/auth/me')
      .expect(401);

    await request(server)
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'short', displayName: 'x', unexpected: true })
      .expect(400);
  });
  it('lets an applicant answer an operator request without granting Artist Studio access', async () => {
    const artistEmail = `artist-${randomUUID()}@example.com`;
    const operatorEmail = `operator-${randomUUID()}@example.com`;
    const password = 'Orpheo-test-password-2026';
    cleanupEmails.push(artistEmail, operatorEmail);

    const registration = await request(server!)
      .post('/api/v1/artists/portal/register')
      .set('Origin', origin)
      .send({
        email: artistEmail,
        password,
        displayName: 'CI Artist',
        stageName: 'CI Artist',
        city: 'Lahore',
        genres: ['Pop'],
      })
      .expect(201);
    expect(registration.body.status).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(registration.body).not.toHaveProperty('applicationId');
    const verificationToken = new URL(verificationUrl).searchParams.get('token');
    expect(verificationToken).toEqual(expect.any(String));
    await request(server!)
      .post('/api/v1/artists/portal/verify-email')
      .set('Origin', origin)
      .send({ token: verificationToken })
      .expect(201)
      .expect(({ body }) => expect(body).toEqual({ verified: true, status: 'PENDING_REVIEW' }));
    const application = await prisma!.artistApplication.findUniqueOrThrow({
      where: { userId: (await prisma!.user.findUniqueOrThrow({ where: { email: artistEmail }, select: { id: true } })).id },
      select: { id: true },
    });
    const applicationId = application.id;
    await request(server!)
      .post('/api/v1/artists/portal/verify-email')
      .set('Origin', origin)
      .send({ token: verificationToken })
      .expect(201)
      .expect(({ body }) => expect(body.verified).toBe(true));
    expect(await prisma!.artistApplication.count({ where: { id: applicationId } })).toBe(1);

    const applicantLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: artistEmail, password })
      .expect(201);
    expect(applicantLogin.body.portalRole).toBe('APPLICANT');
    const applicantCookie = firstSetCookie(applicantLogin.headers['set-cookie']).split(';')[0];
    const applicantRefresh = await request(server!)
      .post('/api/v1/artists/portal/refresh')
      .set('Origin', origin)
      .set('Cookie', applicantCookie)
      .expect(201);
    expect(applicantRefresh.body.portalRole).toBe('APPLICANT');
    const applicantToken = applicantRefresh.body.accessToken as string;

    await prisma!.user.create({
      data: {
        email: operatorEmail,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        roles: ['OPERATOR'],
        profile: { create: { displayName: 'CI Operator' } },
      },
    });
    const operatorLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: operatorEmail, password })
      .expect(201);
    expect(operatorLogin.body.portalRole).toBe('OPERATOR');
    const operatorToken = operatorLogin.body.accessToken as string;

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'REQUEST_INFORMATION', note: 'Please provide proof that you own this recording.' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('INFORMATION_REQUESTED'));

    await request(server!)
      .get('/api/v1/artists/portal/application')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('INFORMATION_REQUESTED');
        expect(body.operatorNote).toContain('proof that you own this recording');
      });

    await request(server!)
      .post('/api/v1/artists/portal/application/respond')
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({ message: 'I own the recording and can provide the original project file.' })
      .expect(201)
      .expect(({ body }) => expect(body.status).toBe('PENDING_REVIEW'));

    await request(server!)
      .get('/api/v1/artists/portal/application')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('PENDING_REVIEW');
        expect(body.reviews.some((review: { action: string }) => review.action === 'ARTIST_RESPONSE')).toBe(true);
      });

    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('ARTIST_APPLICATION_PENDING'));

    await request(server!)
      .get('/api/v1/artists/operator/applications')
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.some((application: { id: string; status: string }) => application.id === applicationId && application.status === 'PENDING_REVIEW')).toBe(true);
      });

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'APPROVE' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('APPROVED'));

    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(200);

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'SUSPEND' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('SUSPENDED'));

    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(401);

    const suspendedLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: artistEmail, password })
      .expect(201);
    expect(suspendedLogin.body.portalRole).toBe('APPLICANT');

    await request(server!)
      .get('/api/v1/artists/portal/application')
      .set('Authorization', `Bearer ${suspendedLogin.body.accessToken}`)
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('SUSPENDED'));
  });

});
