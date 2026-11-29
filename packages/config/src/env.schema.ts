import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const booleanFromEnv = z.preprocess((value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0' || normalized === '') return false;
  }
  return value;
}, z.boolean());

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    SERVICE_NAME: z.string().min(1).default('nexora'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    REALTIME_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    SHUTDOWN_GRACE_MS: z.coerce.number().int().min(100).max(120_000).default(10_000),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    BODY_LIMIT: z.string().min(1).default('1mb'),
    RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1000).default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(100),
    SWAGGER_ENABLED: booleanFromEnv.default(true),

    // Database (optional for basic local API startup without a live DB)
    DATABASE_URL: optionalNonEmptyString,
    TEST_DATABASE_URL: optionalNonEmptyString,
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),

    // Redis
    REDIS_URL: optionalNonEmptyString,

    // Kafka (comma-separated brokers)
    KAFKA_BROKERS: optionalNonEmptyString,
    KAFKA_CLIENT_ID: z.string().min(1).default('nexora'),
    KAFKA_CONSUMER_GROUP: z.string().min(1).default('nexora-worker'),

    // Auth / JWT
    JWT_SECRET: optionalNonEmptyString,
    JWT_EXPIRES_IN: z.string().min(1).default('15m'),
    JWT_ISSUER: z.string().min(1).default('nexora-api'),
    JWT_AUDIENCE: z.string().min(1).default('nexora-clients'),

    // Object Storage (S3)
    STORAGE_DRIVER: z.enum(['s3', 'memory']).default('s3'),
    S3_ENDPOINT: optionalNonEmptyString,
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: optionalNonEmptyString.default('nexora-documents'),
    S3_ACCESS_KEY_ID: optionalNonEmptyString,
    S3_SECRET_ACCESS_KEY: optionalNonEmptyString,
    S3_FORCE_PATH_STYLE: booleanFromEnv.default(true),
    MAX_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).default(52_428_800),

    // LLM Provider
    LLM_PROVIDER: z.enum(['openai', 'anthropic', 'google', 'azure', 'local']).default('openai'),
    LLM_API_KEY: optionalNonEmptyString,
    LLM_MODEL: z.string().min(1).default('gpt-4o-mini'),

    // Embeddings & Search Provider
    EMBEDDING_PROVIDER: z.enum(['deterministic', 'openai', 'mock']).default('deterministic'),
    EMBEDDING_API_KEY: optionalNonEmptyString,
    EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
    EMBEDDING_DIMENSIONS: z.coerce.number().int().default(1536),
    SEARCH_PROVIDER: z.enum(['postgres', 'memory']).default('postgres'),
    HYBRID_SEARCH_RRF_K: z.coerce.number().int().positive().default(60),

    // OAuth & Integrations
    INTEGRATION_ENCRYPTION_KEY: optionalNonEmptyString,
    OAUTH_GITHUB_CLIENT_ID: optionalNonEmptyString,
    OAUTH_GITHUB_CLIENT_SECRET: optionalNonEmptyString,
    OAUTH_GITHUB_WEBHOOK_SECRET: optionalNonEmptyString,
    OAUTH_GOOGLE_CLIENT_ID: optionalNonEmptyString,
    OAUTH_GOOGLE_CLIENT_SECRET: optionalNonEmptyString,
    OAUTH_GOOGLE_WEBHOOK_SECRET: optionalNonEmptyString,

    // Observability
    OTEL_ENABLED: booleanFromEnv.default(false),
    OTEL_EXPORTER_OTLP_ENDPOINT: optionalNonEmptyString,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be at least 32 characters in production',
        });
      }
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production',
        });
      }
      if (env.CORS_ORIGIN === '*') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGIN'],
          message: 'CORS_ORIGIN cannot be wildcard (*) in production',
        });
      }
    }
  });

export type AppEnv = z.infer<typeof EnvSchema>;

export function validateEnv(rawEnv: Record<string, unknown> = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}

export function parseKafkaBrokers(brokers?: string): string[] {
  if (!brokers) return [];
  return brokers
    .split(',')
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
}
