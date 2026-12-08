import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ApiErrorResponse } from '@nexora/contracts';
import { AppException } from './app.exception';
import { redactSensitiveFields, redactSensitiveText } from './security-data';
import { RequestContext } from './request-context';

interface HttpRequestLike {
  url?: string;
  originalUrl?: string;
  requestId?: string;
}

interface HttpResponseLike {
  status(code: number): HttpResponseLike;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<HttpRequestLike>();
    const response = ctx.getResponse<HttpResponseLike>();

    const requestId = request.requestId ?? RequestContext.getRequestId() ?? randomUUID();
    response.setHeader('X-Request-Id', requestId);
    const path = (request.originalUrl ?? request.url ?? '/').split('?')[0] ?? '/';
    const timestamp = new Date().toISOString();

    const { statusCode, code, message, details } = this.normalizeException(exception);

    if (statusCode >= 500) {
      this.logger.error(
        `[${requestId ?? 'no-req-id'}] ${code}: ${message}`,
        exception instanceof Error ? exception.name : undefined,
      );
    }

    const validation =
      Array.isArray(details) && code === 'VALIDATION_ERROR'
        ? details.flatMap((item: unknown) => {
            if (!item || typeof item !== 'object') return [];
            const entry = item as { field?: unknown; constraints?: unknown };
            if (typeof entry.field !== 'string' || !Array.isArray(entry.constraints)) return [];
            return [
              {
                field: entry.field,
                constraints: entry.constraints
                  .filter((message: unknown): message is string => typeof message === 'string')
                  .map(redactSensitiveText),
              },
            ];
          })
        : undefined;
    const body: ApiErrorResponse = {
      error: {
        code,
        message: redactSensitiveText(message),
        ...(validation ? { validation } : {}),
        ...(details !== undefined ? { details: redactSensitiveFields(details) } : {}),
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
