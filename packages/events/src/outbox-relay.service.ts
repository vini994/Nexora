import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import type { EventEnvelope } from '@nexora/contracts';
import { getDomainTopicForAggregate } from '@nexora/contracts';
import { EVENT_BUS_TOKEN, type EventBus } from './event-bus.interface';

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;
  private readonly pollIntervalMs = 500;
  private readonly batchSize = 50;
  private readonly maxRetries = 5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
    @Inject(forwardRef(() => EVENT_BUS_TOKEN))
    private readonly eventBus: EventBus,
  ) {}

  onModuleInit(): void {
    // Start polling loop in non-test environment or if enabled
    if (process.env.NODE_ENV !== 'test') {
      this.timer = setInterval(() => {
        void this.pollAndPublish().catch((err) => {
          this.logger.error(
            `Unhandled error during outbox relay poll: ${err instanceof Error ? err.message : String(err)}`,
            err instanceof Error ? err.stack : undefined,
            OutboxRelayService.name,
          );
        });
      }, this.pollIntervalMs);
      this.timer.unref();
      this.logger.log(
        'OutboxRelayService initialized and background poller started',
        OutboxRelayService.name,
      );
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async pollAndPublish(limit = this.batchSize): Promise<number> {
    if (this.isProcessing) {
      return 0;
    }

    this.isProcessing = true;
    let publishedCount = 0;

    try {
      const pendingEvents = await this.prisma.outboxEvent.findMany({
        where: {
          publishedAt: null,
          retryCount: { lt: this.maxRetries },
        },
        orderBy: { createdAt: 'asc' },
        take: limit,
      });

      for (const event of pendingEvents) {
        const envelope: EventEnvelope = {
          eventId: event.eventId,
          eventType: event.eventType,
          version: event.version,
          tenantId: event.tenantId,
          aggregateType: event.aggregateType,
          aggregateId: event.aggregateId,
          occurredAt: event.occurredAt.toISOString(),
          correlationId: event.correlationId ?? undefined,
          causationId: event.causationId ?? undefined,
          payload: event.payload,
        };

        const topic = getDomainTopicForAggregate(event.aggregateType);

        try {
          await this.eventBus.publishEnvelope(topic, envelope);
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: {
              publishedAt: new Date(),
              lastError: null,
            },
          });
          publishedCount++;
        } catch (publishErr) {
          const errorMessage =
            publishErr instanceof Error ? publishErr.message : String(publishErr);
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: {
              retryCount: { increment: 1 },
              lastError: errorMessage.slice(0, 2000),
            },
          });
          this.logger.warn(
            `Failed publishing outbox event ${event.eventId} to ${topic}: ${errorMessage}`,
            OutboxRelayService.name,
          );
        }
      }
    } finally {
      this.isProcessing = false;
    }

    return publishedCount;
  }

  async publishEventById(idOrEventId: string): Promise<boolean> {
    const event = await this.prisma.outboxEvent.findFirst({
      where: {
        OR: [{ id: idOrEventId }, { eventId: idOrEventId }],
      },
    });

    if (!event) return false;

    const envelope: EventEnvelope = {
      eventId: event.eventId,
      eventType: event.eventType,
      version: event.version,
      tenantId: event.tenantId,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      occurredAt: event.occurredAt.toISOString(),
      correlationId: event.correlationId ?? undefined,
      causationId: event.causationId ?? undefined,
      payload: event.payload,
    };

    const topic = getDomainTopicForAggregate(event.aggregateType);

    try {
      await this.eventBus.publishEnvelope(topic, envelope);
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          publishedAt: new Date(),
          lastError: null,
        },
      });
      return true;
    } catch (publishErr) {
      const errorMessage = publishErr instanceof Error ? publishErr.message : String(publishErr);
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          retryCount: { increment: 1 },
          lastError: errorMessage.slice(0, 2000),
        },
      });
      this.logger.warn(
        `Failed publishing outbox event ${event.eventId} to ${topic}: ${errorMessage}`,
        OutboxRelayService.name,
      );
      return false;
    }
  }
}
