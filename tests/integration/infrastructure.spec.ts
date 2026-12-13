import { DistributedThrottleStorage } from '../../apps/api/src/security/distributed-throttle';
import { randomUUID } from 'node:crypto';
import { validateEnv } from '@nexora/config';
import {
  INTERNAL_PING_EVENT_TYPE,
  INTERNAL_PING_TOPIC,
  type InternalPingPayload,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { createDomainEvent, KafkaEventBus } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';

describe('Infrastructure Health & Failure Resilience (Integration)', () => {
  const logger = new StructuredLoggerService({ serviceName: 'nexora-infra-test', level: 'silent' });

  it('fails gracefully with status=down when PostgreSQL is unreachable', async () => {
    const env = validateEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://nexora:wrong@127.0.0.1:59999/nexora',
    });

    const prisma = new PrismaService(env, logger);
    const check = await prisma.checkHealth();

    expect(check.status).toBe('down');
    expect(check.message).toBeDefined();
    await prisma.onModuleDestroy();
  });

  it('fails gracefully with status=down when Redis is unreachable', async () => {
    const env = validateEnv({
      NODE_ENV: 'test',
      REDIS_URL: 'redis://127.0.0.1:59997',
    });

    const redis = new RedisService(env, logger);
    const check = await redis.checkHealth();

    expect(check.status).toBe('down');
    expect(check.message).toBeDefined();
    await redis.onModuleDestroy();
  });

  it('fails gracefully with status=down when Kafka is unreachable', async () => {
    const env = validateEnv({
      NODE_ENV: 'test',
      KAFKA_BROKERS: '127.0.0.1:59998',
    });

    const kafka = new KafkaEventBus(env, logger);
    const check = await kafka.checkHealth();

    expect(check.status).toBe('down');
    expect(check.message).toBeDefined();
    await kafka.onModuleDestroy();
  });

  const runLiveInfra = process.env.RUN_LIVE_INFRA_TESTS === 'true';
  (runLiveInfra ? it : it.skip)(
    'verifies live PostgreSQL, Redis (get/set/TTL), and Kafka (produce/consume) when RUN_LIVE_INFRA_TESTS=true',
    async () => {
      const env = validateEnv({
        NODE_ENV: 'test',
        DATABASE_URL: process.env.TEST_DATABASE_URL,
        REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
        KAFKA_BROKERS: process.env.KAFKA_BROKERS ?? 'localhost:9092',
      });

      // 1. PostgreSQL
      const prisma = new PrismaService(env, logger);
      await prisma.onModuleInit();
      const dbCheck = await prisma.checkHealth();
      expect(dbCheck.status).toBe('up');
      await prisma.onModuleDestroy();

      // 2. Redis
      const redis = new RedisService(env, logger);
      await redis.onModuleInit();
      const redisCheck = await redis.checkHealth();
      expect(redisCheck.status).toBe('up');

      const testKey = `nexora:test:${randomUUID()}`;
      await expect(redis.set(testKey, 'bad', 0)).rejects.toThrow(/positive integer/);
      await redis.set(testKey, 'ok', 30);
      expect(await redis.get(testKey)).toBe('ok');
      expect(await redis.expire(testKey, 60)).toBe(true);
      expect(await redis.del(testKey)).toBe(1);
      const throttleEnv = validateEnv({ ...env, NODE_ENV: 'development' });
      const first = new DistributedThrottleStorage(redis, throttleEnv);
      const second = new DistributedThrottleStorage(redis, throttleEnv);
      const windowKey = randomUUID();
      expect((await first.increment(windowKey, 10000, 1, 10000, 'default')).isBlocked).toBe(false);
      expect((await second.increment(windowKey, 10000, 1, 10000, 'default')).isBlocked).toBe(true);
      await redis.onModuleDestroy();

      // 3. Kafka produce + consume internal ping event
      const kafka = new KafkaEventBus(env, logger);
      const kafkaCheck = await kafka.checkHealth();
      expect(kafkaCheck.status).toBe('up');

      const pingId = randomUUID();
      let received: InternalPingPayload | undefined;

      const subscription = await kafka.subscribe<InternalPingPayload>(
        {
          topic: INTERNAL_PING_TOPIC,
          groupId: `nexora-test-${randomUUID()}`,
          fromBeginning: true,
        },
        async (event) => {
          if (event.payload.pingId === pingId) {
            received = event.payload;
          }
        },
      );

      const pingEvent = createDomainEvent<InternalPingPayload>({
        eventType: INTERNAL_PING_EVENT_TYPE,
        producer: 'nexora-integration-test',
        payload: {
          pingId,
          source: 'integration-test',
          sentAt: new Date().toISOString(),
        },
      });

      await kafka.publish(INTERNAL_PING_TOPIC, pingEvent);

      const deadline = Date.now() + 10_000;
      while (!received && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150));
      }

      await subscription.stop();
      await kafka.onModuleDestroy();

      expect(received?.pingId).toBe(pingId);
    },
    20_000,
  );
});
