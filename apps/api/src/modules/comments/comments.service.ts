import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { AppException, sanitizeContent } from '@nexora/common';
import type { ActorContext, CommentCreatedPayload, TenantContext } from '@nexora/contracts';
import { OutboxService, PrismaService } from '@nexora/database';
import { KafkaEventBus, createDomainEvent } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import { ActivityService } from '../activity/activity.service';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import {
  CommentEntityTypeEnum,
  type CreateCommentDto,
  type ListCommentsQueryDto,
  type UpdateCommentDto,
} from './comments.dto';

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly projectAuth: ProjectAuthorizationService,
    private readonly redis: RedisService,
    private readonly logger: StructuredLoggerService,
    @Optional() private readonly eventBus?: KafkaEventBus,
  ) {}

  /**
   * Asserts that the actor has permission to access the parent entity.
   * Returns the projectId if associated.
   */
  async assertEntityAccess(
    actor: ActorContext,
    tenant: TenantContext,
    entityType: CommentEntityTypeEnum,
    entityId: string,
    action: 'read' | 'write',
  ): Promise<{ projectId?: string }> {
    if (entityType === CommentEntityTypeEnum.PROJECT) {
      const allowedRoles =
        action === 'write'
          ? (['OWNER', 'EDITOR', 'COMMENTER'] as const)
          : (['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const);
      await this.projectAuth.assertProjectAccess(actor, tenant, entityId, allowedRoles);
      return { projectId: entityId };
    }

    if (entityType === CommentEntityTypeEnum.TASK) {
      const task = await this.prisma.task.findUnique({
        where: { id: entityId },
      });
      if (!task || task.tenantId !== tenant.tenantId || task.deletedAt !== null) {
        throw new AppException('Task not found in this tenant', 'NOT_FOUND', HttpStatus.NOT_FOUND);
      }
      const allowedRoles =
        action === 'write'
          ? (['OWNER', 'EDITOR', 'COMMENTER'] as const)
          : (['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const);
      await this.projectAuth.assertProjectAccess(actor, tenant, task.projectId, allowedRoles);
      return { projectId: task.projectId };
    }

    if (
      entityType === CommentEntityTypeEnum.MEETING ||
      entityType === CommentEntityTypeEnum.DOCUMENT
    ) {
      // Future entity types for meetings & documents: verify tenant match if they exist or permit tenant members
      return {};
    }

    throw new AppException(
      `Unsupported entity type: ${String(entityType)}`,
      'INVALID_ENTITY_TYPE',
      HttpStatus.BAD_REQUEST,
    );
  }

  async create(actor: ActorContext, tenant: TenantContext, dto: CreateCommentDto) {
    const { projectId } = await this.assertEntityAccess(
      actor,
      tenant,
      dto.entityType,
      dto.entityId,
      'write',
    );

    const sanitized = sanitizeContent(dto.content);
    if (!sanitized || sanitized.length === 0) {
      throw new AppException(
        'Comment content cannot be empty after sanitization',
        'INVALID_CONTENT',
        HttpStatus.BAD_REQUEST,
      );
    }

    const comment = await this.prisma.$transaction(async (tx) => {
      const c = await tx.comment.create({
        data: {
          tenantId: tenant.tenantId,
          authorId: actor.userId,
          entityType: dto.entityType,
          entityId: dto.entityId,
          content: sanitized,
        },
        include: {
          author: {
            select: {
              id: true,
              name: true,
              avatarUrl: true,
            },
          },
        },
      });

      const outboxPayload: CommentCreatedPayload = {
        commentId: c.id,
        tenantId: c.tenantId,
        entityType: c.entityType,
        entityId: c.entityId,
        authorId: c.authorId,
        content: c.content,
        projectId,
      };

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'comment.created',
        version: c.version,
        aggregateType: 'COMMENT',
        aggregateId: c.id,
        payload: outboxPayload,
      });

      return c;
    });

    // Record audit
    await this.auditService.record({
      action: 'comment.created',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'comment',
      targetId: comment.id,
      metadata: {
        entityType: comment.entityType,
        entityId: comment.entityId,
        projectId,
      },
    });

    // Record activity
    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'comment.created',
      entityType: comment.entityType,
      entityId: comment.entityId,
      metadata: {
        commentId: comment.id,
      },
      projectId,
    });

    const payload: CommentCreatedPayload = {
      commentId: comment.id,
      tenantId: comment.tenantId,
      entityType: comment.entityType,
      entityId: comment.entityId,
      authorId: comment.authorId,
      content: comment.content,
      projectId,
    };

    // 1. Publish to Redis channels for WebSocket clients
    try {
      // Channel by entity (e.g., entity:TASK:<taskId>:comments)
      const entityChannel = `entity:${comment.entityType}:${comment.entityId}:comments`;
      await this.redis.publish(
        entityChannel,
        JSON.stringify({
          event: 'comment.created',
          data: comment,
        }),
      );

      if (projectId) {
        const projectChannel = `project:${projectId}:comments`;
        await this.redis.publish(
          projectChannel,
          JSON.stringify({
            event: 'comment.created',
            data: comment,
          }),
        );
      }
    } catch (err) {
      this.logger.warn(
        `Failed to publish comment to Redis: ${err instanceof Error ? err.message : String(err)}`,
        CommentsService.name,
      );
    }

    // 2. Publish Domain Event
    if (this.eventBus) {
      try {
        const domainEvent = createDomainEvent<CommentCreatedPayload>({
          eventType: 'comment.created',
          producer: 'nexora-api',
          tenantId: tenant.tenantId,
          payload,
        });
        await this.eventBus.publish('nexora.domain.events', domainEvent);
      } catch (err) {
        this.logger.warn(
          `Failed to publish domain event: ${err instanceof Error ? err.message : String(err)}`,
          CommentsService.name,
        );
      }
    }

    return comment;
  }

  async list(actor: ActorContext, tenant: TenantContext, query: ListCommentsQueryDto) {
    await this.assertEntityAccess(actor, tenant, query.entityType, query.entityId, 'read');

    const limit = query.limit ?? 20;
    const items = await this.prisma.comment.findMany({
      where: {
        tenantId: tenant.tenantId,
        entityType: query.entityType,
        entityId: query.entityId,
        deletedAt: null,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
          },
        },
      },
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: { createdAt: 'asc' },
    });

    const hasNext = items.length > limit;
    const data = hasNext ? items.slice(0, limit) : items;
    const nextCursor = hasNext ? data[data.length - 1]?.id : null;

    return {
      items: data,
      nextCursor,
    };
  }

  async update(
    actor: ActorContext,
    tenant: TenantContext,
    commentId: string,
    dto: UpdateCommentDto,
  ) {
    const comment = await this.prisma.comment.findUnique({
      where: { id: commentId },
    });

    if (!comment || comment.tenantId !== tenant.tenantId || comment.deletedAt !== null) {
      throw new AppException('Comment not found in this tenant', 'NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    // Authors can edit their own comment; tenant Admins/Owners can also edit
    const isAuthor = comment.authorId === actor.userId;
    const isTenantAdmin = tenant.role === 'OWNER' || tenant.role === 'ADMIN';
    if (!isAuthor && !isTenantAdmin) {
      throw new AppException(
        'Only author or admin can update this comment',
        'FORBIDDEN',
        HttpStatus.FORBIDDEN,
      );
    }

    // Optimistic concurrency check
    if (comment.version !== dto.version) {
      throw new AppException(
        `Version conflict: expected version ${dto.version}, but current version is ${comment.version}`,
        'VERSION_CONFLICT',
        HttpStatus.CONFLICT,
      );
    }

    const sanitized = sanitizeContent(dto.content);
    if (!sanitized || sanitized.length === 0) {
      throw new AppException(
        'Comment content cannot be empty after sanitization',
        'INVALID_CONTENT',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.comment.update({
      where: { id: commentId, version: dto.version },
      data: {
        content: sanitized,
        version: { increment: 1 },
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
          },
        },
      },
    });

    // Notify realtime
    try {
      const entityChannel = `entity:${updated.entityType}:${updated.entityId}:comments`;
      await this.redis.publish(
        entityChannel,
        JSON.stringify({
          event: 'comment.updated',
          data: updated,
        }),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to publish comment update to Redis: ${err instanceof Error ? err.message : String(err)}`,
        CommentsService.name,
      );
    }

    return updated;
  }

  async delete(actor: ActorContext, tenant: TenantContext, commentId: string) {
    const comment = await this.prisma.comment.findUnique({
      where: { id: commentId },
    });

    if (!comment || comment.tenantId !== tenant.tenantId || comment.deletedAt !== null) {
      throw new AppException('Comment not found in this tenant', 'NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    const isAuthor = comment.authorId === actor.userId;
    const isTenantAdmin = tenant.role === 'OWNER' || tenant.role === 'ADMIN';
    if (!isAuthor && !isTenantAdmin) {
      throw new AppException(
        'Only author or admin can delete this comment',
        'FORBIDDEN',
        HttpStatus.FORBIDDEN,
      );
    }

    const deleted = await this.prisma.comment.update({
      where: { id: commentId },
      data: {
        deletedAt: new Date(),
        version: { increment: 1 },
      },
    });

    // Notify realtime
    try {
      const entityChannel = `entity:${deleted.entityType}:${deleted.entityId}:comments`;
      await this.redis.publish(
        entityChannel,
        JSON.stringify({
          event: 'comment.deleted',
          data: { id: deleted.id, entityType: deleted.entityType, entityId: deleted.entityId },
        }),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to publish comment deletion to Redis: ${err instanceof Error ? err.message : String(err)}`,
        CommentsService.name,
      );
    }

    return { success: true };
  }
}
