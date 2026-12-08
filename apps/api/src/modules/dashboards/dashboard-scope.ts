import type { ActorContext, TenantContext } from '@nexora/contracts';
import type { Prisma } from '@nexora/database';

export const canSeeAllProjects = (tenant: TenantContext) =>
  tenant.role === 'OWNER' || tenant.role === 'ADMIN';

export function dashboardProjectScope(
  actor: ActorContext,
  tenant: TenantContext,
): Prisma.ProjectWhereInput {
  return {
    tenantId: tenant.tenantId,
    deletedAt: null,
    ...(canSeeAllProjects(tenant) ? {} : { members: { some: { userId: actor.userId } } }),
  };
}
