import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  EVENT_BUS_TOKEN,
  type EventBus,
  type EventSubscriptionHandle,
  IdempotencyService,
} from '@nexora/events';
import { DOMAIN_TOPICS, type EventEnvelope } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import { PrismaService } from '@nexora/database';

@Injectable()
export class ProjectEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private subscriptionHandle: EventSubscriptionHandle | null = null;
  readonly consumerGroup = 'nexora-worker-projects';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscriptionHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.PROJECT_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleProjectEvent(envelope);
      },
    );
    this.logger.log(
      `ProjectEventsConsumer subscribed to ${DOMAIN_TOPICS.PROJECT_EVENTS}`,
      ProjectEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriptionHandle) {
      await this.subscriptionHandle.stop();
      this.subscriptionHandle = null;
    }
  }

  async handleProjectEvent(envelope: EventEnvelope): Promise<void> {
    const { eventId, eventType, tenantId, aggregateId } = envelope;

    const result = await this.idempotency.executeIdempotent(
      eventId,
      this.consumerGroup,
      tenantId,
      async () => {
        this.logger.log(
          `Processing project event ${eventType} (eventId: ${eventId}, projectId: ${aggregateId})`,
          ProjectEventsConsumer.name,
        );

        await this.prisma.systemMetadata.upsert({
          where: { key: `worker:project_event:${aggregateId}:${eventType}` },
          create: {
            key: `worker:project_event:${aggregateId}:${eventType}`,
            value: JSON.stringify({
              projectId: aggregateId,
              eventType,
              processedAt: new Date().toISOString(),
              correlationId: envelope.correlationId,
            }),
          },
          update: {
            value: JSON.stringify({
              projectId: aggregateId,
              eventType,
              processedAt: new Date().toISOString(),
              correlationId: envelope.correlationId,
            }),
          },
        });
      },
    );

    if (!result.executed) {
      this.logger.debug(
        `Duplicate project event ${eventId} skipped for group ${this.consumerGroup}`,
        ProjectEventsConsumer.name,
      );
    }
  }
}
