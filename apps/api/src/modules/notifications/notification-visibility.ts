import type { Prisma } from '@nexora/database';

export function visibleNotification(
  tenantId: string,
  userId: string,
): Prisma.NotificationWhereInput {
  const activeAdmin = {
    memberships: {
      some: {
        tenantId,
        userId,
        status: 'ACTIVE',
        role: { in: ['OWNER', 'ADMIN'] },
      },
    },
  } satisfies Prisma.TenantWhereInput;
  return {
    AND: [{ OR: [{ type: { not: 'BILLING_UPDATE' } }, { tenant: activeAdmin }] }],
    OR: [
      { projectId: null },
      {
        project: {
          tenantId,
          deletedAt: null,
          OR: [{ members: { some: { userId } } }, { tenant: activeAdmin }],
        },
      },
    ],
  };
}
