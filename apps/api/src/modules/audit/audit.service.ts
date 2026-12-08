import { Inject, Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { RequestContext, redactSensitiveFields } from '@nexora/common';
import { PrismaService } from '@nexora/database';
import { createDomainEvent, EVENT_BUS_TOKEN, type EventBus } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';

export interface RecordAuditInput {
  action: string;
  tenantId?: string;
  actorUserId?: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
  ) {}

  async record(input: RecordAuditInput, tx?: Prisma.TransactionClient): Promise<void> {
    const requestId = RequestContext.getRequestId();

    await (tx ?? this.prisma).auditLog.create({
      data: {
        action: input.action,
        tenantId: input.tenantId ?? null,
        actorUserId: input.actorUserId ?? null,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        metadata:
          (redactSensitiveFields(input.metadata) as Prisma.InputJsonValue | undefined) ?? undefined,
        requestId: requestId ?? null,
      },
    });

    if (tx) return;

    this.logger.log(
      {
        auditAction: input.action,
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        targetType: input.targetType,
        targetId: input.targetId,
      },
      AuditService.name,
    );

    const event = createDomainEvent({
      eventType: `nexora.audit.${input.action}`,
      producer: 'nexora-api',
      tenantId: input.tenantId,
      payload: {
        action: input.action,
        actorUserId: input.actorUserId,
        targetType: input.targetType,
        targetId: input.targetId,
      },
    });

    await this.eventBus.publish('nexora.audit.events', event).catch((err: unknown) => {
      this.logger.warn(
        `Failed to publish audit event: ${err instanceof Error ? err.message : 'unknown'}`,
        AuditService.name,
      );
    });
  }

  async listForTenant(tenantId: string, limit = 50) {
    const take = Math.min(Math.max(limit, 1), 100);
    const entries = await this.prisma.auditLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return entries.map((entry) => ({ ...entry, metadata: redactSensitiveFields(entry.metadata) }));
  }
}
