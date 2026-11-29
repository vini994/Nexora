import {
  calculateBackoff,
  DEFAULT_RETRY_CONFIG,
  isPermanentError,
  PermanentError,
} from '../../packages/events/src/retry-policy';

describe('Retry Policy & Backoff Utilities', () => {
  it('exposes production default retry config', () => {
    expect(DEFAULT_RETRY_CONFIG.maxRetries).toBe(3);
    expect(DEFAULT_RETRY_CONFIG.initialDelayMs).toBe(200);
    expect(DEFAULT_RETRY_CONFIG.backoffMultiplier).toBe(2);
  });

  it('calculates exponential backoff with jitter and respects maxDelayMs', () => {
    const config = {
      maxRetries: 5,
      initialDelayMs: 100,
      maxDelayMs: 1000,
      backoffMultiplier: 2,
    };

    // attempt 0: ~100ms
    const delay0 = calculateBackoff(0, config);
    expect(delay0).toBeGreaterThanOrEqual(100);
    expect(delay0).toBeLessThanOrEqual(150);

    // attempt 1: ~200ms
    const delay1 = calculateBackoff(1, config);
    expect(delay1).toBeGreaterThanOrEqual(200);
    expect(delay1).toBeLessThanOrEqual(250);

    // attempt 2: ~400ms
    const delay2 = calculateBackoff(2, config);
    expect(delay2).toBeGreaterThanOrEqual(400);
    expect(delay2).toBeLessThanOrEqual(450);

    // high attempt capped at maxDelayMs
    const delay10 = calculateBackoff(10, config);
    expect(delay10).toBe(1000);
  });

  it('correctly classifies PermanentError and syntax errors as non-retriable', () => {
    expect(isPermanentError(new PermanentError('Invalid domain payload'))).toBe(true);
    expect(isPermanentError(new SyntaxError('Unexpected token'))).toBe(true);

    const zodLikeError = new Error('Validation failed');
    zodLikeError.name = 'ZodError';
    expect(isPermanentError(zodLikeError)).toBe(true);

    const validationLikeError = new Error('Field required');
    validationLikeError.name = 'ValidationError';
    expect(isPermanentError(validationLikeError)).toBe(true);
  });

  it('classifies transient errors as retriable', () => {
    expect(isPermanentError(new Error('Connection reset by peer'))).toBe(false);
    expect(isPermanentError(new Error('Timeout acquiring pool connection'))).toBe(false);
    expect(isPermanentError(new Error('Kafka broker unavailable'))).toBe(false);
  });
});
