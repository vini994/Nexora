import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '@nexora/common';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { PrismaService, type Prisma } from '@nexora/database';
import type { ProjectRoleType } from './projects.dto';

@Injectable()
export class ProjectAuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async assertProjectAccess(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    allowedProjectRoles: readonly ProjectRoleType[],
    options: { allowArchived?: boolean } = {},
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const project = await db.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      throw new AppException('Project not found', 'PROJECT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (project.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant project access is forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    if (!options.allowArchived && project.deletedAt !== null) {
      throw new AppException('Project is archived', 'PROJECT_ARCHIVED', HttpStatus.NOT_FOUND);
    }

    if (tenant.role === 'OWNER' || tenant.role === 'ADMIN') {
      return project;
    }

    const member = await db.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId: project.id,
          userId: actor.userId,
        },
      },
    });

    if (!member || !allowedProjectRoles.includes(member.role)) {
      throw new AppException(
        'Insufficient project permissions',
        'PROJECT_FORBIDDEN',
        HttpStatus.FORBIDDEN,
      );
    }

    return project;
  }
}
