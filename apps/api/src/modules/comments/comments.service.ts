import { sortDirection } from '../../read-pagination';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { AppException, sanitizeContent } from '@nexora/common';
import type { ActorContext, CommentCreatedPayload, TenantContext } from '@nexora/contracts';
import { roleHasPermission } from '@nexora/contracts';
import { OutboxService, PrismaService, type CommentEntityType } from '@nexora/database';
import { KafkaEventBus, createDomainEvent } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import { ActivityService } from '../activity/activity.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import {
  COMMENT_REACTIONS,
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
    private readonly notifications: NotificationsService,
    @Optional() private readonly eventBus?: KafkaEventBus,
  ) {}

  /**
   * Asserts that the actor has permission to access the parent entity.
   * Returns the projectId if associated.
   */
  async assertEntityAccess(
    actor: ActorContext,
    tenant: TenantContext,
    entityType: CommentEntityType,
    entityId: string,
    action: 'read' | 'write',
  ): Promise<{ projectId?: string }> {
    const permission = {
      TASK: 'task.read',
      PROJECT: 'project.read',
      MEETING: 'meeting.read',
      DOCUMENT: 'document.read',
    } as const;
    if (!roleHasPermission(tenant.role, permission[entityType]))
      throw new AppException('Comment target unavailable', 'FORBIDDEN', HttpStatus.FORBIDDEN);
    const roles =
      action === 'write'
        ? (['OWNER', 'EDITOR', 'COMMENTER'] as const)
        : (['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const);
    let projectId: string | null = entityId;
    if (entityType !== 'PROJECT') {
      const query = {
        where: { id: entityId, tenantId: tenant.tenantId, deletedAt: null },
        select: { projectId: true },
      };
      const target =
        entityType === 'TASK'
          ? await this.prisma.task.findFirst(query)
          : entityType === 'DOCUMENT'
            ? await this.prisma.document.findFirst(query)
            : entityType === 'MEETING'
              ? await this.prisma.meeting.findFirst(query)
              : null;
      if (!target)
        throw new AppException('Comment target not found', 'NOT_FOUND', HttpStatus.NOT_FOUND);
      projectId = target.projectId;
    }
    if (!projectId) return {};
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, roles);
    return { projectId };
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
      if (
        dto.parentId &&
        !(await tx.comment.findFirst({
          where: {
            id: dto.parentId,
            tenantId: tenant.tenantId,
            entityType: dto.entityType,
            entityId: dto.entityId,
            deletedAt: null,
          },
          select: { id: true },
        }))
      )
        throw new AppException('Parent comment unavailable', 'NOT_FOUND', HttpStatus.NOT_FOUND);
      const c = await tx.comment.create({
        data: {
          tenantId: tenant.tenantId,
          authorId: actor.userId,
          entityType: dto.entityType,
          entityId: dto.entityId,
          content: sanitized,
          parentId: dto.parentId,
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

      if (dto.mentionedUserIds?.length) {
        const recipients = await tx.membership.findMany({
          where: {
            tenantId: tenant.tenantId,
            userId: { in: dto.mentionedUserIds, not: actor.userId },
            status: 'ACTIVE',
            user: { status: 'ACTIVE' },
            ...(projectId
              ? {
                  OR: [
                    { role: { in: ['OWNER', 'ADMIN'] } },
                    {
                      user: {
                        projectMembers: {
                          some: {
                            projectId,
                            project: { tenantId: tenant.tenantId, deletedAt: null },
                          },
                        },
                      },
                    },
                  ],
                }
              : {}),
          },
          select: { userId: true },
          orderBy: { userId: 'asc' },
        });
        for (const recipient of recipients)
          await this.notifications.createInTransaction(tx, {
            tenantId: tenant.tenantId,
            userId: recipient.userId,
            type: 'MENTION',
            title: 'Comment mention',
            body: 'You were mentioned in a workspace comment.',
            entityType: 'COMMENT',
            entityId: c.id,
            projectId,
            sendEmail: false,
          });
      }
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
      content: sanitizeContent(comment.content),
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
    const direction = sortDirection({ sort: query.sort ?? 'oldest' });
    const where = {
      tenantId: tenant.tenantId,
      ...(query.q?.trim()
        ? { content: { contains: query.q.trim(), mode: 'insensitive' as const } }
        : {}),
      entityType: query.entityType,
      entityId: query.entityId,
      deletedAt: null,
    };
    if (
      query.cursor &&
      !(await this.prisma.comment.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true },
      }))
    )
      throw new AppException('Cursor unavailable', 'INVALID_CURSOR', HttpStatus.BAD_REQUEST);
    const items = await this.prisma.comment.findMany({
      where,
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
      orderBy: [{ createdAt: direction }, { id: direction }],
    });

    const hasNext = items.length > limit;
    const data = hasNext ? items.slice(0, limit) : items;
    const nextCursor = hasNext ? (data.at(-1)?.id ?? null) : null;
    const ids = data.map((item) => item.id);
    const [counts, own] = ids.length
      ? await Promise.all([
          this.prisma.commentReaction.groupBy({
            by: ['commentId', 'emoji'],
            where: { commentId: { in: ids } },
            _count: true,
          }),
          this.prisma.commentReaction.findMany({
            where: { commentId: { in: ids }, userId: actor.userId },
            select: { commentId: true, emoji: true },
          }),
        ])
      : [[], []];
    const selected = new Set(own.map((row) => `${row.commentId}:${row.emoji}`));
    const byComment = new Map<string, { emoji: string; count: number; selected: boolean }[]>();
    for (const row of counts) {
      const reactions = byComment.get(row.commentId) ?? [];
      reactions.push({
        emoji: row.emoji,
        count: row._count,
        selected: selected.has(`${row.commentId}:${row.emoji}`),
      });
      byComment.set(row.commentId, reactions);
    }

    return {
      items: data.map((item) => ({
        ...item,
        content: sanitizeContent(item.content),
        reactions: byComment.get(item.id) ?? [],
      })),
      nextCursor,
    };
  }

  async react(
    actor: ActorContext,
    tenant: TenantContext,
    commentId: string,
    emoji: string,
    present: boolean,
  ) {
    if (!COMMENT_REACTIONS.some((allowed) => allowed === emoji))
      throw new AppException('Unsupported reaction', 'INVALID_REACTION', HttpStatus.BAD_REQUEST);
    const comment = await this.prisma.comment.findFirst({
      where: { id: commentId, tenantId: tenant.tenantId, deletedAt: null },
      select: { entityType: true, entityId: true },
    });
    if (!comment) throw new AppException('Comment unavailable', 'NOT_FOUND', HttpStatus.NOT_FOUND);
    const { projectId } = await this.assertEntityAccess(
      actor,
      tenant,
      comment.entityType,
      comment.entityId,
      'write',
    );
    const data = { commentId, userId: actor.userId, emoji };
    const changed = present
      ? await this.prisma.commentReaction.createMany({ data, skipDuplicates: true })
      : await this.prisma.commentReaction.deleteMany({ where: data });
    if (changed.count) {
      const hint = JSON.stringify({
        event: 'comment.reaction_changed',
        data: {
          id: commentId,
          tenantId: tenant.tenantId,
          ...comment,
          projectId,
          changeId: crypto.randomUUID(),
        },
      });
      await Promise.all([
        this.redis.publish(`entity:${comment.entityType}:${comment.entityId}:comments`, hint),
        ...(projectId ? [this.redis.publish(`project:${projectId}:comments`, hint)] : []),
      ]).catch(() => this.logger.warn('Failed to publish reaction update', CommentsService.name));
    }
    return { selected: present };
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

    await this.assertEntityAccess(actor, tenant, comment.entityType, comment.entityId, 'write');
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.comment.update({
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

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'comment.updated',
        aggregateType: 'COMMENT',
        aggregateId: row.id,
        version: row.version,
        payload: { commentId: row.id, tenantId: tenant.tenantId },
      });
      return row;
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

    await this.assertEntityAccess(actor, tenant, comment.entityType, comment.entityId, 'write');
    const deleted = await this.prisma.$transaction(async (tx) => {
      const row = await tx.comment.update({
        where: { id: commentId },
        data: {
          deletedAt: new Date(),
          version: { increment: 1 },
        },
      });

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'comment.deleted',
        aggregateType: 'COMMENT',
        aggregateId: row.id,
        version: row.version,
        payload: { commentId: row.id, tenantId: tenant.tenantId },
      });
      return row;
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
