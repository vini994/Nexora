import { sortDirection } from '../../read-pagination';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { AppException } from '@nexora/common';
import type {
  ActorContext,
  TaskCreatedPayload,
  TaskUpdatedPayload,
  TenantContext,
} from '@nexora/contracts';
import { OutboxService, type Prisma, PrismaService } from '@nexora/database';
import { KafkaEventBus, createDomainEvent } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import { ActivityService } from '../activity/activity.service';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import {
  analyzeImpact,
  type DependencyEdgeRecord,
  topologicalSort,
  traverseDownstream,
  traverseUpstream,
  wouldCreateCycle,
} from './dependency-graph';
import type {
  AssignTaskDto,
  ChangeTaskStatusDto,
  CreateDependencyDto,
  CreateTaskDto,
  ListTasksQueryDto,
  UpdateTaskDto,
} from './tasks.dto';

@Injectable()
export class TasksService {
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

  async create(
    actor: ActorContext,
    tenant: TenantContext,
    dto: CreateTaskDto,
    tx?: Prisma.TransactionClient,
    options?: { isMilestone?: boolean },
  ) {
    await this.projectAuth.assertProjectAccess(
      actor,
      tenant,
      dto.projectId,
      ['OWNER', 'EDITOR'],
      {},
      tx,
    );

    if (dto.parentTaskId) {
      const parent = await (tx ?? this.prisma).task.findUnique({ where: { id: dto.parentTaskId } });
      if (
        !parent ||
        parent.tenantId !== tenant.tenantId ||
        parent.projectId !== dto.projectId ||
        parent.deletedAt !== null
      ) {
        throw new AppException(
          'Parent task not found in this project',
          'PARENT_TASK_NOT_FOUND',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    if (dto.assigneeId) {
      await this.assertTenantMember(tenant.tenantId, dto.assigneeId, tx);
    }

    const write = async (tx: Prisma.TransactionClient) => {
      const createdTask = await tx.task.create({
        data: {
          tenantId: tenant.tenantId,
          projectId: dto.projectId,
          parentTaskId: dto.parentTaskId ?? null,
          isMilestone: options?.isMilestone ?? dto.isMilestone ?? false,
          title: dto.title.trim(),
          description: dto.description ?? null,
          status: dto.status ?? 'BACKLOG',
          priority: dto.priority ?? 'MEDIUM',
          assigneeId: dto.assigneeId ?? null,
          createdBy: actor.userId,
          startDate: dto.startDate ? new Date(dto.startDate) : null,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
          estimatedHours: dto.estimatedHours ?? null,
          actualHours: dto.actualHours ?? null,
        },
      });

      const outboxPayload: TaskCreatedPayload = {
        taskId: createdTask.id,
        projectId: createdTask.projectId,
        tenantId: createdTask.tenantId,
        title: createdTask.title,
        status: createdTask.status,
        createdBy: createdTask.createdBy,
      };

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'task.created',
        version: 1,
        aggregateType: 'TASK',
        aggregateId: createdTask.id,
        payload: outboxPayload,
      });

      return createdTask;
    };
    const task = tx ? await write(tx) : await this.prisma.$transaction(write);

    await this.auditService.record(
      {
        action: 'task.created',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'task',
        targetId: task.id,
        metadata: { projectId: task.projectId },
      },
      tx,
    );
    if (tx) return task;

    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'task.created',
      entityType: 'TASK',
      entityId: task.id,
      metadata: { title: task.title, status: task.status, priority: task.priority },
      projectId: task.projectId,
    });

    const payload: TaskCreatedPayload = {
      taskId: task.id,
      projectId: task.projectId,
      tenantId: task.tenantId,
      title: task.title,
      status: task.status,
      createdBy: task.createdBy,
    };

    try {
      await this.redis.publish(
        `project:${task.projectId}:tasks`,
        JSON.stringify({ event: 'task.created', data: task }),
      );
      await this.redis.publish(
        `task:${task.id}:updates`,
        JSON.stringify({ event: 'task.created', data: task }),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to publish task creation to Redis: ${err instanceof Error ? err.message : String(err)}`,
        TasksService.name,
      );
    }

    if (this.eventBus) {
      try {
        const domainEvent = createDomainEvent<TaskCreatedPayload>({
          eventType: 'task.created',
          producer: 'nexora-api',
          tenantId: tenant.tenantId,
          payload,
        });
        await this.eventBus.publish('nexora.domain.events', domainEvent);
      } catch (err) {
        this.logger.warn(
          `Failed to publish task.created domain event: ${err instanceof Error ? err.message : String(err)}`,
          TasksService.name,
        );
      }
    }

    return task;
  }

  async getById(actor: ActorContext, tenant: TenantContext, taskId: string) {
    const task = await this.loadTaskAndAssertAccess(actor, tenant, taskId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    const subtasks = await this.prisma.task.findMany({
      where: {
        tenantId: tenant.tenantId,
        parentTaskId: task.id,
        deletedAt: null,
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      ...task,
      subtasks,
    };
  }

  async list(actor: ActorContext, tenant: TenantContext, query: ListTasksQueryDto) {
    const limit = query.limit ?? 20;
    const isTenantAdmin = tenant.role === 'OWNER' || tenant.role === 'ADMIN';

    if (query.projectId) {
      await this.projectAuth.assertProjectAccess(actor, tenant, query.projectId, [
        'OWNER',
        'EDITOR',
        'COMMENTER',
        'VIEWER',
      ]);
    }

    const direction = sortDirection(query);
    const where = {
      tenantId: tenant.tenantId,
      ...(query.q?.trim()
        ? { title: { contains: query.q.trim(), mode: 'insensitive' as const } }
        : {}),
      deletedAt: null,
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}),
      ...(query.parentTaskId ? { parentTaskId: query.parentTaskId } : {}),
      project: {
        tenantId: tenant.tenantId,
        deletedAt: null,
        ...(!isTenantAdmin ? { members: { some: { userId: actor.userId } } } : {}),
      },
    };
    if (
      query.cursor &&
      !(await this.prisma.task.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true },
      }))
    )
      throw new AppException('Cursor unavailable', 'INVALID_CURSOR', HttpStatus.BAD_REQUEST);
    const items = await this.prisma.task.findMany({
      where,
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: direction }, { id: direction }],
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? (pageItems[pageItems.length - 1]?.id ?? null) : null;

    return {
      items: pageItems,
      nextCursor,
      hasMore,
    };
  }

  async update(actor: ActorContext, tenant: TenantContext, taskId: string, dto: UpdateTaskDto) {
    const previous = await this.loadTaskAndAssertAccess(actor, tenant, taskId, ['OWNER', 'EDITOR']);

    if (dto.assigneeId) {
      await this.assertTenantMember(tenant.tenantId, dto.assigneeId);
    }

    const task = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.task.updateMany({
        where: {
          id: taskId,
          tenantId: tenant.tenantId,
          version: dto.version,
          deletedAt: null,
        },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.assigneeId !== undefined ? { assigneeId: dto.assigneeId } : {}),
          ...(dto.startDate !== undefined ? { startDate: new Date(dto.startDate) } : {}),
          ...(dto.dueDate !== undefined
            ? { dueDate: dto.dueDate ? new Date(dto.dueDate) : null }
            : {}),
          ...(dto.estimatedHours !== undefined ? { estimatedHours: dto.estimatedHours } : {}),
          ...(dto.actualHours !== undefined ? { actualHours: dto.actualHours } : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new AppException(
          'Task version conflict or task has been archived',
          'VERSION_CONFLICT',
          HttpStatus.CONFLICT,
        );
      }

      const t = await tx.task.findUniqueOrThrow({ where: { id: taskId } });

      const outboxPayload: TaskUpdatedPayload = {
        taskId: t.id,
        projectId: t.projectId,
        tenantId: t.tenantId,
        title: t.title,
        status: t.status,
        priority: t.priority,
        version: t.version,
        updatedBy: actor.userId,
      };

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'task.updated',
        version: t.version,
        aggregateType: 'TASK',
        aggregateId: t.id,
        payload: {
          ...outboxPayload,
          previousDueDate: previous.dueDate?.toISOString() ?? null,
          dueDate: t.dueDate?.toISOString() ?? null,
        },
      });

      return t;
    });

    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: task.status === 'DONE' ? 'task.completed' : 'task.updated',
      entityType: 'TASK',
      entityId: task.id,
      metadata: {
        title: task.title,
        status: task.status,
        priority: task.priority,
        version: task.version,
      },
      projectId: task.projectId,
    });

    const payload: TaskUpdatedPayload = {
      taskId: task.id,
      projectId: task.projectId,
      tenantId: task.tenantId,
      title: task.title,
      status: task.status,
      priority: task.priority,
      version: task.version,
      updatedBy: actor.userId,
    };

    try {
      await this.redis.publish(
        `project:${task.projectId}:tasks`,
        JSON.stringify({ event: 'task.updated', data: task }),
      );
      await this.redis.publish(
        `task:${task.id}:updates`,
        JSON.stringify({ event: 'task.updated', data: task }),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to publish task update to Redis: ${err instanceof Error ? err.message : String(err)}`,
        TasksService.name,
      );
    }

    if (this.eventBus) {
      try {
        const domainEvent = createDomainEvent<TaskUpdatedPayload>({
          eventType: 'task.updated',
          producer: 'nexora-api',
          tenantId: tenant.tenantId,
          payload,
        });
        await this.eventBus.publish('nexora.domain.events', domainEvent);
      } catch (err) {
        this.logger.warn(
          `Failed to publish task.updated domain event: ${err instanceof Error ? err.message : String(err)}`,
          TasksService.name,
        );
      }
    }

    return task;
  }

  async assign(actor: ActorContext, tenant: TenantContext, taskId: string, dto: AssignTaskDto) {
    return this.update(actor, tenant, taskId, {
      version: dto.version,
      assigneeId: dto.assigneeId ?? null,
    });
  }

  async changeStatus(
    actor: ActorContext,
    tenant: TenantContext,
    taskId: string,
    dto: ChangeTaskStatusDto,
  ) {
    await this.loadTaskAndAssertAccess(actor, tenant, taskId, ['OWNER', 'EDITOR']);

    const task = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.task.updateMany({
        where: {
          id: taskId,
          tenantId: tenant.tenantId,
          version: dto.version,
          deletedAt: null,
        },
        data: {
          status: dto.status,
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new AppException('Task version conflict', 'VERSION_CONFLICT', HttpStatus.CONFLICT);
      }

      const t = await tx.task.findUniqueOrThrow({ where: { id: taskId } });

      const outboxPayload: TaskUpdatedPayload = {
        taskId: t.id,
        projectId: t.projectId,
        tenantId: t.tenantId,
        title: t.title,
        status: t.status,
        priority: t.priority,
        version: t.version,
        updatedBy: actor.userId,
      };

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'task.updated',
        version: t.version,
        aggregateType: 'TASK',
        aggregateId: t.id,
        payload: outboxPayload,
      });

      return t;
    });

    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: task.status === 'DONE' ? 'task.completed' : 'task.updated',
      entityType: 'TASK',
      entityId: task.id,
      metadata: {
        title: task.title,
        status: task.status,
        priority: task.priority,
        version: task.version,
      },
      projectId: task.projectId,
    });

    try {
      await this.redis.publish(
        `project:${task.projectId}:tasks`,
        JSON.stringify({ event: 'task.updated', data: task }),
      );
      await this.redis.publish(
        `task:${task.id}:updates`,
        JSON.stringify({ event: 'task.updated', data: task }),
      );
    } catch {
      // Redis publishing is best-effort
    }

    return task;
  }

  async archive(actor: ActorContext, tenant: TenantContext, taskId: string, version: number) {
    await this.loadTaskAndAssertAccess(actor, tenant, taskId, ['OWNER', 'EDITOR']);

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.task.updateMany({
        where: {
          id: taskId,
          tenantId: tenant.tenantId,
          version,
          deletedAt: null,
        },
        data: {
          deletedAt: new Date(),
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new AppException(
          'Task version conflict or already archived',
          'VERSION_CONFLICT',
          HttpStatus.CONFLICT,
        );
      }

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'task.archived',
        aggregateType: 'TASK',
        aggregateId: taskId,
        version: version + 1,
        payload: { taskId, tenantId: tenant.tenantId },
      });
    });

    return { archived: true, id: taskId };
  }

  async createDependency(
    actor: ActorContext,
    tenant: TenantContext,
    sourceTaskId: string,
    dto: CreateDependencyDto,
    tx?: Prisma.TransactionClient,
  ) {
    const sourceTask = await this.loadTaskAndAssertAccess(
      actor,
      tenant,
      sourceTaskId,
      ['OWNER', 'EDITOR'],
      tx,
    );
    const targetTask = await this.loadTaskAndAssertAccess(
      actor,
      tenant,
      dto.targetTaskId,
      ['OWNER', 'EDITOR'],
      tx,
    );

    if (sourceTask.id === targetTask.id) {
      throw new AppException(
        'A task cannot depend on itself',
        'SELF_DEPENDENCY_FORBIDDEN',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (sourceTask.projectId !== targetTask.projectId) {
      throw new AppException(
        'Dependencies must be within the same project',
        'CROSS_PROJECT_DEPENDENCY_FORBIDDEN',
        HttpStatus.BAD_REQUEST,
      );
    }

    const write = async (tx: Prisma.TransactionClient) => {
      // Serialize graph writers before reading edges under PostgreSQL READ COMMITTED.
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${sourceTask.projectId}::uuid
        AND tenant_id = ${tenant.tenantId}::uuid FOR UPDATE`;
      const existing = await tx.taskDependency.findUnique({
        where: {
          sourceTaskId_targetTaskId_dependencyType: {
            sourceTaskId: sourceTask.id,
            targetTaskId: targetTask.id,
            dependencyType: dto.dependencyType,
          },
        },
      });

      if (existing) {
        throw new AppException(
          'Dependency already exists',
          'DUPLICATE_DEPENDENCY',
          HttpStatus.CONFLICT,
        );
      }

      const projectEdges = await this.loadProjectEdges(tenant.tenantId, sourceTask.projectId, tx);
      const cycleCheck = wouldCreateCycle(projectEdges, {
        sourceTaskId: sourceTask.id,
        targetTaskId: targetTask.id,
        dependencyType: dto.dependencyType,
      });

      if (cycleCheck.createsCycle) {
        throw new AppException(
          'Dependency would create a cycle in the task graph',
          'DEPENDENCY_CYCLE_DETECTED',
          HttpStatus.CONFLICT,
          { cyclePath: cycleCheck.path },
        );
      }

      const record = await tx.taskDependency.create({
        data: {
          tenantId: tenant.tenantId,
          sourceTaskId: sourceTask.id,
          targetTaskId: targetTask.id,
          dependencyType: dto.dependencyType,
          createdBy: actor.userId,
        },
      });
      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'task.dependency_added',
        aggregateType: 'TASK',
        aggregateId: sourceTask.id,
        payload: { taskId: sourceTask.id, tenantId: tenant.tenantId },
      });
      return record;
    };
    if (tx) return write(tx);
    const dep = await this.prisma.$transaction(write, { isolationLevel: 'ReadCommitted' });

    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'dependency.added',
      entityType: 'TASK',
      entityId: sourceTask.id,
      metadata: { targetTaskId: targetTask.id, dependencyType: dto.dependencyType },
      projectId: sourceTask.projectId,
    });

    return dep;
  }

  async removeDependency(
    actor: ActorContext,
    tenant: TenantContext,
    sourceTaskId: string,
    dependencyId: string,
  ) {
    await this.loadTaskAndAssertAccess(actor, tenant, sourceTaskId, ['OWNER', 'EDITOR']);

    const dep = await this.prisma.taskDependency.findUnique({ where: { id: dependencyId } });
    if (!dep || dep.sourceTaskId !== sourceTaskId) {
      throw new AppException('Dependency not found', 'DEPENDENCY_NOT_FOUND', HttpStatus.NOT_FOUND);
    }
    if (dep.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant access is forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.taskDependency.delete({ where: { id: dependencyId } });
      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'task.dependency_removed',
        aggregateType: 'TASK',
        aggregateId: sourceTaskId,
        payload: { taskId: sourceTaskId, tenantId: tenant.tenantId },
      });
    });
    return { removed: true, id: dependencyId };
  }

  async listDependencies(actor: ActorContext, tenant: TenantContext, taskId: string) {
    const task = await this.loadTaskAndAssertAccess(actor, tenant, taskId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    const direct = await this.prisma.taskDependency.findMany({
      where: { tenantId: tenant.tenantId, sourceTaskId: task.id },
      orderBy: { createdAt: 'asc' },
    });

    const edges = await this.loadProjectEdges(tenant.tenantId, task.projectId);
    const upstream = traverseUpstream(edges, task.id);

    return {
      taskId: task.id,
      direct,
      upstream,
    };
  }

  async listDependents(actor: ActorContext, tenant: TenantContext, taskId: string) {
    const task = await this.loadTaskAndAssertAccess(actor, tenant, taskId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    const direct = await this.prisma.taskDependency.findMany({
      where: { tenantId: tenant.tenantId, targetTaskId: task.id },
      orderBy: { createdAt: 'asc' },
    });

    const edges = await this.loadProjectEdges(tenant.tenantId, task.projectId);
    const downstream = traverseDownstream(edges, task.id);

    return {
      taskId: task.id,
      direct,
      downstream,
    };
  }

  async getImpact(actor: ActorContext, tenant: TenantContext, taskId: string) {
    const task = await this.loadTaskAndAssertAccess(actor, tenant, taskId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    const edges = await this.loadProjectEdges(tenant.tenantId, task.projectId);
    return analyzeImpact(edges, task.id);
  }

  async getProjectTopologicalOrder(actor: ActorContext, tenant: TenantContext, projectId: string) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    const tasks = await this.prisma.task.findMany({
      where: { tenantId: tenant.tenantId, projectId, deletedAt: null },
      select: { id: true },
    });
    const edges = await this.loadProjectEdges(tenant.tenantId, projectId);

    return topologicalSort(
      tasks.map((t) => t.id),
      edges,
    );
  }

  private async loadTaskAndAssertAccess(
    actor: ActorContext,
    tenant: TenantContext,
    taskId: string,
    allowedRoles: readonly ('OWNER' | 'EDITOR' | 'COMMENTER' | 'VIEWER')[],
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const task = await db.task.findUnique({ where: { id: taskId } });
    if (!task) {
      throw new AppException('Task not found', 'TASK_NOT_FOUND', HttpStatus.NOT_FOUND);
    }
    if (task.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant task access is forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }
    if (task.deletedAt !== null) {
      throw new AppException('Task is archived', 'TASK_ARCHIVED', HttpStatus.NOT_FOUND);
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, task.projectId, allowedRoles, {}, db);
    return task;
  }

  private async assertTenantMember(
    tenantId: string,
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const membership = await db.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    });
    if (!membership || membership.status !== 'ACTIVE') {
      throw new AppException(
        'Assignee must have an active membership in this tenant',
        'INVALID_ASSIGNEE',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private async loadProjectEdges(
    tenantId: string,
    projectId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<DependencyEdgeRecord[]> {
    return db.taskDependency.findMany({
      where: {
        tenantId,
        sourceTask: { tenantId, projectId, deletedAt: null },
        targetTask: { tenantId, projectId, deletedAt: null },
      },
      select: {
        sourceTaskId: true,
        targetTaskId: true,
        dependencyType: true,
      },
    });
  }
}
