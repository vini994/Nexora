import { Injectable, Optional } from '@nestjs/common';
import type { ActivityCreatedPayload } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { KafkaEventBus, createDomainEvent } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import type { ActivityActorTypeDto } from '@nexora/contracts';

export interface RecordActivityInput {
  tenantId: string;
  actorType?: ActivityActorTypeDto;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown> | null;
  projectId?: string;
}

@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly logger: StructuredLoggerService,
    @Optional() private readonly eventBus?: KafkaEventBus,
  ) {}

  async record(input: RecordActivityInput) {
    const actorType = input.actorType ?? 'USER';
    const metadata = input.metadata ?? null;

    const activity = await this.prisma.activity.create({
      data: {
        tenantId: input.tenantId,
        actorType,
        actorId: input.actorId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: metadata ? (metadata as object) : undefined,
      },
    });

    const payload: ActivityCreatedPayload = {
      activityId: activity.id,
      tenantId: activity.tenantId,
      actorType: activity.actorType,
      actorId: activity.actorId,
      action: activity.action,
      entityType: activity.entityType,
      entityId: activity.entityId,
      metadata: activity.metadata as Record<string, unknown> | null,
      projectId: input.projectId,
    };

    // 1. Publish to Redis Pub/Sub for Realtime gateway instances
    try {
      const channel = `tenant:${activity.tenantId}:activities`;
      await this.redis.publish(
        channel,
        JSON.stringify({
          event: 'activity.created',
          data: payload,
        }),
      );

      if (input.projectId) {
        const projectChannel = `project:${input.projectId}:activities`;
        await this.redis.publish(
          projectChannel,
          JSON.stringify({
            event: 'activity.created',
            data: payload,
          }),
        );
      }
    } catch (err) {
      this.logger.warn(
        `Failed to publish activity to Redis: ${err instanceof Error ? err.message : String(err)}`,
        ActivityService.name,
      );
    }

    // 2. Publish domain event to EventBus if available
    if (this.eventBus) {
      try {
        const domainEvent = createDomainEvent<ActivityCreatedPayload>({
          eventType: 'activity.created',
          producer: 'nexora-api',
          tenantId: activity.tenantId,
          payload,
        });
        await this.eventBus.publish('nexora.domain.events', domainEvent);
      } catch (err) {
        this.logger.warn(
          `Failed to publish activity to event bus: ${err instanceof Error ? err.message : String(err)}`,
          ActivityService.name,
        );
      }
    }

    return activity;
  }

  async list(
    tenantId: string,
    options: {
      entityType?: string;
      entityId?: string;
      actorId?: string;
      limit?: number;
      cursor?: string;
    },
  ) {
    const limit = options.limit ?? 50;
    const items = await this.prisma.activity.findMany({
      where: {
        tenantId,
        ...(options.entityType ? { entityType: options.entityType } : {}),
        ...(options.entityId ? { entityId: options.entityId } : {}),
        ...(options.actorId ? { actorId: options.actorId } : {}),
      },
      take: limit + 1,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const hasNext = items.length > limit;
    const data = hasNext ? items.slice(0, limit) : items;
    const nextCursor = hasNext ? data[data.length - 1]?.id : null;

    return {
      items: data,
      nextCursor,
    };
  }
}
