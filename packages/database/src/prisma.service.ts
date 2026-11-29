import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { DependencyCheck } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly databaseConfigured: boolean;

  constructor(
    @Inject(APP_ENV_TOKEN) env: AppEnv,
    private readonly logger: StructuredLoggerService,
  ) {
    super(
      env.DATABASE_URL
        ? {
            datasources: {
              db: { url: env.DATABASE_URL },
            },
          }
        : undefined,
    );
    this.databaseConfigured = Boolean(env.DATABASE_URL);
  }

  async onModuleInit(): Promise<void> {
    if (!this.databaseConfigured) {
      this.logger.warn(
        'DATABASE_URL is not configured; skipping eager PostgreSQL connection',
        PrismaService.name,
      );
      return;
    }

    try {
      await this.$connect();
      this.logger.log('PostgreSQL connection established', PrismaService.name);
    } catch (error) {
      this.logger.warn(
        `PostgreSQL connection deferred (${error instanceof Error ? error.message : 'unknown error'})`,
        PrismaService.name,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.databaseConfigured) {
      return;
    }
    await this.$disconnect();
    this.logger.log('PostgreSQL connection closed', PrismaService.name);
  }

  async checkHealth(): Promise<DependencyCheck> {
    if (!this.databaseConfigured) {
      return {
        status: 'skipped',
        message: 'DATABASE_URL not configured',
      };
    }

    const start = performance.now();
    try {
      await this.$queryRaw`SELECT 1`;
      return {
        status: 'up',
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Math.round(performance.now() - start),
        message: error instanceof Error ? error.message : 'Database health check failed',
      };
    }
  }
}
