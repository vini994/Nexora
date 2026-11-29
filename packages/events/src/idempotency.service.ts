import { Injectable } from '@nestjs/common';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

export interface IdempotentExecutionResult<T> {
  executed: boolean;
  result?: T;
}

@Injectable()
export class IdempotencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async isProcessed(eventId: string, consumerGroup: string): Promise<boolean> {
    const record = await this.prisma.processedEvent.findUnique({
      where: {
        eventId_consumerGroup: {
          eventId,
          consumerGroup,
        },
      },
    });
    return Boolean(record);
  }

  async markProcessed(eventId: string, consumerGroup: string, tenantId?: string): Promise<void> {
    await this.prisma.processedEvent.upsert({
      where: {
        eventId_consumerGroup: {
          eventId,
          consumerGroup,
        },
      },
      create: {
        eventId,
        consumerGroup,
        tenantId,
      },
      update: {},
    });
  }

  async executeIdempotent<T>(
    eventId: string,
    consumerGroup: string,
    tenantId: string | undefined,
    handler: () => Promise<T>,
  ): Promise<IdempotentExecutionResult<T>> {
    const alreadyProcessed = await this.isProcessed(eventId, consumerGroup);
    if (alreadyProcessed) {
      this.logger.debug(
        `Event ${eventId} has already been processed by consumer group ${consumerGroup}; skipping duplicate`,
        IdempotencyService.name,
      );
      return { executed: false };
    }

    const result = await handler();
    await this.markProcessed(eventId, consumerGroup, tenantId);
    return { executed: true, result };
  }
}
