import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { DependencyCheck } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly client: Redis | null;
  private readonly configured: boolean;

  constructor(
    @Inject(APP_ENV_TOKEN) env: AppEnv,
    private readonly logger: StructuredLoggerService,
  ) {
    this.configured = Boolean(env.REDIS_URL);
    this.client = env.REDIS_URL
      ? new Redis(env.REDIS_URL, {
          lazyConnect: true,
          connectTimeout: 2000,
          commandTimeout: 2000,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          retryStrategy: (times) => (times <= 2 ? 100 : null),
        })
      : null;

    if (this.client) {
      this.client.on('error', (error: Error) => {
        this.logger.warn(`Redis client error: ${error.message}`, RedisService.name);
      });
    }
  }

  isConfigured(): boolean {
    return this.configured;
  }

  isReady(): boolean {
    return Boolean(this.client && this.client.status === 'ready');
  }

  async onModuleInit(): Promise<void> {
    if (!this.client) {
      this.logger.warn(
        'REDIS_URL is not configured; skipping eager Redis connection',
        RedisService.name,
      );
      return;
    }

    try {
      await this.client.connect();
      this.logger.log('Redis connection established', RedisService.name);
    } catch (error) {
      this.logger.warn(
        `Redis connection deferred (${error instanceof Error ? error.message : 'unknown error'})`,
        RedisService.name,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) {
      return;
    }
    if (this.client.status === 'ready' || this.client.status === 'connect') {
      await this.client.quit().catch(() => undefined);
    } else {
      this.client.disconnect();
    }
    this.logger.log('Redis connection closed', RedisService.name);
  }

  async get(key: string): Promise<string | null> {
    const client = this.requireClient();
    return client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const client = this.requireClient();
    if (ttlSeconds !== undefined) {
      if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
        throw new Error('ttlSeconds must be a positive integer');
      }
      await client.set(key, value, 'EX', ttlSeconds);
      return;
    }
    await client.set(key, value);
  }

  async expire(key: string, ttlSeconds: number): Promise<boolean> {
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('ttlSeconds must be a positive integer');
    }
    const client = this.requireClient();
    const result = await client.expire(key, ttlSeconds);
    return result === 1;
  }

  async del(key: string): Promise<number> {
    const client = this.requireClient();
    return client.del(key);
  }

  async publish(channel: string, message: string): Promise<number> {
    const client = this.requireClient();
    return client.publish(channel, message);
  }

  createDuplicateConnection(): Redis {
    if (!this.client) {
      throw new Error('REDIS_URL is not configured');
    }
    return this.client.duplicate();
  }

  getClient(): Redis {
    return this.requireClient();
  }

  async checkHealth(): Promise<DependencyCheck> {
    if (!this.configured || !this.client) {
      return {
        status: 'skipped',
        message: 'REDIS_URL not configured',
      };
    }

    const start = performance.now();
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      const pong = await this.client.ping();
      if (pong !== 'PONG') {
        return {
          status: 'down',
          latencyMs: Math.round(performance.now() - start),
          message: `Unexpected PING response: ${String(pong)}`,
        };
      }
      return {
        status: 'up',
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Math.round(performance.now() - start),
        message: error instanceof Error ? error.message : 'Redis health check failed',
      };
    }
  }

  private requireClient(): Redis {
    if (!this.client) {
      throw new Error('REDIS_URL is not configured');
    }
    return this.client;
  }
}
