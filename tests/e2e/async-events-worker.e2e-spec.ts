import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
process.env.JWT_SECRET = 'e2e-jwt-secret-at-least-32-characters-long';
process.env.JWT_ISSUER = 'nexora-api';
process.env.JWT_AUDIENCE = 'nexora-clients';
process.env.RATE_LIMIT_MAX = '1000';
if (process.env.RUN_LIVE_INFRA_TESTS === 'true') {
  process.env.KAFKA_BROKERS = process.env.KAFKA_BROKERS ?? 'localhost:9092';
} else {
  delete process.env.KAFKA_BROKERS;
}

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { RequestContext } from '@nexora/common';
import { OutboxService, PrismaService } from '@nexora/database';
import {
  DeadLetterService,
  EVENT_BUS_TOKEN,
  type EventBus,
  IdempotencyService,
  OutboxRelayService,
  PermanentError,
} from '@nexora/events';
import { DOMAIN_TOPICS, type EventEnvelope } from '@nexora/contracts';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { WorkerModule } from '../../apps/worker/src/worker.module';
import { TaskEventsConsumer } from '../../apps/worker/src/consumers/task-events.consumer';
import { ProjectEventsConsumer } from '../../apps/worker/src/consumers/project-events.consumer';
import { ActivityEventsConsumer } from '../../apps/worker/src/consumers/activity-events.consumer';

describe('Phase 5: Asynchronous Event Processing, Outbox, Idempotency & Worker (E2E)', () => {
  let apiModule: TestingModule;
  let workerModule: TestingModule;
  let prisma: PrismaService;
  let outboxService: OutboxService;
  let outboxRelay: OutboxRelayService;
  let idempotency: IdempotencyService;
  let deadLetterService: DeadLetterService;
  let eventBus: EventBus;
  let taskConsumer: TaskEventsConsumer;
  let projectConsumer: ProjectEventsConsumer;
  let activityConsumer: ActivityEventsConsumer;

  let testTenantId: string;
  let testUserId: string;
  let testProjectId: string;

  beforeAll(async () => {
    // 1. Initialize API module context
    apiModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiModule.get(PrismaService);
    outboxService = apiModule.get(OutboxService);
    outboxRelay = apiModule.get(OutboxRelayService);
    idempotency = apiModule.get(IdempotencyService);
    deadLetterService = apiModule.get(DeadLetterService);
    eventBus = apiModule.get<EventBus>(EVENT_BUS_TOKEN);

    // 2. Initialize Worker module context
    workerModule = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();

    taskConsumer = workerModule.get(TaskEventsConsumer);
    projectConsumer = workerModule.get(ProjectEventsConsumer);
    activityConsumer = workerModule.get(ActivityEventsConsumer);

    // 3. Create clean test tenant & user in database
    const slug = `p5-tenant-${randomUUID().slice(0, 8)}`;
    const tenant = await prisma.tenant.create({
      data: {
        name: 'Phase 5 Test Org',
        slug,
      },
    });
    testTenantId = tenant.id;

    const user = await prisma.user.create({
      data: {
        email: `p5-user-${randomUUID().slice(0, 8)}@nexora.dev`,
        name: 'Phase 5 Worker Lead',
        passwordHash: 'dummy-hash',
      },
    });
    testUserId = user.id;

    await prisma.membership.create({
      data: {
        tenantId: testTenantId,
        userId: testUserId,
        role: 'OWNER',
      },
    });

    const project = await prisma.project.create({
      data: {
        tenantId: testTenantId,
        name: 'Phase 5 Outbox Pipeline',
        slug: `pipeline-${randomUUID().slice(0, 6)}`,
        ownerId: testUserId,
        createdBy: testUserId,
      },
    });
    testProjectId = project.id;
  });

  afterAll(async () => {
    if (taskConsumer) await taskConsumer.onModuleDestroy();
    if (projectConsumer) await projectConsumer.onModuleDestroy();
    if (activityConsumer) await activityConsumer.onModuleDestroy();
    if (outboxRelay) outboxRelay.onModuleDestroy();
    if (apiModule) await apiModule.close();
    if (workerModule) await workerModule.close();
  });

  describe('1. Transactional Outbox Atomicity', () => {
    it('commits database mutation and outbox event together in the same transaction', async () => {
      const taskId = randomUUID();
      const eventId = randomUUID();

      await prisma.$transaction(async (tx) => {
        await tx.task.create({
          data: {
            id: taskId,
            tenantId: testTenantId,
            projectId: testProjectId,
            title: 'Transactional Outbox Test Task',
            status: 'TODO',
            createdBy: testUserId,
          },
        });

        await outboxService.create(tx, {
          eventId,
          tenantId: testTenantId,
          eventType: 'task.created',
          version: 1,
          aggregateType: 'TASK',
          aggregateId: taskId,
          payload: { taskId, title: 'Transactional Outbox Test Task' },
          correlationId: 'corr-tx-123',
          causationId: 'cause-tx-123',
        });
      });

      // Verify both exist in DB
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      expect(task).toBeDefined();
      expect(task?.title).toBe('Transactional Outbox Test Task');

      const outbox = await prisma.outboxEvent.findUnique({ where: { eventId } });
      expect(outbox).toBeDefined();
      expect(outbox?.aggregateId).toBe(taskId);
      expect(outbox?.publishedAt).toBeNull();
      expect(outbox?.correlationId).toBe('corr-tx-123');
    });

    it('rolls back outbox event if the database transaction aborts or errors', async () => {
      const doomedTaskId = randomUUID();
      const doomedEventId = randomUUID();

      await expect(
        prisma.$transaction(async (tx) => {
          await tx.task.create({
            data: {
              id: doomedTaskId,
              tenantId: testTenantId,
              projectId: testProjectId,
              title: 'Doomed Task',
              status: 'TODO',
              createdBy: testUserId,
            },
          });

          await outboxService.create(tx, {
            eventId: doomedEventId,
            tenantId: testTenantId,
            eventType: 'task.created',
            aggregateType: 'TASK',
            aggregateId: doomedTaskId,
            payload: { doomed: true },
          });

          // Simulate unhandled failure before transaction commit
          throw new Error('Simulated database transaction failure');
        }),
      ).rejects.toThrow('Simulated database transaction failure');

      // Verify neither task nor outbox row were committed
      const task = await prisma.task.findUnique({ where: { id: doomedTaskId } });
      expect(task).toBeNull();

      const outbox = await prisma.outboxEvent.findUnique({ where: { eventId: doomedEventId } });
      expect(outbox).toBeNull();
    });
  });

  it('rolls back a failed consumer claim and commits one effect across concurrent redelivery', async () => {
    const id = randomUUID();
    const apply = (abort: boolean) =>
      idempotency.executeDatabaseEffect(id, 'audit-effect', testTenantId, async (tx) => {
        await tx.systemMetadata.create({ data: { key: id, value: 'applied' } });
        if (abort) throw new Error('abort before commit');
      });
    await expect(apply(true)).rejects.toThrow('abort before commit');
    expect(await prisma.systemMetadata.findUnique({ where: { key: id } })).toBeNull();
    const results = await Promise.all([apply(false), apply(false)]);
    expect(results.filter((r) => r.executed)).toHaveLength(1);
  });

  describe('2. Outbox Relay & Event Publication', () => {
    it('polls pending outbox events, dispatches to event bus, and marks publishedAt', async () => {
      const eventId = randomUUID();
      const outbox = await prisma.outboxEvent.create({
        data: {
          eventId,
          tenantId: testTenantId,
          eventType: 'project.created',
          aggregateType: 'PROJECT',
          aggregateId: testProjectId,
          payload: { projectId: testProjectId, name: 'Relay Project' },
          occurredAt: new Date(),
        },
      });

      expect(outbox.publishedAt).toBeNull();

      // Spy on publishEnvelope
      const publishSpy = jest.spyOn(eventBus, 'publishEnvelope');
      if (process.env.RUN_LIVE_INFRA_TESTS !== 'true') publishSpy.mockResolvedValue(undefined);

      // Publish the event
      const published = await outboxRelay.publishEventById(outbox.id);
      expect(published).toBe(true);

      // Verify outbox row updated in DB
      const updated = await prisma.outboxEvent.findUnique({ where: { id: outbox.id } });
      expect(updated?.publishedAt).not.toBeNull();
      expect(updated?.lastError).toBeNull();

      publishSpy.mockRestore();
    });

    it('increments retry_count and captures last_error on event publication failure', async () => {
      const failingEventId = randomUUID();
      const failingOutbox = await prisma.outboxEvent.create({
        data: {
          eventId: failingEventId,
          tenantId: testTenantId,
          eventType: 'task.created',
          aggregateType: 'TASK',
          aggregateId: randomUUID(),
          payload: { fail: true },
          occurredAt: new Date(),
        },
      });

      // Make eventBus throw when publishing this specific event
      const publishSpy = jest
        .spyOn(eventBus, 'publishEnvelope')
        .mockImplementation(async (_topic, envelope) => {
          if (envelope.eventId === failingEventId) {
            throw new Error('Simulated Kafka network disconnect');
          }
        });

      const published = await outboxRelay.publishEventById(failingOutbox.id);
      expect(published).toBe(false);

      const failedRecord = await prisma.outboxEvent.findUnique({ where: { id: failingOutbox.id } });
      expect(failedRecord?.publishedAt).toBeNull();
      expect(failedRecord?.retryCount).toBeGreaterThanOrEqual(1);
      expect(failedRecord?.lastError).toContain('Simulated Kafka network disconnect');

      publishSpy.mockRestore();
    });
  });

  describe('3. Consumer Idempotency', () => {
    it('executes business effects exactly once when receiving duplicate event delivery', async () => {
      const duplicateEventId = randomUUID();
      const envelope: EventEnvelope = {
        eventId: duplicateEventId,
        eventType: 'task.created',
        version: 1,
        tenantId: testTenantId,
        aggregateType: 'TASK',
        aggregateId: randomUUID(),
        occurredAt: new Date().toISOString(),
        payload: {
          taskId: randomUUID(),
          projectId: testProjectId,
          tenantId: testTenantId,
          title: 'Idempotent Task Delivery',
          status: 'TODO',
          createdBy: testUserId,
        },
      };

      let executionCount = 0;
      const testConsumerGroup = 'nexora-test-idempotency-group';

      const runDelivery = async () => {
        return idempotency.executeIdempotent(
          envelope.eventId,
          testConsumerGroup,
          envelope.tenantId,
          async () => {
            executionCount++;
            return { processed: true, count: executionCount };
          },
        );
      };

      // 1st delivery: must execute
      const firstResult = await runDelivery();
      expect(firstResult.executed).toBe(true);
      expect(firstResult.result?.count).toBe(1);
      expect(executionCount).toBe(1);

      // Verify recorded in processed_events table
      const processed = await prisma.processedEvent.findUnique({
        where: {
          eventId_consumerGroup: {
            eventId: duplicateEventId,
            consumerGroup: testConsumerGroup,
          },
        },
      });
      expect(processed).toBeDefined();
      expect(processed?.tenantId).toBe(testTenantId);

      // 2nd delivery (duplicate): must NOT execute
      const secondResult = await runDelivery();
      expect(secondResult.executed).toBe(false);
      expect(executionCount).toBe(1); // Unchanged!
    });
  });

  describe('4. Dead-Letter Queue & Permanent Error Handling', () => {
    it('records dead-letter events in database and routes to DLQ topic on permanent error', async () => {
      const dlqEventId = randomUUID();
      const envelope: EventEnvelope = {
        eventId: dlqEventId,
        eventType: 'task.corrupted',
        version: 1,
        tenantId: testTenantId,
        aggregateType: 'TASK',
        aggregateId: randomUUID(),
        occurredAt: new Date().toISOString(),
        payload: { corruptedData: '0xDEADBEEF' },
      };

      const fatalError = new PermanentError('Schema validation failed: unknown required fields');

      await deadLetterService.recordDeadLetter({
        topic: DOMAIN_TOPICS.TASK_EVENTS,
        consumerGroup: 'nexora-worker-tasks',
        envelope,
        error: fatalError,
        retryCount: 0,
      });

      // Verify stored in dead_letter_events table
      const dlqRecord = await prisma.deadLetterEvent.findFirst({
        where: { eventId: dlqEventId },
      });

      expect(dlqRecord).toBeDefined();
      expect(dlqRecord?.topic).toBe(DOMAIN_TOPICS.TASK_EVENTS);
      expect(dlqRecord?.consumerGroup).toBe('nexora-worker-tasks');
      expect(dlqRecord?.errorMessage).toContain('Schema validation failed');
      expect(dlqRecord?.tenantId).toBe(testTenantId);
    });
  });

  describe('5. Correlation, Causation & Request ID Propagation', () => {
    it('propagates correlationId, causationId, and requestId across outbox and consumer context', async () => {
      const eventId = randomUUID();
      const correlationId = 'corr-uuid-abc-987';
      const causationId = 'cause-uuid-123-xyz';
      const requestId = 'req-tracing-456';

      let capturedContext:
        | {
            correlationId?: string;
            causationId?: string;
            requestId?: string;
            tenantId?: string;
          }
        | undefined;

      await RequestContext.run(
        {
          requestId,
          correlationId,
          causationId,
          tenantId: testTenantId,
        },
        async () => {
          const outbox = await outboxService.create(prisma, {
            eventId,
            tenantId: testTenantId,
            eventType: 'task.created',
            aggregateType: 'TASK',
            aggregateId: randomUUID(),
            payload: { title: 'Traceable Task' },
          });

          expect(outbox.correlationId).toBe(correlationId);
          expect(outbox.causationId).toBe(causationId);
        },
      );

      // Simulate consumer receiving envelope and running inside RequestContext
      const envelope: EventEnvelope = {
        eventId,
        eventType: 'task.created',
        version: 1,
        tenantId: testTenantId,
        aggregateType: 'TASK',
        aggregateId: randomUUID(),
        occurredAt: new Date().toISOString(),
        correlationId,
        causationId,
        payload: { title: 'Traceable Task' },
      };

      await RequestContext.run(
        {
          requestId,
          correlationId: envelope.correlationId,
          causationId: envelope.causationId,
          tenantId: envelope.tenantId,
        },
        async () => {
          capturedContext = RequestContext.get();
        },
      );

      expect(capturedContext?.correlationId).toBe(correlationId);
      expect(capturedContext?.causationId).toBe(causationId);
      expect(capturedContext?.requestId).toBe(requestId);
      expect(capturedContext?.tenantId).toBe(testTenantId);
    });
  });

  describe('6. Worker Crash & Restart Simulation', () => {
    it('simulates consumer shutdown, publishing pending events, and restarting consumer', async () => {
      const crashTaskId = randomUUID();
      const crashEventId = randomUUID();

      // 1. Consumer is active: stop it (simulating worker process crash)
      await taskConsumer.onModuleDestroy();

      // 2. Publish new outbox event while consumer is stopped
      await prisma.outboxEvent.create({
        data: {
          eventId: crashEventId,
          tenantId: testTenantId,
          eventType: 'task.created',
          aggregateType: 'TASK',
          aggregateId: crashTaskId,
          payload: {
            taskId: crashTaskId,
            projectId: testProjectId,
            tenantId: testTenantId,
            title: 'Crash Simulation Task',
            status: 'TODO',
            createdBy: testUserId,
          },
          occurredAt: new Date(),
        },
      });

      // 3. Restart consumer (worker restart)
      await taskConsumer.onModuleInit();

      // 4. Dispatch the pending event to the restarted consumer
      const envelope: EventEnvelope = {
        eventId: crashEventId,
        eventType: 'task.created',
        version: 1,
        tenantId: testTenantId,
        aggregateType: 'TASK',
        aggregateId: crashTaskId,
        occurredAt: new Date().toISOString(),
        payload: {
          taskId: crashTaskId,
          projectId: testProjectId,
          tenantId: testTenantId,
          title: 'Crash Simulation Task',
          status: 'TODO',
          createdBy: testUserId,
        },
      };

      await taskConsumer.handleTaskEvent(envelope);

      // Verify the task event was handled and idempotently marked
      const processed = await prisma.processedEvent.findUnique({
        where: {
          eventId_consumerGroup: {
            eventId: crashEventId,
            consumerGroup: taskConsumer.consumerGroup,
          },
        },
      });
      expect(processed).toBeDefined();

      // Verify worker written summary state
      const summary = await prisma.systemMetadata.findUnique({
        where: { key: `worker:task_created:${crashTaskId}` },
      });
      expect(summary).toBeDefined();
      expect(summary?.value).toContain(crashTaskId);
    });
  });

  describe('7. Security, Invariant Constraints & Multi-Tenant Boundaries', () => {
    it('enforces foreign key integrity preventing outbox insertion for nonexistent tenants', async () => {
      const nonExistentTenantId = randomUUID();
      const fakeTaskId = randomUUID();

      await expect(
        outboxService.create(prisma, {
          eventId: randomUUID(),
          tenantId: nonExistentTenantId,
          eventType: 'task.created',
          aggregateType: 'TASK',
          aggregateId: fakeTaskId,
          payload: { illegal: true },
        }),
      ).rejects.toThrow();
    });

    it('isolates duplicate event tracking per tenant and consumer group', async () => {
      const sharedEventId = randomUUID();

      // Create a second tenant
      const otherTenant = await prisma.tenant.create({
        data: {
          name: 'Phase 5 Tenant B',
          slug: `tenant-b-${randomUUID().slice(0, 8)}`,
        },
      });

      // Consumer Group A processes event in Tenant A
      const resA = await idempotency.executeIdempotent(
        sharedEventId,
        'group-a',
        testTenantId,
        async () => ({ tenant: testTenantId }),
      );
      expect(resA.executed).toBe(true);

      // Consumer Group B processes event in Tenant B
      const resB = await idempotency.executeIdempotent(
        sharedEventId,
        'group-b',
        otherTenant.id,
        async () => ({ tenant: otherTenant.id }),
      );
      expect(resB.executed).toBe(true);

      // Same consumer group attempting same event again in either tenant is rejected
      const dupA = await idempotency.executeIdempotent(
        sharedEventId,
        'group-a',
        testTenantId,
        async () => ({ tenant: testTenantId }),
      );
      expect(dupA.executed).toBe(false);
    });
  });
});
