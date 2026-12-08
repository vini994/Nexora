import { sortDirection } from '../../read-pagination';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '@nexora/common';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { EntitlementService, OutboxService, PrismaService, type Prisma } from '@nexora/database';
import { RedisService } from '@nexora/redis';
import { ActivityService } from '../activity/activity.service';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from './project-authorization.service';
import type {
  CreateProjectDto,
  ListProjectsQueryDto,
  UpdateProjectDto,
  UpsertProjectMemberDto,
} from './projects.dto';

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly projectAuth: ProjectAuthorizationService,
    private readonly redis: RedisService,
    private readonly entitlements: EntitlementService,
  ) {}

  async create(
    actor: ActorContext,
    tenant: TenantContext,
    dto: CreateProjectDto,
    tx?: Prisma.TransactionClient,
  ) {
    const slug = dto.slug ?? slugify(dto.name);
    if (!slug) {
      throw new AppException('Invalid project slug', 'VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    }

    const existing = await (tx ?? this.prisma).project.findUnique({
      where: {
        tenantId_slug: {
          tenantId: tenant.tenantId,
          slug,
        },
      },
    });

    if (existing) {
      throw new AppException(
        'Project slug already exists in this tenant',
        'PROJECT_SLUG_EXISTS',
        HttpStatus.CONFLICT,
      );
    }

    const write = async (tx: Prisma.TransactionClient) => {
      await this.entitlements.reserveResource(tx, tenant.tenantId, 'projects');
      const created = await tx.project.create({
        data: {
          tenantId: tenant.tenantId,
          name: dto.name.trim(),
          slug,
          description: dto.description ?? null,
          status: dto.status ?? 'PLANNING',
          ownerId: actor.userId,
          createdBy: actor.userId,
        },
      });

      await tx.projectMember.create({
        data: {
          projectId: created.id,
          userId: actor.userId,
          role: 'OWNER',
        },
      });

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'project.created',
        version: 1,
        aggregateType: 'PROJECT',
        aggregateId: created.id,
        payload: {
          projectId: created.id,
          tenantId: created.tenantId,
          name: created.name,
          slug: created.slug,
          status: created.status,
          ownerId: created.ownerId,
          createdBy: created.createdBy,
        },
      });

      return created;
    };
    const project = tx ? await write(tx) : await this.prisma.$transaction(write);

    await this.auditService.record(
      {
        action: 'project.created',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'project',
        targetId: project.id,
        metadata: { slug: project.slug },
      },
      tx,
    );

    return project;
  }

  async getById(actor: ActorContext, tenant: TenantContext, projectId: string) {
    return this.projectAuth.assertProjectAccess(
      actor,
      tenant,
      projectId,
      ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'],
      { allowArchived: true },
    );
  }

  async list(actor: ActorContext, tenant: TenantContext, query: ListProjectsQueryDto) {
    const limit = query.limit ?? 20;
    const isTenantAdmin = tenant.role === 'OWNER' || tenant.role === 'ADMIN';

    const direction = sortDirection(query);
    const where = {
      tenantId: tenant.tenantId,
      ...(query.q?.trim()
        ? { name: { contains: query.q.trim(), mode: 'insensitive' as const } }
        : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(!query.includeArchived ? { deletedAt: null } : {}),
      ...(!isTenantAdmin
        ? {
            members: {
              some: { userId: actor.userId },
            },
          }
        : {}),
    };
    if (
      query.cursor &&
      !(await this.prisma.project.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true },
      }))
    )
      throw new AppException('Cursor unavailable', 'INVALID_CURSOR', HttpStatus.BAD_REQUEST);
    const items = await this.prisma.project.findMany({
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

  async update(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    dto: UpdateProjectDto,
  ) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, ['OWNER', 'EDITOR']);

    const project = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.project.updateMany({
        where: {
          id: projectId,
          tenantId: tenant.tenantId,
          version: dto.version,
          deletedAt: null,
        },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new AppException(
          'Project version conflict or project has been archived',
          'VERSION_CONFLICT',
          HttpStatus.CONFLICT,
        );
      }

      const proj = await tx.project.findUniqueOrThrow({ where: { id: projectId } });

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'project.updated',
        version: proj.version,
        aggregateType: 'PROJECT',
        aggregateId: proj.id,
        payload: {
          projectId: proj.id,
          tenantId: proj.tenantId,
          name: proj.name,
          status: proj.status,
          version: proj.version,
          updatedBy: actor.userId,
        },
      });

      return proj;
    });

    await this.auditService.record({
      action: 'project.updated',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'project',
      targetId: project.id,
      metadata: { version: project.version },
    });

    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'project.updated',
      entityType: 'PROJECT',
      entityId: project.id,
      metadata: { version: project.version, status: project.status },
      projectId: project.id,
    });

    try {
      await this.redis.publish(
        `project:${project.id}:updates`,
        JSON.stringify({ event: 'project.updated', data: project }),
      );
    } catch {
      // Redis publishing is best-effort for live push
    }

    return project;
  }

  async archive(actor: ActorContext, tenant: TenantContext, projectId: string, version: number) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, ['OWNER']);

    const updated = await this.prisma.project.updateMany({
      where: {
        id: projectId,
        tenantId: tenant.tenantId,
        version,
        deletedAt: null,
      },
      data: {
        status: 'ARCHIVED',
        deletedAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      throw new AppException(
        'Project version conflict or already archived',
        'VERSION_CONFLICT',
        HttpStatus.CONFLICT,
      );
    }

    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: projectId } });

    await this.auditService.record({
      action: 'project.archived',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'project',
      targetId: project.id,
    });

    return project;
  }

  async restore(actor: ActorContext, tenant: TenantContext, projectId: string, version: number) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, ['OWNER'], {
      allowArchived: true,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.entitlements.reserveResource(tx, tenant.tenantId, 'projects');
      return tx.project.updateMany({
        where: {
          id: projectId,
          tenantId: tenant.tenantId,
          version,
          deletedAt: { not: null },
        },
        data: {
          status: 'ACTIVE',
          deletedAt: null,
          version: { increment: 1 },
        },
      });
    });

    if (updated.count === 0) {
      throw new AppException(
        'Project version conflict or project is not archived',
        'VERSION_CONFLICT',
        HttpStatus.CONFLICT,
      );
    }

    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: projectId } });

    await this.auditService.record({
      action: 'project.restored',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'project',
      targetId: project.id,
    });

    return project;
  }

  async listMembers(actor: ActorContext, tenant: TenantContext, projectId: string) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    return this.prisma.projectMember.findMany({
      where: { projectId },
      include: {
        user: {
          select: { id: true, email: true, name: true, avatarUrl: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async upsertMember(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    dto: UpsertProjectMemberDto,
  ) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, ['OWNER']);

    const member = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid AND tenant_id = ${tenant.tenantId}::uuid FOR UPDATE`;
      const tenantMembership = await tx.membership.findUnique({
        where: {
          tenantId_userId: {
            tenantId: tenant.tenantId,
            userId: dto.userId,
          },
        },
      });

      if (!tenantMembership || tenantMembership.status !== 'ACTIVE') {
        throw new AppException(
          'Target user must have an active membership in this tenant',
          'INVALID_TENANT_MEMBERSHIP',
          HttpStatus.BAD_REQUEST,
        );
      }

      const existing = await tx.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId,
            userId: dto.userId,
          },
        },
      });

      if (existing?.role === 'OWNER' && dto.role !== 'OWNER') {
        const ownerCount = await tx.projectMember.count({
          where: { projectId, role: 'OWNER' },
        });
        if (ownerCount <= 1) {
          throw new AppException(
            'Cannot demote the last project OWNER',
            'LAST_PROJECT_OWNER_PROTECTED',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      const member = await tx.projectMember.upsert({
        where: {
          projectId_userId: {
            projectId,
            userId: dto.userId,
          },
        },
        update: { role: dto.role },
        create: {
          projectId,
          userId: dto.userId,
          role: dto.role,
        },
      });

      return member;
    });

    await this.auditService.record({
      action: 'project.member_upserted',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'project_member',
      targetId: member.id,
      metadata: { projectId, userId: dto.userId, role: dto.role },
    });

    return member;
  }

  async removeMember(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    userId: string,
  ) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, ['OWNER']);

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid AND tenant_id = ${tenant.tenantId}::uuid FOR UPDATE`;
      const existing = await tx.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId } },
      });

      if (!existing) {
        throw new AppException(
          'Project member not found',
          'PROJECT_MEMBER_NOT_FOUND',
          HttpStatus.NOT_FOUND,
        );
      }

      if (existing.role === 'OWNER') {
        const ownerCount = await tx.projectMember.count({
          where: { projectId, role: 'OWNER' },
        });
        if (ownerCount <= 1) {
          throw new AppException(
            'Cannot remove the last project OWNER',
            'LAST_PROJECT_OWNER_PROTECTED',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      await tx.projectMember.delete({
        where: { projectId_userId: { projectId, userId } },
      });
    });

    return { removed: true, projectId, userId };
  }
}
