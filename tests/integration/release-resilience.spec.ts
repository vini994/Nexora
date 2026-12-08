import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { validateEnv } from '@nexora/config';
import {
  getDeadLetterTopic,
  getDomainTopicForAggregate,
  type EventEnvelope,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import {
  DeadLetterService,
  EventMetricsService,
  IdempotencyService,
  KafkaEventBus,
  OutboxRelayService,
  createEventEnvelope,
} from '@nexora/events';
import { StructuredLoggerService, TelemetryService } from '@nexora/observability';

async function until<T>(check: () => Promise<T>, condition: (value: T) => boolean) {
  for (let i = 0; i < 120; i++) {
    const result = await check();
    if (condition(result)) return result;
    await delay(150);
  }
  throw new Error('Release event did not converge');
}

const live = process.env.RUN_LIVE_INFRA_TESTS === 'true' ? describe : describe.skip;
live('Release gate over live Kafka and PostgreSQL', () => {
  it('recovers an interrupted publish and applies a replay after the broker-ack window once', async () => {
    const databaseUrl = process.env.TEST_DATABASE_URL;
    if (!databaseUrl) throw new Error('Set TEST_DATABASE_URL to a disposable database');
    const env = validateEnv({
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      KAFKA_BROKERS: process.env.KAFKA_BROKERS ?? 'localhost:9092',
    });
    const logger = new StructuredLoggerService({
      serviceName: 'release-resilience-test',
      level: 'silent',
    });
    const prisma = new PrismaService(env, logger);
    const broker = new KafkaEventBus(env, logger);
    const unavailable = new KafkaEventBus({ ...env, KAFKA_BROKERS: '127.0.0.1:59998' }, logger);
    const idem = new IdempotencyService(prisma, logger);
    const id = randomUUID();
    const group = 'release21-outbox-' + id;
    const tenant = await prisma.tenant.create({ data: { slug: group, name: 'Release recovery' } });
    const tenantId = tenant.id;
    const correlationId = randomUUID();
    const event = createEventEnvelope({
      eventType: 'release.validation',
      tenantId,
      aggregateType: 'RELEASE_TEST',
      aggregateId: id,
      correlationId,
      payload: { id },
    });
    const topic = getDomainTopicForAggregate(event.aggregateType);
    let notifications = 0;
    try {
      await prisma.outboxEvent.create({
        data: { ...event, occurredAt: new Date(event.occurredAt) },
      });
      const badRelay = new OutboxRelayService(prisma, logger, unavailable);
      await expect(badRelay.publishEventById(event.eventId)).resolves.toBe(false);
      expect(
        await prisma.outboxEvent.findUniqueOrThrow({ where: { eventId: event.eventId } }),
      ).toMatchObject({ retryCount: 1, publishedAt: null });

      await broker.subscribeEnvelope(
        { topic, groupId: group, fromBeginning: true },
        async (delivery) => {
          if (delivery.eventId !== event.eventId) return;
          expect(delivery.correlationId).toBe(correlationId);
          await idem.executeDatabaseEffect(delivery.eventId, group, tenantId, async (tx) => {
            await tx.auditLog.create({
              data: {
                tenantId,
                action: 'release21.event_applied',
                targetType: 'release',
                targetId: id,
              },
            });
          });
          notifications++;
        },
      );
      // Deliver successfully while the database still records the row as pending.
      await broker.publishEnvelope(topic, event);
      const relay = new OutboxRelayService(prisma, logger, broker);
      await expect(relay.publishEventById(event.eventId)).resolves.toBe(true);
      await until(
        async () => notifications,
        (count) => count === 2,
      );
      expect(
        await prisma.auditLog.count({
          where: { tenantId, action: 'release21.event_applied', targetId: id },
        }),
      ).toBe(1);
      expect(
        await prisma.processedEvent.count({
          where: { eventId: event.eventId, consumerGroup: group, tenantId },
        }),
      ).toBe(1);
      expect(
        await prisma.outboxEvent.findUniqueOrThrow({ where: { eventId: event.eventId } }),
      ).toMatchObject({ retryCount: 1, publishedAt: expect.any(Date) });
    } finally {
      await Promise.all([broker.onModuleDestroy(), unavailable.onModuleDestroy()]);
      await prisma.processedEvent.deleteMany({
        where: { eventId: event.eventId, consumerGroup: group },
      });
      await prisma.tenant.delete({ where: { id: tenantId } });
      await prisma.$disconnect();
    }
  });

  it('exhausts consumer retries, persists and publishes the DLQ record, then replays its payload after recovery', async () => {
    if (!process.env.TEST_DATABASE_URL)
      throw new Error('Set TEST_DATABASE_URL to a disposable database');
    const env = validateEnv({
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      KAFKA_BROKERS: process.env.KAFKA_BROKERS ?? 'localhost:9092',
    });
    const logger = new StructuredLoggerService({
      serviceName: 'release-dlq-test',
      level: 'silent',
    });
    const db = new PrismaService(env, logger);
    const metrics = new EventMetricsService(new TelemetryService(env));
    const kafka = new KafkaEventBus(
      env,
      logger,
      new DeadLetterService(db, logger, metrics),
      metrics,
    );
    const idem = new IdempotencyService(db, logger);
    const id = randomUUID();
    const topic = 'nexora.release21.' + id;
    const group = topic + '.consumer';
    const tenant = await db.tenant.create({
      data: { slug: 'release21-dlq-' + id, name: 'Release DLQ' },
    });
    const tenantId = tenant.id;
    const event = createEventEnvelope({
      eventType: 'release.validation',
      aggregateType: 'RELEASE_TEST',
      aggregateId: id,
      tenantId,
      payload: { id },
    });
    let attempts = 0;
    let delivered: EventEnvelope<{ originalPayload: { id: string } }> | undefined;
    try {
      await kafka.subscribeEnvelope<{ originalPayload: { id: string } }>(
        { topic: getDeadLetterTopic(topic), groupId: group + '.dlq', fromBeginning: true },
        async (row) => {
          if (row.eventId === event.eventId) delivered = row;
        },
      );
      const failing = await kafka.subscribeEnvelope(
        { topic, groupId: group, fromBeginning: true, maxRetries: 2, enableDeadLetter: true },
        async () => {
          attempts++;
          throw new Error('Temporary release-gate fixture failure');
        },
      );
      await kafka.publishEnvelope(topic, event);
      const dead = await until(async () => delivered, Boolean);
      expect(attempts).toBe(3);
      expect(dead?.payload.originalPayload).toEqual(event.payload);
      expect(
        await db.deadLetterEvent.findFirst({
          where: { eventId: event.eventId, consumerGroup: group },
        }),
      ).toMatchObject({ tenantId, retryCount: 2 });
      await failing.stop();
      await kafka.subscribeEnvelope({ topic, groupId: group, fromBeginning: true }, async (row) => {
        await idem.executeDatabaseEffect(row.eventId, group, row.tenantId, async (tx) => {
          await tx.auditLog.create({
            data: {
              tenantId,
              action: 'release21.dlq_replayed',
              targetType: 'release',
              targetId: id,
            },
          });
        });
      });
      await kafka.publishEnvelope(topic, { ...event, payload: dead!.payload.originalPayload });
      await until(() => idem.isProcessed(event.eventId, group), Boolean);
      expect(
        await db.auditLog.count({
          where: { tenantId, action: 'release21.dlq_replayed', targetId: id },
        }),
      ).toBe(1);
    } finally {
      await kafka.onModuleDestroy();
      await db.processedEvent.deleteMany({
        where: { eventId: event.eventId, consumerGroup: group },
      });
      await db.deadLetterEvent.deleteMany({
        where: { eventId: event.eventId, consumerGroup: group },
      });
      await db.tenant.delete({ where: { id: tenantId } });
      await db.$disconnect();
    }
  });
});
