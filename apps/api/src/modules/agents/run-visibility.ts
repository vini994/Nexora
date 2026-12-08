import type { ActorContext } from '@nexora/contracts';
import type { Prisma } from '@nexora/database';

export function agentRunVisibility(
  tenantId: string,
  actor?: ActorContext,
): Prisma.AgentRunWhereInput {
  if (!actor || actor.role === 'OWNER' || actor.role === 'ADMIN') return {};
  return {
    OR: [
      { projectId: null, projectRestricted: false },
      { project: { tenantId, deletedAt: null, members: { some: { userId: actor.userId } } } },
    ],
  };
}
