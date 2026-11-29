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
export class ActivityEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private activitySubHandle: EventSubscriptionHandle | null = null;
  private commentSubHandle: EventSubscriptionHandle | null = null;
  readonly consumerGroup = 'nexora-worker-activities';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.activitySubHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.ACTIVITY_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleActivityOrCommentEvent(envelope, 'activity');
      },
    );

    this.commentSubHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.COMMENT_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleActivityOrCommentEvent(envelope, 'comment');
      },
    );

    this.logger.log(
      `ActivityEventsConsumer subscribed to ${DOMAIN_TOPICS.ACTIVITY_EVENTS} and ${DOMAIN_TOPICS.COMMENT_EVENTS}`,
      ActivityEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.activitySubHandle) {
      await this.activitySubHandle.stop();
      this.activitySubHandle = null;
    }
    if (this.commentSubHandle) {
      await this.commentSubHandle.stop();
      this.commentSubHandle = null;
    }
  }

  async handleActivityOrCommentEvent(
    envelope: EventEnvelope,
    source: 'activity' | 'comment',
  ): Promise<void> {
    const { eventId, eventType, tenantId, aggregateId } = envelope;

    const result = await this.idempotency.executeIdempotent(
      eventId,
      this.consumerGroup,
      tenantId,
      async () => {
        this.logger.log(
          `Processing ${source} event ${eventType} (eventId: ${eventId}, aggregateId: ${aggregateId})`,
          ActivityEventsConsumer.name,
        );

        await this.prisma.systemMetadata.upsert({
          where: { key: `worker:feed:${aggregateId}:${eventType}` },
          create: {
            key: `worker:feed:${aggregateId}:${eventType}`,
            value: JSON.stringify({
              aggregateId,
              eventType,
              source,
              processedAt: new Date().toISOString(),
              correlationId: envelope.correlationId,
            }),
          },
          update: {
            value: JSON.stringify({
              aggregateId,
              eventType,
              source,
              processedAt: new Date().toISOString(),
              correlationId: envelope.correlationId,
            }),
          },
        });
      },
    );

    if (!result.executed) {
      this.logger.debug(
        `Duplicate ${source} event ${eventId} skipped for group ${this.consumerGroup}`,
        ActivityEventsConsumer.name,
      );
    }
  }
}
