import { redactSensitiveText } from '@nexora/common';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { RoleCode } from '@prisma/client';
import type { ActorContext, SearchResponse, TenantContext } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import {
  SEARCH_PROVIDER_TOKEN,
  type SearchProvider,
  type SearchSecurityContext,
} from '@nexora/search';
import type { SearchQueryDto } from './search.dto';

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
    @Inject(SEARCH_PROVIDER_TOKEN)
    private readonly searchProvider: SearchProvider,
  ) {}

  async search(
    actor: ActorContext,
    tenant: TenantContext,
    dto: SearchQueryDto,
  ): Promise<SearchResponse> {
    // 1. Determine user's tenant-level role
    const membership = await this.prisma.membership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: tenant.tenantId,
          userId: actor.userId,
        },
      },
      select: { status: true, role: true },
    });

    if (membership?.status !== 'ACTIVE')
      throw new ForbiddenException('Active tenant membership required');
    const isSuperAdminOrOwner = membership?.role === 'OWNER' || membership?.role === 'ADMIN';

    // 2. Fetch user's allowed project IDs within this tenant
    let allowedProjectIds: string[] = [];

    if (!isSuperAdminOrOwner) {
      const projectMembers = await this.prisma.projectMember.findMany({
        where: {
          userId: actor.userId,
          project: {
            tenantId: tenant.tenantId,
            deletedAt: null,
          },
        },
        select: { projectId: true },
      });
      allowedProjectIds = projectMembers.map((pm) => pm.projectId);
    }

    // 3. Resolve user permissions (from role)
    const userRole: RoleCode = membership.role;
    const rolePermissions = isSuperAdminOrOwner
      ? []
      : await this.prisma.rolePermission.findMany({
          where: { roleCode: userRole },
          select: { permissionCode: true },
        });
    const permissions = rolePermissions.map((rp) => rp.permissionCode);

    // 4. Construct search security context
    const securityContext: SearchSecurityContext = {
      tenantId: tenant.tenantId,
      userId: actor.userId,
      allowedProjectIds,
      permissions,
      isSuperAdminOrOwner,
    };

    // If caller specifically scoped to a project, enforce access
    if (dto.projectId && !isSuperAdminOrOwner && !allowedProjectIds.includes(dto.projectId)) {
      this.logger.warn(
        `User ${actor.userId} attempted search on unauthorized project ${dto.projectId}`,
        SearchService.name,
      );
      return {
        items: [],
        total: 0,
        mode: dto.mode ?? 'hybrid',
        hasMore: false,
        nextCursor: null,
        tookMs: 1,
      };
    }

    // 5. Delegate to pluggable SearchProvider
    return this.searchProvider.search(
      dto.mode === 'keyword' ? dto : { ...dto, query: redactSensitiveText(dto.query ?? '') },
      securityContext,
    );
  }
}
