import { Injectable, Optional } from '@nestjs/common';
import type { ActivityCreatedPayload, ActorContext, TenantContext } from '@nexora/contracts';
import { Prisma, PrismaService } from '@nexora/database';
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
    const metadata = input.projectId
      ? { ...input.metadata, projectId: input.projectId }
      : (input.metadata ?? null);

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
    actor: ActorContext,
    tenant: TenantContext,
    options: {
      projectId?: string;
      entityType?: string;
      entityId?: string;
      actorId?: string;
      limit?: number;
      cursor?: string;
    },
  ) {
    const limit = options.limit ?? 50;
    const tenantId = tenant.tenantId;
    // Resolve project visibility in SQL before pagination, including historical rows
    // written before activity metadata consistently included the project ID.
    const scope =
      tenant.role === 'OWNER' || tenant.role === 'ADMIN'
        ? Prisma.empty
        : Prisma.sql`
      AND (
        EXISTS (SELECT FROM project_members pm JOIN projects p ON p.id=pm.project_id
          WHERE pm.user_id=${actor.userId}::uuid AND p.tenant_id=a.tenant_id AND p.deleted_at IS NULL AND (
            p.id::text=a.metadata->>'projectId' OR (a.entity_type='PROJECT' AND p.id=a.entity_id)
            OR (a.entity_type='TASK' AND EXISTS (SELECT FROM tasks t WHERE t.id=a.entity_id AND t.tenant_id=a.tenant_id AND t.project_id=p.id))
            OR (a.entity_type='DOCUMENT' AND EXISTS (SELECT FROM documents d WHERE d.id=a.entity_id AND d.tenant_id=a.tenant_id AND d.project_id=p.id))
            OR (a.entity_type='MEETING' AND EXISTS (SELECT FROM meetings m WHERE m.id=a.entity_id AND m.tenant_id=a.tenant_id AND m.project_id=p.id))
          ))
        OR (a.entity_type='MEETING' AND EXISTS (SELECT FROM meetings m WHERE m.id=a.entity_id
          AND m.tenant_id=a.tenant_id AND m.project_id IS NULL AND m.deleted_at IS NULL))
      )`;
    const project = options.projectId
      ? Prisma.sql`AND EXISTS (SELECT FROM projects p WHERE p.id=${options.projectId}::uuid
        AND p.tenant_id=a.tenant_id AND (
          (a.entity_type='PROJECT' AND a.entity_id=p.id)
          OR a.metadata->>'projectId'=p.id::text
          OR (a.entity_type='TASK' AND EXISTS (SELECT FROM tasks t WHERE t.id=a.entity_id AND t.tenant_id=a.tenant_id AND t.project_id=p.id))
          OR (a.entity_type='DOCUMENT' AND EXISTS (SELECT FROM documents d WHERE d.id=a.entity_id AND d.tenant_id=a.tenant_id AND d.project_id=p.id))
          OR (a.entity_type='MEETING' AND EXISTS (SELECT FROM meetings m WHERE m.id=a.entity_id AND m.tenant_id=a.tenant_id AND m.project_id=p.id))
        ))`
      : Prisma.empty;
    const page = await this.prisma.$queryRaw<{ id: string }[]>`SELECT a.id FROM activities a
      WHERE a.tenant_id=${tenantId}::uuid ${scope} ${project}
      ${options.entityType ? Prisma.sql`AND a.entity_type=${options.entityType}` : Prisma.empty}
      ${options.entityId ? Prisma.sql`AND a.entity_id=${options.entityId}::uuid` : Prisma.empty}
      ${options.actorId ? Prisma.sql`AND a.actor_id=${options.actorId}::uuid` : Prisma.empty}
      ${options.cursor ? Prisma.sql`AND (a.created_at,a.id) < (SELECT a.created_at,a.id FROM activities a WHERE a.id=${options.cursor}::uuid AND a.tenant_id=${tenantId}::uuid ${scope} ${project})` : Prisma.empty}
      ORDER BY a.created_at DESC,a.id DESC LIMIT ${limit + 1}`;
    const items = await this.prisma.activity.findMany({
      where: { tenantId, id: { in: page.map((row) => row.id) } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
