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

describe('Artist application review HTTP flow (integration)', () => {
  let app: INestApplication | undefined;
  let server: ReturnType<INestApplication['getHttpServer']> | undefined;
  let prisma: PrismaService | undefined;
  const artistEmail = `artist-${randomUUID()}@example.com`;
  const operatorEmail = `operator-${randomUUID()}@example.com`;
  const password = 'Orpheo-test-password-2026';
  const origin = process.env.WEB_URL ?? 'http://localhost:3000';

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) await prisma.user.deleteMany({ where: { email: { in: [artistEmail, operatorEmail] } } });
    await app?.close();
  });

  it('lets an applicant respond to an operator request without granting Artist Studio access', async () => {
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
    const applicationId = registration.body.applicationId as string;

    const applicantLogin = await request(server!)
      .post('/api/v1/artists/portal/login')
      .set('Origin', origin)
      .send({ email: artistEmail, password })
      .expect(201);
    expect(applicantLogin.body.portalRole).toBe('APPLICANT');
    const rawSetCookie = applicantLogin.headers['set-cookie'];
    const applicantCookieHeader = Array.isArray(rawSetCookie) ? rawSetCookie[0] : rawSetCookie;
    expect(applicantCookieHeader).toContain('orpheo_artist_refresh=');
    const applicantCookie = String(applicantCookieHeader).split(';')[0];
    const applicantRefresh = await request(server!)
      .post('/api/v1/artists/portal/refresh')
      .set('Origin', origin)
      .set('Cookie', applicantCookie)
      .expect(201);
    expect(applicantRefresh.body.portalRole).toBe('APPLICANT');
    const applicantToken = applicantRefresh.body.accessToken as string;

    await request(server!)
      .get('/api/v1/artists/portal/application')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('PENDING_REVIEW'));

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
  });
});
