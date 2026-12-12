import { roleHasPermission } from '@nexora/contracts';
import { Injectable } from '@nestjs/common';
import { TokenService } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

export interface AuthenticatedSocketUser {
  actor: ActorContext;
  tenant: TenantContext;
}

@Injectable()
export class RealtimeAuthService {
  constructor(
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  /**
   * Authenticates a WebSocket handshake given raw auth token and tenantId.
   */
  async authenticate(
    token: string | undefined,
    tenantId: string | undefined,
  ): Promise<AuthenticatedSocketUser | null> {
    if (!token || !tenantId) {
      return null;
    }

    try {
      const cleanToken = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
      const claims = this.tokenService.verifyAccessToken(cleanToken);

      if (claims.tid !== tenantId) return null;
      if (
        claims.sid &&
        !(await this.prisma.authSession.findFirst({
          where: {
            id: claims.sid,
            userId: claims.sub,
            tenantId,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        }))
      )
        return null;

      const membership = await this.prisma.membership.findUnique({
        where: {
          tenantId_userId: {
            tenantId,
            userId: claims.sub,
          },
        },
        include: {
          tenant: true,
          user: true,
        },
      });

      if (
        !membership ||
        membership.user.status !== 'ACTIVE' ||
        membership.status !== 'ACTIVE' ||
        membership.tenant.status !== 'ACTIVE'
      ) {
        return null;
      }

      const actor: ActorContext = {
        userId: membership.user.id,
        sessionId: claims.sid,
        email: membership.user.email,
        name: membership.user.name,
        tenantId: membership.tenantId,
        role: membership.role,
      };

      const tenant: TenantContext = {
        tenantId: membership.tenant.id,
        slug: membership.tenant.slug,
        name: membership.tenant.name,
        role: membership.role,
      };

      return { actor, tenant };
    } catch (err) {
      this.logger.debug(
        `Socket authentication failed: ${err instanceof Error ? err.message : String(err)}`,
        RealtimeAuthService.name,
      );
      return null;
    }
  }

  /**
   * Validates if the authenticated user has access to a project within their tenant.
   */
  async canAccessProject(
    actor: ActorContext,
    tenantId: string,
    projectId: string,
  ): Promise<boolean> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project || project.tenantId !== tenantId || project.deletedAt !== null) {
      return false;
    }

    // Tenant owners and admins have access to all projects in the tenant
    if (actor.role === 'OWNER' || actor.role === 'ADMIN') {
      return true;
    }

    const member = await this.prisma.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId: actor.userId,
        },
      },
    });

    return Boolean(member);
  }

  /**
   * Validates if the authenticated user has access to a task within their tenant.
   */
  async canAccessTask(actor: ActorContext, tenantId: string, taskId: string): Promise<boolean> {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task || task.tenantId !== tenantId || task.deletedAt !== null) {
      return false;
    }

    return this.canAccessProject(actor, tenantId, task.projectId);
  }

  async canReadComments(
    actor: ActorContext,
    tenantId: string,
    type: string,
    id: string,
  ): Promise<boolean> {
    if (!actor.role || !roleHasPermission(actor.role, 'comment.read')) return false;
    if (type === 'PROJECT')
      return (
        roleHasPermission(actor.role, 'project.read') && this.canAccessProject(actor, tenantId, id)
      );
    if (type === 'TASK')
      return roleHasPermission(actor.role, 'task.read') && this.canAccessTask(actor, tenantId, id);
    const target = { where: { id, tenantId, deletedAt: null }, select: { projectId: true } };
    const row =
      type === 'MEETING' && roleHasPermission(actor.role, 'meeting.read')
        ? await this.prisma.meeting.findFirst(target)
        : type === 'DOCUMENT' && roleHasPermission(actor.role, 'document.read')
          ? await this.prisma.document.findFirst(target)
          : null;
    return Boolean(
      row && (!row.projectId || (await this.canAccessProject(actor, tenantId, row.projectId))),
    );
  }
}
