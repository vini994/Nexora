import { Injectable, type LoggerService } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import { RequestContext, redactSensitiveFields, redactSensitiveText } from '@nexora/common';
import pino, { type Logger as PinoLogger } from 'pino';

export interface LoggerOptions {
  serviceName: string;
  level?: string;
}

@Injectable()
export class StructuredLoggerService implements LoggerService {
  private readonly logger: PinoLogger;

  constructor(options: LoggerOptions) {
    this.logger = pino({
      name: options.serviceName,
      level: options.level ?? 'info',
      base: { service: options.serviceName },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: {
        paths: [
          'password',
          'token',
          'secret',
          'apiKey',
          'authorization',
          'cookie',
          '*.password',
          '*.token',
          '*.secret',
          '*.apiKey',
          '*.authorization',
          'data.password',
          'data.token',
          'data.secret',
          'data.apiKey',
          'data.authorization',
        ],
        censor: '[REDACTED]',
      },
    });
  }

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  error(message: unknown, traceStack?: string, context?: string): void {
    this.write('error', message, context, traceStack ? { stack: traceStack } : undefined);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  verbose(message: unknown, context?: string): void {
    this.write('trace', message, context);
  }

  private write(
    level: 'info' | 'error' | 'warn' | 'debug' | 'trace',
    message: unknown,
    context?: string,
    extra?: Record<string, unknown>,
  ): void {
    const requestId = RequestContext.getRequestId();
    const activeSpan = trace.getActiveSpan();
    const spanContext = activeSpan?.spanContext();

    const bindings: Record<string, unknown> = {
      ...(context ? { context } : {}),
      ...(requestId ? { requestId } : {}),
      ...(spanContext ? { traceId: spanContext.traceId, spanId: spanContext.spanId } : {}),
      ...(extra?.stack && typeof extra.stack === 'string'
        ? { stack: redactSensitiveText(extra.stack) }
        : {}),
    };

    if (typeof message === 'string') {
      this.logger[level](bindings, redactSensitiveText(message));
      return;
    }

    if (message instanceof Error) {
      this.logger[level](
        { ...bindings, errorName: message.name },
        redactSensitiveText(message.message),
      );
      return;
    }

    this.logger[level]({ ...bindings, data: redactSensitiveFields(message) }, 'log_event');
  }
}
