import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@nexora/database';
import type { EventEnvelope } from '@nexora/contracts';
import { getDeadLetterTopic } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import { EventMetricsService } from './event-metrics.service';

export interface RecordDeadLetterParams<TPayload = unknown> {
  topic: string;
  consumerGroup: string;
  envelope: EventEnvelope<TPayload>;
  error: Error;
  retryCount: number;
}

@Injectable()
export class DeadLetterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
    private readonly metrics: EventMetricsService,
  ) {}

  async recordDeadLetter<TPayload>(params: RecordDeadLetterParams<TPayload>): Promise<void> {
    const { topic, consumerGroup, envelope, error, retryCount } = params;
    const dlqTopic = getDeadLetterTopic(topic);

    this.logger.error(
      `Routing event ${envelope.eventId} (${envelope.eventType}) to dead-letter storage and topic ${dlqTopic}. Error: ${error.message}`,
      error.stack,
      DeadLetterService.name,
    );

    // 1. Persist to database dead_letter_events table
    try {
      await this.prisma.deadLetterEvent.create({
        data: {
          eventId: envelope.eventId,
          topic,
          consumerGroup,
          tenantId: envelope.tenantId,
          payload: envelope.payload as Prisma.InputJsonValue,
          errorMessage: error.message.slice(0, 4000),
          errorStack: error.stack ? error.stack.slice(0, 8000) : null,
          retryCount,
        },
      });
    } catch (dbError) {
      this.logger.error(
        `Failed to persist dead letter event ${envelope.eventId} to database: ${dbError instanceof Error ? dbError.message : String(dbError)}`,
        dbError instanceof Error ? dbError.stack : undefined,
        DeadLetterService.name,
      );
      throw dbError;
    }

    // 2. Record telemetry metric
    this.metrics.recordDeadLetter({
      topic,
      consumerGroup,
      eventType: envelope.eventType,
    });
  }
}
