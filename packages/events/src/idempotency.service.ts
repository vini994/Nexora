import { Injectable } from '@nestjs/common';
import { type Prisma, PrismaService } from '@nexora/database';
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

  async executeDatabaseEffect<T>(
    eventId: string,
    consumerGroup: string,
    tenantId: string,
    handler: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<IdempotentExecutionResult<T>> {
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.processedEvent.createMany({
        data: [{ eventId, consumerGroup, tenantId }],
        skipDuplicates: true,
      });
      if (!claim.count) return { executed: false };
      return { executed: true, result: await handler(tx) };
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
