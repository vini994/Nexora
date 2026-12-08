import { Global, Module, type DynamicModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { type AppEnv, validateEnv } from './env.schema';

export const APP_ENV_TOKEN = Symbol('APP_ENV_TOKEN');

export interface NexoraConfigModuleOptions {
  serviceName?: string;
  envFilePath?: string | string[];
}

@Global()
@Module({})
export class NexoraConfigModule {
  static forRoot(options: NexoraConfigModuleOptions = {}): DynamicModule {
    return {
      module: NexoraConfigModule,
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: process.env.NODE_ENV === 'test',
          envFilePath: options.envFilePath ?? ['.env.local', '.env'],
          validate: (raw) => {
            const merged = options.serviceName
              ? { SERVICE_NAME: options.serviceName, ...raw }
              : raw;
            return validateEnv(merged);
          },
        }),
      ],
      providers: [
        {
          provide: APP_ENV_TOKEN,
          inject: [ConfigService],
          useFactory: (configService: ConfigService<AppEnv, true>): AppEnv => ({
            NODE_ENV: configService.get('NODE_ENV', { infer: true }),
            SERVICE_NAME: configService.get('SERVICE_NAME', { infer: true }),
            API_PORT: configService.get('API_PORT', { infer: true }),
            REALTIME_PORT: configService.get('REALTIME_PORT', { infer: true }),
            LOG_LEVEL: configService.get('LOG_LEVEL', { infer: true }),
            SHUTDOWN_GRACE_MS: configService.get('SHUTDOWN_GRACE_MS', { infer: true }),
            CORS_ORIGIN: configService.get('CORS_ORIGIN', { infer: true }),
            BODY_LIMIT: configService.get('BODY_LIMIT', { infer: true }),
            RATE_LIMIT_TTL_MS: configService.get('RATE_LIMIT_TTL_MS', { infer: true }),
            RATE_LIMIT_MAX: configService.get('RATE_LIMIT_MAX', { infer: true }),
            SWAGGER_ENABLED: configService.get('SWAGGER_ENABLED', { infer: true }),
            DATABASE_URL: configService.get('DATABASE_URL', { infer: true }),
            TEST_DATABASE_URL: configService.get('TEST_DATABASE_URL', { infer: true }),
            DATABASE_POOL_SIZE: configService.get('DATABASE_POOL_SIZE', { infer: true }),
            REDIS_URL: configService.get('REDIS_URL', { infer: true }),
            KAFKA_BROKERS: configService.get('KAFKA_BROKERS', { infer: true }),
            KAFKA_CLIENT_ID: configService.get('KAFKA_CLIENT_ID', { infer: true }),
            KAFKA_CONSUMER_GROUP: configService.get('KAFKA_CONSUMER_GROUP', { infer: true }),
            JWT_SECRET: configService.get('JWT_SECRET', { infer: true }),
            JWT_EXPIRES_IN: configService.get('JWT_EXPIRES_IN', { infer: true }),
            JWT_ISSUER: configService.get('JWT_ISSUER', { infer: true }),
            JWT_AUDIENCE: configService.get('JWT_AUDIENCE', { infer: true }),
            STORAGE_DRIVER: configService.get('STORAGE_DRIVER', { infer: true }),
            S3_ENDPOINT: configService.get('S3_ENDPOINT', { infer: true }),
            S3_REGION: configService.get('S3_REGION', { infer: true }),
            S3_BUCKET: configService.get('S3_BUCKET', { infer: true }),
            S3_ACCESS_KEY_ID: configService.get('S3_ACCESS_KEY_ID', { infer: true }),
            S3_SECRET_ACCESS_KEY: configService.get('S3_SECRET_ACCESS_KEY', { infer: true }),
            S3_FORCE_PATH_STYLE: configService.get('S3_FORCE_PATH_STYLE', { infer: true }),
            MAX_FILE_SIZE_BYTES: configService.get('MAX_FILE_SIZE_BYTES', { infer: true }),
            AI_MODEL_RATES: configService.get('AI_MODEL_RATES', { infer: true }),
            LLM_PROVIDER: configService.get('LLM_PROVIDER', { infer: true }),
            LLM_API_KEY: configService.get('LLM_API_KEY', { infer: true }),
            LLM_MODEL: configService.get('LLM_MODEL', { infer: true }),
            EMBEDDING_PROVIDER: configService.get('EMBEDDING_PROVIDER', { infer: true }),
            EMBEDDING_API_KEY: configService.get('EMBEDDING_API_KEY', { infer: true }),
            EMBEDDING_MODEL: configService.get('EMBEDDING_MODEL', { infer: true }),
            EMBEDDING_DIMENSIONS: configService.get('EMBEDDING_DIMENSIONS', { infer: true }),
            SEARCH_PROVIDER: configService.get('SEARCH_PROVIDER', { infer: true }),
            HYBRID_SEARCH_RRF_K: configService.get('HYBRID_SEARCH_RRF_K', { infer: true }),
            INTEGRATION_ENCRYPTION_KEY: configService.get('INTEGRATION_ENCRYPTION_KEY', {
              infer: true,
            }),
            OAUTH_GITHUB_CLIENT_ID: configService.get('OAUTH_GITHUB_CLIENT_ID', { infer: true }),
            OAUTH_GITHUB_CLIENT_SECRET: configService.get('OAUTH_GITHUB_CLIENT_SECRET', {
              infer: true,
            }),
            OAUTH_GITHUB_WEBHOOK_SECRET: configService.get('OAUTH_GITHUB_WEBHOOK_SECRET', {
              infer: true,
            }),
            OAUTH_GOOGLE_CLIENT_ID: configService.get('OAUTH_GOOGLE_CLIENT_ID', { infer: true }),
            OAUTH_GOOGLE_CLIENT_SECRET: configService.get('OAUTH_GOOGLE_CLIENT_SECRET', {
              infer: true,
            }),
            OAUTH_GOOGLE_WEBHOOK_SECRET: configService.get('OAUTH_GOOGLE_WEBHOOK_SECRET', {
              infer: true,
            }),
            BILLING_PROVIDER: configService.get('BILLING_PROVIDER', { infer: true }),
            BILLING_PLANS: configService.get('BILLING_PLANS', { infer: true }),
            BILLING_RETURN_URL: configService.get('BILLING_RETURN_URL', { infer: true }),
            BILLING_GRACE_HOURS: configService.get('BILLING_GRACE_HOURS', { infer: true }),
            STRIPE_TEST_SECRET_KEY: configService.get('STRIPE_TEST_SECRET_KEY', { infer: true }),
            STRIPE_WEBHOOK_SECRET: configService.get('STRIPE_WEBHOOK_SECRET', { infer: true }),
            STRIPE_PRO_PRICE_ID: configService.get('STRIPE_PRO_PRICE_ID', { infer: true }),
            STRIPE_ENTERPRISE_PRICE_ID: configService.get('STRIPE_ENTERPRISE_PRICE_ID', {
              infer: true,
            }),
            IDENTITY_EMAIL_API_KEY: configService.get('IDENTITY_EMAIL_API_KEY', { infer: true }),
            IDENTITY_EMAIL_FROM: configService.get('IDENTITY_EMAIL_FROM', { infer: true }),
            INTEGRATION_KEYRING: configService.get('INTEGRATION_KEYRING', { infer: true }),
            INTEGRATION_KEY_VERSION: configService.get('INTEGRATION_KEY_VERSION', { infer: true }),
            OAUTH_REDIRECT_URIS: configService.get('OAUTH_REDIRECT_URIS', { infer: true }),
            RECORDING_ORIGINS: configService.get('RECORDING_ORIGINS', { infer: true }),
            MALWARE_SCANNER_HOST: configService.get('MALWARE_SCANNER_HOST', { infer: true }),
            MALWARE_SCANNER_PORT: configService.get('MALWARE_SCANNER_PORT', { infer: true }),
            OTEL_ENABLED: configService.get('OTEL_ENABLED', { infer: true }),
            OTEL_EXPORTER_OTLP_ENDPOINT: configService.get('OTEL_EXPORTER_OTLP_ENDPOINT', {
              infer: true,
            }),
          }),
        },
      ],
      exports: [ConfigModule, APP_ENV_TOKEN],
    };
  }
}
