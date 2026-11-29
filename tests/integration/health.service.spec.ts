import { Test } from '@nestjs/testing';
import { NexoraConfigModule } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import { EVENT_BUS_TOKEN, type EventBus } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import { HealthService } from '../../apps/api/src/health/health.service';

describe('HealthService (Integration)', () => {
  it('reports not_ready when a configured dependency is down', async () => {
    const mockPrisma = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'down', message: 'connection refused' }),
    };
    const mockRedis = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'skipped', message: 'not configured' }),
    };
    const mockEventBus: EventBus = {
      publish: jest.fn(),
      publishEnvelope: jest.fn(),
      subscribe: jest.fn(),
      subscribeEnvelope: jest.fn(),
      checkHealth: jest.fn().mockResolvedValue({ status: 'skipped', message: 'not configured' }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [NexoraConfigModule.forRoot({ serviceName: 'nexora-test' }), ObservabilityModule],
      providers: [
        HealthService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: EVENT_BUS_TOKEN, useValue: mockEventBus },
      ],
    }).compile();

    const healthService = moduleRef.get(HealthService);
    const readiness = await healthService.getReadiness();

    expect(readiness.ready).toBe(false);
    expect(readiness.body.status).toBe('not_ready');
    expect(readiness.body.checks.database?.status).toBe('down');
    expect(readiness.body.checks.redis?.status).toBe('skipped');

    await moduleRef.close();
  });
});
