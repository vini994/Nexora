import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorResponse } from '@nexora/contracts';
import { AppException } from './app.exception';
import { RequestContext } from './request-context';

interface HttpRequestLike {
  url?: string;
  originalUrl?: string;
  requestId?: string;
}

interface HttpResponseLike {
  status(code: number): HttpResponseLike;
  json(body: unknown): void;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<HttpRequestLike>();
    const response = ctx.getResponse<HttpResponseLike>();

    const requestId = request.requestId ?? RequestContext.getRequestId();
    const path = request.originalUrl ?? request.url ?? '/';
    const timestamp = new Date().toISOString();

    const { statusCode, code, message, details } = this.normalizeException(exception);

    if (statusCode >= 500) {
      this.logger.error(
        `[${requestId ?? 'no-req-id'}] ${code}: ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const body: ApiErrorResponse = {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
      meta: {
        requestId,
        timestamp,
        path,
        statusCode,
      },
    };

    response.status(statusCode).json(body);
  }

  private normalizeException(exception: unknown): {
    statusCode: number;
    code: string;
    message: string;
    details?: unknown;
  } {
    if (exception instanceof AppException) {
      return {
        statusCode: exception.getStatus(),
        code: exception.code,
        message: exception.message,
        details: exception.details,
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        return {
          statusCode,
          code: `HTTP_${statusCode}`,
          message: res,
        };
      }
      if (typeof res === 'object' && res !== null) {
        const record = res as Record<string, unknown>;
        const msg =
          typeof record.message === 'string'
            ? record.message
            : Array.isArray(record.message)
              ? record.message.join('; ')
              : exception.message;
        const code = typeof record.code === 'string' ? record.code : `HTTP_${statusCode}`;
        return {
          statusCode,
          code,
          message: msg,
          details: record.details,
        };
      }
      return {
        statusCode,
        code: `HTTP_${statusCode}`,
        message: exception.message,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    };
  }
}
