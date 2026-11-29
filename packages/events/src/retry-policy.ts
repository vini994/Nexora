export class PermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentError';
  }
}

export interface RetryConfig {
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  initialDelayMs: 200,
  maxDelayMs: 5000,
  backoffMultiplier: 2,
};

export function calculateBackoff(
  attempt: number,
  config: RetryConfig = DEFAULT_RETRY_CONFIG,
): number {
  const delay = config.initialDelayMs * Math.pow(config.backoffMultiplier, attempt);
  const jitter = Math.random() * (config.initialDelayMs * 0.5);
  return Math.min(delay + jitter, config.maxDelayMs);
}

export function isPermanentError(error: unknown): boolean {
  if (error instanceof PermanentError) {
    return true;
  }
  if (error instanceof SyntaxError) {
    return true;
  }
  if (error && typeof error === 'object' && 'name' in error) {
    const name = (error as { name: string }).name;
    if (name === 'ZodError' || name === 'ValidationError' || name === 'BadRequestException') {
      return true;
    }
  }
  return false;
}
