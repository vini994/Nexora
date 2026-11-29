import { parseKafkaBrokers, validateEnv } from '@nexora/config';

describe('Environment Configuration Validation', () => {
  it('loads valid defaults for local development without external services', () => {
    const env = validateEnv({ NODE_ENV: 'development' });

    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(3000);
    expect(env.REALTIME_PORT).toBe(3001);
    expect(env.OTEL_ENABLED).toBe(false);
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it('rejects weak or missing JWT_SECRET and DATABASE_URL in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'short',
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it('rejects wildcard CORS_ORIGIN in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-strong-secret-that-is-at-least-32-chars',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('rejects invalid port numbers', () => {
    expect(() => validateEnv({ API_PORT: '99999' })).toThrow(/Invalid environment configuration/);
    expect(() => validateEnv({ API_PORT: '0' })).toThrow(/Invalid environment configuration/);
  });

  it('parses comma-separated Kafka brokers', () => {
    expect(parseKafkaBrokers('localhost:9092, kafka:29092 ')).toEqual([
      'localhost:9092',
      'kafka:29092',
    ]);
    expect(parseKafkaBrokers(undefined)).toEqual([]);
  });
});
