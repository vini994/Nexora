import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma, OutboxEvent } from '@prisma/client';
import { RequestContext } from '@nexora/common';
import { PrismaService } from './prisma.service';

export interface CreateOutboxEventParams<TPayload = unknown> {
  eventId?: string;
  tenantId: string;
  eventType: string;
  version?: number;
  aggregateType: string;
  aggregateId: string;
  payload: TPayload;
  occurredAt?: Date;
  correlationId?: string;
  causationId?: string;
}

@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}

  async create<TPayload>(
    txOrPrisma: Prisma.TransactionClient | PrismaService,
    params: CreateOutboxEventParams<TPayload>,
  ): Promise<OutboxEvent> {
    const ctx = RequestContext.get();
    const eventId = params.eventId ?? randomUUID();
    const occurredAt = params.occurredAt ?? new Date();
    const correlationId = params.correlationId ?? ctx?.correlationId ?? ctx?.requestId;
    const causationId = params.causationId ?? ctx?.causationId;

    return txOrPrisma.outboxEvent.create({
      data: {
        eventId,
        tenantId: params.tenantId,
        eventType: params.eventType,
        version: params.version ?? 1,
        aggregateType: params.aggregateType.toUpperCase(),
        aggregateId: params.aggregateId,
        payload: params.payload as Prisma.InputJsonValue,
        occurredAt,
        correlationId,
        causationId,
        retryCount: 0,
      },
    });
  }

  async findPending(limit = 50, maxRetries = 5): Promise<OutboxEvent[]> {
    return this.prisma.outboxEvent.findMany({
      where: {
        publishedAt: null,
        retryCount: { lt: maxRetries },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
  }

  async markPublished(id: string): Promise<OutboxEvent> {
    return this.prisma.outboxEvent.update({
      where: { id },
      data: {
        publishedAt: new Date(),
        lastError: null,
      },
    });
  }

  async recordFailure(id: string, error: string): Promise<OutboxEvent> {
    return this.prisma.outboxEvent.update({
      where: { id },
      data: {
        retryCount: { increment: 1 },
        lastError: error.slice(0, 2000),
      },
    });
  }
}
