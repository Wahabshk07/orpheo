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
  const verificationLinks = new Map<string, string>();
  const origin = process.env.WEB_URL ?? 'http://localhost:3000';

  beforeAll(async () => {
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
    jest.spyOn(app.get(EmailService), 'sendEmailVerification').mockImplementation(async (email, url) => {
      verificationLinks.set(email, url);
    });
  });

  afterAll(async () => {
    if (prisma && cleanupEmails.length) {
      await prisma.user.deleteMany({ where: { email: { in: cleanupEmails } } });
    }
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
    expect(registration.body.status).toBe('PENDING_REVIEW');
    expect(registration.body.emailVerificationRequired).toBe(true);
    const applicationId = registration.body.applicationId as string;
    const verificationToken = new URL(verificationLinks.get(artistEmail)!).searchParams.get('token')!;

    await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: artistEmail, password })
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('EMAIL_NOT_VERIFIED'));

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
    const workflowMarker = randomUUID();
    const createVerifiedApplication = async (email: string, displayName: string) => {
      cleanupEmails.push(email);
      const user = await prisma!.user.create({
        data: {
          email,
          passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
          emailVerifiedAt: new Date(),
          roles: ['LISTENER'],
          profile: { create: { displayName } },
          artistProfile: { create: { stageName: displayName, city: 'Lahore', genres: ['Pop'] } },
          artistApplication: { create: {} },
        },
        select: { artistApplication: { select: { id: true } } },
      });
      if (!user.artistApplication) throw new Error('Expected the test application to be created');
      return user.artistApplication.id;
    };
    const rejectedEmail = `workflow-${workflowMarker}-reject@example.com`;
    const concurrentEmail = `workflow-${workflowMarker}-concurrent@example.com`;
    const rejectedApplicationId = await createVerifiedApplication(rejectedEmail, 'Rejected workflow artist');
    const concurrentApplicationId = await createVerifiedApplication(concurrentEmail, 'Concurrent workflow artist');

    await request(server!)
      .get('/api/v1/artists/operator/applications')
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => expect(body.items.some((application: { id: string }) => application.id === applicationId)).toBe(false));

    await request(server!)
      .post('/api/v1/artists/portal/verify-email')
      .set('Origin', origin)
      .send({ token: verificationToken })
      .expect(201)
      .expect(({ body }) => expect(body.verified).toBe(true));
    await request(server!)
      .post('/api/v1/artists/portal/verify-email')
      .set('Origin', origin)
      .send({ token: verificationToken })
      .expect(401);

    const firstPage = await request(server!)
      .get(`/api/v1/artists/operator/applications?search=workflow-${workflowMarker}&page=1&pageSize=1`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200);
    expect(firstPage.body).toMatchObject({ total: 2, page: 1, pageSize: 1, totalPages: 2 });
    expect(firstPage.body.items).toHaveLength(1);
    const secondPage = await request(server!)
      .get(`/api/v1/artists/operator/applications?search=workflow-${workflowMarker}&page=2&pageSize=1`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200);
    expect(secondPage.body.items).toHaveLength(1);
    expect(secondPage.body.items[0].id).not.toBe(firstPage.body.items[0].id);
    await request(server!)
      .get('/api/v1/artists/operator/applications?page=0')
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(400);

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${rejectedApplicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'REJECT', note: 'The application does not meet the current criteria.' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('REJECTED'));
    await request(server!)
      .get(`/api/v1/artists/operator/applications?status=REJECTED&search=${encodeURIComponent(rejectedEmail)}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toHaveLength(1);
        expect(body.items[0].reviews[0]).toMatchObject({
          action: 'REJECT',
          note: 'The application does not meet the current criteria.',
          reviewer: { email: operatorEmail, profile: { displayName: 'CI Operator' } },
        });
      });
    expect((await prisma!.user.findUnique({ where: { email: rejectedEmail } }))?.roles).toEqual(['LISTENER']);

    const concurrentResults = await Promise.all([
      request(server!)
        .patch(`/api/v1/artists/operator/applications/${concurrentApplicationId}/review`)
        .set('Authorization', `Bearer ${operatorToken}`)
        .send({ action: 'APPROVE' }),
      request(server!)
        .patch(`/api/v1/artists/operator/applications/${concurrentApplicationId}/review`)
        .set('Authorization', `Bearer ${operatorToken}`)
        .send({ action: 'REJECT' }),
    ]);
    expect(concurrentResults.map(({ status }) => status).sort()).toEqual([200, 409]);
    const concurrentResult = concurrentResults.find(({ status }) => status === 200)!;
    await request(server!)
      .get(`/api/v1/artists/operator/applications?status=${concurrentResult.body.status}&search=${encodeURIComponent(concurrentEmail)}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toHaveLength(1);
        expect(body.items[0].reviews.filter((review: { action: string }) => ['APPROVE', 'REJECT'].includes(review.action))).toHaveLength(1);
      });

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

    const listenerEmail = `listener-${randomUUID()}@example.com`;
    cleanupEmails.push(listenerEmail);
    await prisma!.user.create({
      data: {
        email: listenerEmail, passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        roles: ['LISTENER'], profile: { create: { displayName: 'CI Listener' } },
      },
    });
    const listenerLogin = await request(server!)
      .post('/api/v1/auth/login')
      .send({ email: listenerEmail, password })
      .expect(201);
    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${listenerLogin.body.accessToken}`)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('NOT_AN_ARTIST_YET'));
    await request(server!)
      .get('/api/v1/artists/operator/applications')
      .set('Authorization', `Bearer ${listenerLogin.body.accessToken}`)
      .expect(403);
    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('NOT_AN_ARTIST_YET'));

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'REQUEST_INFORMATION', note: 'Please provide proof that you own this recording.' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('INFORMATION_REQUESTED'));
    await request(server!)
      .get(`/api/v1/artists/operator/applications?status=INFORMATION_REQUESTED&search=${encodeURIComponent(artistEmail)}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toHaveLength(1);
        expect(body.items[0].reviews[0]).toMatchObject({
          action: 'REQUEST_INFORMATION',
          reviewer: { email: operatorEmail, profile: { displayName: 'CI Operator' } },
        });
      });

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
      .post('/api/v1/artists/portal/application/respond')
      .set('Authorization', `Bearer ${applicantToken}`)
      .send({ message: 'A duplicate response must not be accepted.' })
      .expect(409);

    await request(server!)
      .get('/api/v1/artists/portal/application')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('PENDING_REVIEW');
        expect(body.reviews.some((review: { action: string }) => review.action === 'ARTIST_RESPONSE')).toBe(true);
      });

    await request(server!)
      .get(`/api/v1/artists/operator/applications?status=PENDING_REVIEW&search=${encodeURIComponent(artistEmail)}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toHaveLength(1);
        expect(body.items[0].operatorNote).toBeNull();
        expect(body.items[0].reviews).toEqual(expect.arrayContaining([
          expect.objectContaining({
            action: 'REQUEST_INFORMATION',
            reviewer: expect.objectContaining({ email: operatorEmail, profile: { displayName: 'CI Operator' } }),
          }),
          expect.objectContaining({
            action: 'ARTIST_RESPONSE',
            reviewer: expect.objectContaining({ email: artistEmail, profile: { displayName: 'CI Artist' } }),
          }),
        ]));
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
      .expect(({ body }) => expect(body.items.some((application: { id: string; status: string }) => application.id === applicationId && application.status === 'PENDING_REVIEW')).toBe(true));

    const existingListenerEmail = `existing-listener-${randomUUID()}@example.com`;
    cleanupEmails.push(existingListenerEmail);
    await prisma!.user.create({
      data: {
        email: existingListenerEmail, passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        emailVerifiedAt: new Date(), roles: ['LISTENER'],
        profile: { create: { displayName: 'Existing Listener' } },
      },
    });
    const existingApplication = await request(server!)
      .post('/api/v1/artists/portal/register')
      .set('Origin', origin)
      .send({
        email: existingListenerEmail, password, displayName: 'Existing Listener',
        stageName: 'Existing Listener Artist', city: 'Lahore', genres: ['Pop'],
      })
      .expect(201);
    expect(existingApplication.body).toMatchObject({ existingAccount: true, emailVerificationRequired: false });
    expect((await prisma!.user.findUnique({ where: { email: existingListenerEmail } }))?.roles).toEqual(['LISTENER']);
    expect(verificationLinks.has(existingListenerEmail)).toBe(false);
    const existingApplicantLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: existingListenerEmail, password })
      .expect(201);
    expect(existingApplicantLogin.body.portalRole).toBe('APPLICANT');
    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${existingApplicantLogin.body.accessToken}`)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('ARTIST_APPLICATION_PENDING'));

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'APPROVE' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('APPROVED'));

    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(401);
    const approvedLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: artistEmail, password })
      .expect(201);
    expect(approvedLogin.body.portalRole).toBe('ARTIST');
    const approvedToken = approvedLogin.body.accessToken as string;
    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${approvedToken}`)
      .expect(200);

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'SUSPEND' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('SUSPENDED'));

    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${approvedToken}`)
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

    await request(server!)
      .patch(`/api/v1/artists/operator/applications/${applicationId}/review`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ action: 'RESTORE' })
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('APPROVED'));

    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${suspendedLogin.body.accessToken}`)
      .expect(401);
    const restoredLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: artistEmail, password })
      .expect(201);
    expect(restoredLogin.body.portalRole).toBe('ARTIST');
    await request(server!)
      .get('/api/v1/artists/me')
      .set('Authorization', `Bearer ${restoredLogin.body.accessToken}`)
      .expect(200);
    await request(server!)
      .get(`/api/v1/artists/operator/applications?status=APPROVED&search=${encodeURIComponent(artistEmail)}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toHaveLength(1);
        expect(body.items[0].reviews.map((review: { action: string }) => review.action).sort()).toEqual([
          'RESTORE', 'SUSPEND', 'APPROVE', 'ARTIST_RESPONSE', 'REQUEST_INFORMATION',
        ].sort());
      });
  });

});
