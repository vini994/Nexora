import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { DependencyCheck, LivenessResponse, ReadinessResponse } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { EVENT_BUS_TOKEN, type EventBus } from '@nexora/events';
import { RedisService } from '@nexora/redis';

@Injectable()
export class HealthService {
  constructor(
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
  ) {}

  getLiveness(): LivenessResponse {
    return {
      status: 'ok',
      service: this.env.SERVICE_NAME,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  async getReadiness(): Promise<{ ready: boolean; body: ReadinessResponse }> {
    const [database, redis, kafka] = await Promise.all([
      this.prisma.checkHealth(),
      this.redis.checkHealth(),
      this.eventBus.checkHealth(),
    ]);

    const checks: Record<string, DependencyCheck> = {
      database,
      redis,
      kafka,
    };

    const hasDownDependency = Object.values(checks).some((check) => check.status === 'down');

    return {
      ready: !hasDownDependency,
      body: {
        status: hasDownDependency ? 'not_ready' : 'ready',
        service: this.env.SERVICE_NAME,
        timestamp: new Date().toISOString(),
        checks,
      },
    };
  }
}
