import { HttpException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import type { Response } from 'express';
import { ApiExceptionFilter } from './api-exception.filter';

describe('ApiExceptionFilter', () => {
  function createHost(requestId = 'req-test-123') {
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      headersSent: false,
    } as unknown as Response;
    const request = { requestId, method: 'POST', path: '/api/v1/rooms' };
    const host = {
      getType: () => 'http',
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => request,
      }),
    } as unknown as ArgumentsHost;
    return { host, response };
  }

  it('returns a stable validation error without losing field details', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = createHost();
    filter.catch(new HttpException({
      statusCode: 400,
      message: ['email must be an email'],
      error: 'Bad Request',
    }, HttpStatus.BAD_REQUEST), host);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Please check the information and try again.',
      details: ['email must be an email'],
      requestId: 'req-test-123',
    });
  });

  it('hides internal server error details from the client', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = createHost();
    filter.catch(new Error('database password or SQL details'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Something went wrong on our side. Please try again.',
      requestId: 'req-test-123',
    });
  });

  it('preserves safe domain error codes and messages', () => {
    const filter = new ApiExceptionFilter();
    const { host, response } = createHost();
    filter.catch(new HttpException({
      code: 'ARTIST_APPLICATION_PENDING',
      message: 'Your application is under review.',
    }, HttpStatus.FORBIDDEN), host);

    expect(response.json).toHaveBeenCalledWith({
      statusCode: 403,
      code: 'ARTIST_APPLICATION_PENDING',
      message: 'Your application is under review.',
      requestId: 'req-test-123',
    });
  });
});
