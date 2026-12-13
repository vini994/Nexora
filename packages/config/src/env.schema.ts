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

const featureSchema = z.enum(['AI', 'AGENTS', 'INTEGRATIONS', 'DOCUMENTS']);
const limit = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const planSchema = z
  .object({
    members: limit,
    projects: limit,
    documentBytes: limit,
    aiTokens: limit,
    agentRuns: limit,
    integrations: limit,
    features: z.array(featureSchema),
  })
  .strict();

export const defaultBillingPlans = {
  FREE: {
    members: 10,
    projects: 20,
    documentBytes: 1_073_741_824,
    aiTokens: 2_000_000,
    agentRuns: 100,
    integrations: 3,
  },
  PRO: {
    members: 100,
    projects: 250,
    documentBytes: 107_374_182_400,
    aiTokens: 20_000_000,
    agentRuns: 2500,
    integrations: 25,
  },
  ENTERPRISE: {
    members: 1000,
    projects: 2500,
    documentBytes: 1_099_511_627_776,
    aiTokens: 100_000_000,
    agentRuns: 25000,
    integrations: 100,
  },
};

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
    AI_MODEL_RATES: z.preprocess(
      (value) => {
        if (typeof value !== 'string') return value;
        try {
          return JSON.parse(value) as unknown;
        } catch {
          return value;
        }
      },
      z
        .record(
          z.string(),
          z.object({ input: z.number().nonnegative(), output: z.number().nonnegative() }),
        )
        .optional(),
    ),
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

    BILLING_PROVIDER: z.enum(['disabled', 'local', 'stripe']).default('disabled'),
    BILLING_PLANS: z.preprocess(
      (value) => {
        if (typeof value !== 'string' || !value.trim()) return value || undefined;
        try {
          return JSON.parse(value) as unknown;
        } catch {
          return value;
        }
      },
      z.object({ FREE: planSchema, PRO: planSchema, ENTERPRISE: planSchema }).strict().optional(),
    ),
    BILLING_RETURN_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .url()
        .refine((value) => {
          const url = new URL(value);
          return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
        })
        .optional(),
    ),
    BILLING_GRACE_HOURS: z.coerce.number().int().min(0).max(720).default(72),
    STRIPE_TEST_SECRET_KEY: optionalNonEmptyString,
    STRIPE_WEBHOOK_SECRET: optionalNonEmptyString,
    STRIPE_PRO_PRICE_ID: optionalNonEmptyString,
    STRIPE_ENTERPRISE_PRICE_ID: optionalNonEmptyString,

    IDENTITY_EMAIL_API_KEY: optionalNonEmptyString,
    IDENTITY_EMAIL_FROM: optionalNonEmptyString,
    INTEGRATION_KEYRING: optionalNonEmptyString,
    INTEGRATION_KEY_VERSION: z.coerce.number().int().positive().max(65535).default(1),
    OAUTH_REDIRECT_URIS: optionalNonEmptyString,
    MEETING_AI_PROVIDER: z.enum(['disabled', 'openai']).optional(),
    RECORDING_ORIGINS: optionalNonEmptyString,
    MALWARE_SCANNER_HOST: optionalNonEmptyString,
    MALWARE_SCANNER_PORT: z.coerce.number().int().min(1).max(65535).default(3310),

    // Observability
    OTEL_ENABLED: booleanFromEnv.default(false),
    OTEL_EXPORTER_OTLP_ENDPOINT: optionalNonEmptyString,
  })
  .superRefine((env, ctx) => {
    for (const value of env.CORS_ORIGIN.split(',').map((entry) => entry.trim())) {
      try {
        const url = new URL(value);
        if (url.origin !== value || !['http:', 'https:'].includes(url.protocol))
          throw new Error('Expected exact origin');
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'Use exact HTTP(S) origins',
        });
      }
    }
    if (env.BILLING_PLANS && env.BILLING_PLANS.FREE.members < 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['BILLING_PLANS'],
        message: 'FREE must allow the initial workspace owner',
      });
    }
    if (env.BILLING_PROVIDER === 'local' && !['development', 'test'].includes(env.NODE_ENV)) {
      ctx.addIssue({
        code: 'custom',
        path: ['BILLING_PROVIDER'],
        message: 'Local billing requires development or test',
      });
    }
    if (env.BILLING_PROVIDER === 'stripe') {
      if (
        env.NODE_ENV === 'production' ||
        !env.STRIPE_TEST_SECRET_KEY?.startsWith('sk_test_') ||
        !env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_') ||
        !env.STRIPE_PRO_PRICE_ID?.startsWith('price_') ||
        !env.STRIPE_ENTERPRISE_PRICE_ID?.startsWith('price_') ||
        env.STRIPE_PRO_PRICE_ID === env.STRIPE_ENTERPRISE_PRICE_ID ||
        !env.BILLING_RETURN_URL
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['BILLING_PROVIDER'],
          message:
            'Stripe requires a non-production environment, test credentials, distinct price IDs and a return URL',
        });
      }
    }
    if (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production') {
      if (env.EMBEDDING_PROVIDER !== 'openai' || !env.EMBEDDING_API_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['EMBEDDING_PROVIDER'],
          message: 'Staging and production require openai and EMBEDDING_API_KEY',
        });
      }
    }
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
