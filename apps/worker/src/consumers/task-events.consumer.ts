import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS_TOKEN,
  type EventBus,
  type EventSubscriptionHandle,
  IdempotencyService,
} from '@nexora/events';
import {
  DOMAIN_TOPICS,
  type EventEnvelope,
  type TaskCreatedPayload,
  type TaskUpdatedPayload,
} from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import { PrismaService } from '@nexora/database';

@Injectable()
export class TaskEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private subscriptionHandle: EventSubscriptionHandle | null = null;
  readonly consumerGroup = 'nexora-worker-tasks';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscriptionHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.TASK_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleTaskEvent(envelope);
      },
    );
    this.logger.log(
      `TaskEventsConsumer subscribed to ${DOMAIN_TOPICS.TASK_EVENTS}`,
      TaskEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriptionHandle) {
      await this.subscriptionHandle.stop();
      this.subscriptionHandle = null;
    }
  }

  async handleTaskEvent(envelope: EventEnvelope): Promise<void> {
    const { eventId, eventType, tenantId } = envelope;

    const result = await this.idempotency.executeIdempotent(
      eventId,
      this.consumerGroup,
      tenantId,
      async () => {
        this.logger.log(
          `Processing task event ${eventType} (eventId: ${eventId}, aggregateId: ${envelope.aggregateId})`,
          TaskEventsConsumer.name,
        );

        switch (eventType) {
          case 'task.created': {
            const payload = envelope.payload as TaskCreatedPayload;
            await this.processTaskCreated(payload, envelope);
            break;
          }
          case 'task.updated': {
            const payload = envelope.payload as TaskUpdatedPayload;
            await this.processTaskUpdated(payload, envelope);
            break;
          }
          default:
            this.logger.debug(`Unhandled task event type: ${eventType}`, TaskEventsConsumer.name);
        }
      },
    );

    if (!result.executed) {
      this.logger.debug(
        `Duplicate task event ${eventId} skipped for group ${this.consumerGroup}`,
        TaskEventsConsumer.name,
      );
    }
  }

  private async processTaskCreated(
    payload: TaskCreatedPayload,
    envelope: EventEnvelope,
  ): Promise<void> {
    // Record asynchronous worker analytics / summary state
    await this.prisma.systemMetadata.upsert({
      where: { key: `worker:task_created:${payload.taskId}` },
      create: {
        key: `worker:task_created:${payload.taskId}`,
        value: JSON.stringify({
          taskId: payload.taskId,
          projectId: payload.projectId,
          processedAt: new Date().toISOString(),
          correlationId: envelope.correlationId,
        }),
      },
      update: {
        value: JSON.stringify({
          taskId: payload.taskId,
          projectId: payload.projectId,
          processedAt: new Date().toISOString(),
          correlationId: envelope.correlationId,
        }),
      },
    });
  }

  private async processTaskUpdated(
    payload: TaskUpdatedPayload,
    envelope: EventEnvelope,
  ): Promise<void> {
    await this.prisma.systemMetadata.upsert({
      where: { key: `worker:task_updated:${payload.taskId}` },
      create: {
        key: `worker:task_updated:${payload.taskId}`,
        value: JSON.stringify({
          taskId: payload.taskId,
          status: payload.status,
          version: payload.version,
          processedAt: new Date().toISOString(),
          correlationId: envelope.correlationId,
        }),
      },
      update: {
        value: JSON.stringify({
          taskId: payload.taskId,
          status: payload.status,
          version: payload.version,
          processedAt: new Date().toISOString(),
          correlationId: envelope.correlationId,
        }),
      },
    });
  }
}
