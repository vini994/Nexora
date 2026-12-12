import { NexoraApiError } from '@nexora/api-client';

export class ApiError extends Error {
  readonly retryAt: number;

  constructor(
    readonly code: string,
    message: string,
    readonly requestId: string,
    readonly status = 400,
    readonly validation: { field: string; message: string }[] = [],
    readonly retryAfter = 0,
  ) {
    super(message);
    this.retryAt = Date.now() + retryAfter * 1000;
  }
}

export function apiError(error: unknown): unknown {
  if (!(error instanceof NexoraApiError)) return error;
  const raw = error.retryAfter;
  const seconds = raw === null ? 0 : Number(raw);
  const retryAfter = Number.isFinite(seconds)
    ? Math.max(0, seconds)
    : Math.max(0, (Date.parse(raw ?? '') - Date.now()) / 1000) || 0;

  return new ApiError(
    error.code,
    error.message,
    error.requestId ?? '',
    error.status,
    error.validation?.map(({ field, constraints }) => ({ field, message: constraints.join(' ') })),
    retryAfter,
  );
}

export function unavailable(): Promise<never> {
  return Promise.reject(
    new ApiError(
      'FEATURE_UNAVAILABLE',
      'This feature is available in the design preview. Live workspace integration is pending.',
      '',
      501,
    ),
  );
}
