import {
  ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger,
} from '@nestjs/common';
import { throwError } from 'rxjs';
import type { Request, Response } from 'express';

type RequestWithId = Request & { requestId?: string };

type ErrorResponse = {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
};

const STATUS_CODES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_ERROR',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
};

const SAFE_MESSAGES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Please check the information and try again.',
  [HttpStatus.UNAUTHORIZED]: 'Your session is invalid or has expired. Please sign in again.',
  [HttpStatus.FORBIDDEN]: 'You do not have permission to perform this action.',
  [HttpStatus.NOT_FOUND]: 'The requested resource could not be found.',
  [HttpStatus.CONFLICT]: 'This action conflicts with the current state. Refresh and try again.',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'The submitted request is too large.',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Some submitted information needs your attention.',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too many requests. Please wait before trying again.',
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') return throwError(() => exception);

    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<RequestWithId>();
    const requestId = request.requestId;
    const isHttpException = exception instanceof HttpException;
    const statusCode = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const payload = isHttpException ? exception.getResponse() : null;
    const payloadObject = payload && typeof payload === 'object'
      ? payload as Record<string, unknown>
      : null;
    const rawMessage = payloadObject?.message ?? payload;
    const validationDetails = Array.isArray(rawMessage) ? rawMessage : undefined;
    const suppliedCode = typeof payloadObject?.code === 'string'
      ? payloadObject.code
      : undefined;
    const code = suppliedCode ?? STATUS_CODES[statusCode] ?? 'INTERNAL_SERVER_ERROR';
    const isServerError = statusCode >= 500;
    const safeMessage = isServerError
      ? 'Something went wrong on our side. Please try again.'
      : typeof rawMessage === 'string'
        ? rawMessage
        : SAFE_MESSAGES[statusCode] ?? 'We could not complete your request. Please try again.';

    const body: ErrorResponse = {
      statusCode,
      code,
      message: safeMessage,
      ...(validationDetails ? { details: validationDetails } : {}),
      ...(requestId ? { requestId } : {}),
    };

    if (isServerError) {
      const error = exception instanceof Error ? exception : undefined;
      this.logger.error(JSON.stringify({
        event: 'http_request_failed',
        requestId,
        method: request.method,
        path: request.path,
        statusCode,
        errorName: error?.name ?? 'UnknownError',
      }), error?.stack);
    }

    if (!response.headersSent) response.status(statusCode).json(body);
  }
}
