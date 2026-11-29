import { Injectable, type NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestContext } from './request-context';

export const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9._-]{1,128}$/;

interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  requestId?: string;
}

interface HttpResponseLike {
  setHeader(name: string, value: string): void;
}

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: HttpRequestLike, res: HttpResponseLike, next: () => void): void {
    const incoming = req.headers[REQUEST_ID_HEADER];
    const headerValue = Array.isArray(incoming) ? incoming[0] : incoming;
    const trimmed = typeof headerValue === 'string' ? headerValue.trim() : '';
    const requestId = SAFE_REQUEST_ID_PATTERN.test(trimmed) ? trimmed : randomUUID();

    req.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);

    RequestContext.run({ requestId, correlationId: requestId }, () => {
      next();
    });
  }
}
