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
    const validateProduction = () =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'short',
        EMBEDDING_PROVIDER: 'openai',
        EMBEDDING_API_KEY: 'fixture',
      });
    expect(validateProduction).toThrow(/JWT_SECRET/);
    expect(validateProduction).toThrow(/DATABASE_URL/);
  });

  it('rejects wildcard CORS_ORIGIN in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-strong-secret-that-is-at-least-32-chars',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        CORS_ORIGIN: '*',
        EMBEDDING_PROVIDER: 'openai',
        EMBEDDING_API_KEY: 'fixture',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('rejects invalid port numbers', () => {
    expect(() => validateEnv({ API_PORT: '99999' })).toThrow(/Invalid environment configuration/);
    expect(() => validateEnv({ API_PORT: '0' })).toThrow(/Invalid environment configuration/);
  });

  it('requires a credentialed embedding provider in staging and preserves explicit local fixtures', () => {
    expect(() => validateEnv({ NODE_ENV: 'staging', EMBEDDING_PROVIDER: 'deterministic' })).toThrow(
      /EMBEDDING_PROVIDER/,
    );
    expect(() => validateEnv({ NODE_ENV: 'staging', EMBEDDING_PROVIDER: 'openai' })).toThrow(
      /EMBEDDING_API_KEY/,
    );
    expect(
      validateEnv({
        NODE_ENV: 'staging',
        EMBEDDING_PROVIDER: 'openai',
        EMBEDDING_API_KEY: 'fixture',
      }).EMBEDDING_PROVIDER,
    ).toBe('openai');
    expect(validateEnv({ NODE_ENV: 'development' }).EMBEDDING_PROVIDER).toBe('deterministic');
  });

  it('rejects unconfigured Stripe and live-key configuration before starting', () => {
    expect(() => validateEnv({ NODE_ENV: 'development', BILLING_PROVIDER: 'stripe' })).toThrow(
      /Stripe requires a non-production environment, test credentials/,
    );
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        BILLING_PROVIDER: 'stripe',
        STRIPE_TEST_SECRET_KEY: 'sk_live_fixture',
        STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
        STRIPE_PRO_PRICE_ID: 'price_fixture_pro',
        STRIPE_ENTERPRISE_PRICE_ID: 'price_fixture_enterprise',
        BILLING_RETURN_URL: 'http://localhost:5173/settings/billing',
      }),
    ).toThrow(/Stripe requires a non-production environment, test credentials/);
  });

  it('parses comma-separated Kafka brokers', () => {
    expect(parseKafkaBrokers('localhost:9092, kafka:29092 ')).toEqual([
      'localhost:9092',
      'kafka:29092',
    ]);
    expect(parseKafkaBrokers(undefined)).toEqual([]);
  });
});
