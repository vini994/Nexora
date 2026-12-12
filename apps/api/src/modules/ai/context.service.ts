import { ForbiddenException, Injectable } from '@nestjs/common';
import type { RoleCode } from '@prisma/client';
import type {
  ActorContext,
  AssembledContext,
  ContextItem,
  ContextItemType,
  TenantContext,
} from '@nexora/contracts';
import { roleHasPermission } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

export interface AssembleContextOptions {
  query?: string;
  projectId?: string;
  maxTokenBudget?: number;
  entityTypes?: ContextItemType[];
}

@Injectable()
export class ContextService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-context-engine',
    level: 'info',
  });

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Retrieves, authorizes, deduplicates, ranks, and budgets multi-source context.
   * Guarantees the LLM NEVER receives unauthorized or cross-tenant data.
   */
  async assembleContext(
    actor: ActorContext,
    tenant: TenantContext,
    options: AssembleContextOptions = {},
  ): Promise<AssembledContext> {
    const maxBudget = options.maxTokenBudget ?? 3500;

    // 1. Authorization: Resolve actor's allowed project IDs in this tenant
    const { allowedProjectIds, isSuperAdminOrOwner, role } = await this.resolveAllowedProjects(
      actor.userId,
      tenant.tenantId,
    );

    // If specific projectId requested, strictly verify authorization
    if (options.projectId) {
      const isAllowed =
        roleHasPermission(role, 'project.read') &&
        (isSuperAdminOrOwner
          ? Boolean(
              await this.prisma.project.findFirst({
                where: { id: options.projectId, tenantId: tenant.tenantId, deletedAt: null },
                select: { id: true },
              }),
            )
          : allowedProjectIds.includes(options.projectId));
      if (!isAllowed) {
        this.logger.warn(
          `Unauthorized context assembly attempt: User ${actor.userId} requested project ${options.projectId} in tenant ${tenant.tenantId}`,
        );
        throw new ForbiddenException(
          `Access to project ${options.projectId} is forbidden for this user`,
        );
      }
    }

    const targetProjectIds = options.projectId
      ? [options.projectId]
      : isSuperAdminOrOwner
        ? undefined
        : allowedProjectIds;

    const candidateItems: ContextItem[] = [];

    // 2. Multi-source Retrieval bounded by tenant, authorization, and entityTypes
    const types = options.entityTypes ? new Set(options.entityTypes) : null;
    const shouldRetrieve = (type: ContextItemType) => !types || types.has(type);

    await Promise.all([
      shouldRetrieve('project') && roleHasPermission(role, 'project.read')
        ? this.retrieveProjects(tenant.tenantId, targetProjectIds, candidateItems)
        : Promise.resolve(),
      (shouldRetrieve('task') || shouldRetrieve('dependency')) &&
      roleHasPermission(role, 'task.read')
        ? this.retrieveTasksAndDependencies(tenant.tenantId, targetProjectIds, candidateItems)
        : Promise.resolve(),
      (shouldRetrieve('meeting') || shouldRetrieve('decision')) &&
      roleHasPermission(role, 'meeting.read')
        ? this.retrieveMeetingsAndIntelligence(tenant.tenantId, targetProjectIds, candidateItems)
        : Promise.resolve(),
      shouldRetrieve('document') && roleHasPermission(role, 'document.read')
        ? this.retrieveDocuments(tenant.tenantId, targetProjectIds, candidateItems)
        : Promise.resolve(),
      shouldRetrieve('comment') && roleHasPermission(role, 'comment.read')
        ? this.retrieveComments(tenant.tenantId, targetProjectIds, role, candidateItems)
        : Promise.resolve(),
      !options.projectId &&
      isSuperAdminOrOwner &&
      roleHasPermission(role, 'integration.read') &&
      shouldRetrieve('github_activity')
        ? this.retrieveGitHubActivity(tenant.tenantId, candidateItems)
        : Promise.resolve(),
      !options.projectId &&
      isSuperAdminOrOwner &&
      roleHasPermission(role, 'integration.read') &&
      shouldRetrieve('calendar_activity')
        ? this.retrieveCalendarActivity(tenant.tenantId, candidateItems)
        : Promise.resolve(),
    ]);

    // 3. Relevance Filtering & Scoring (if query provided)
    const scoredItems = this.scoreAndFilterRelevance(candidateItems, options.query);

    // 4. Deduplication
    const deduplicated = this.deduplicateItems(scoredItems);

    // 5. Ranking (Sort descending by relevance score, recency, and importance)
    deduplicated.sort((a, b) => {
      const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
      if (Math.abs(scoreDiff) > 0.05) return scoreDiff;
      const bDate = b.provenance.updatedAt ? new Date(b.provenance.updatedAt).getTime() : 0;
      const aDate = a.provenance.updatedAt ? new Date(a.provenance.updatedAt).getTime() : 0;
      return bDate - aDate;
    });

    // 6. Token Budgeting & Provenance
    const assembledItems: ContextItem[] = [];
    let currentTokens = 0;
    let truncated = false;
    let droppedCount = 0;

    for (const item of deduplicated) {
      if (currentTokens + item.tokenCount <= maxBudget) {
        assembledItems.push(item);
        currentTokens += item.tokenCount;
      } else {
        // Check if we can fit a truncated partial piece of the item if we have at least 100 tokens left
        const remainingTokens = maxBudget - currentTokens;
        if (remainingTokens >= 80 && assembledItems.length < 5) {
          const truncatedChars = remainingTokens * 4;
          const partialContent = item.content.slice(0, truncatedChars) + '... [truncated]';
          assembledItems.push({
            ...item,
            content: partialContent,
            tokenCount: remainingTokens,
          });
          currentTokens += remainingTokens;
          truncated = true;
        } else {
          truncated = true;
          droppedCount++;
        }
      }
    }

    return {
      items: assembledItems,
      totalTokens: currentTokens,
      truncated,
      droppedItemCount: droppedCount,
    };
  }

  private async resolveAllowedProjects(
    userId: string,
    tenantId: string,
  ): Promise<{ allowedProjectIds: string[]; isSuperAdminOrOwner: boolean; role: RoleCode }> {
    const membership = await this.prisma.membership.findUnique({
      where: {
        tenantId_userId: {
          tenantId,
          userId,
        },
      },
    });

    if (membership?.status !== 'ACTIVE')
      throw new ForbiddenException('Active tenant membership required');
    const role: RoleCode = membership.role;
    const isSuperAdminOrOwner = role === 'OWNER' || role === 'ADMIN';

    if (isSuperAdminOrOwner) {
      return { allowedProjectIds: [], isSuperAdminOrOwner: true, role };
    }

    const projectMembers = await this.prisma.projectMember.findMany({
      where: {
        userId,
        project: {
          tenantId,
          deletedAt: null,
        },
      },
      select: { projectId: true },
    });

    return {
      allowedProjectIds: projectMembers.map((pm) => pm.projectId),
      isSuperAdminOrOwner: false,
      role,
    };
  }

  private async retrieveProjects(
    tenantId: string,
    targetProjectIds: string[] | undefined,
    out: ContextItem[],
  ): Promise<void> {
    const projects = await this.prisma.project.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(targetProjectIds ? { id: { in: targetProjectIds } } : {}),
      },
      take: 10,
      orderBy: { updatedAt: 'desc' },
    });

    for (const p of projects) {
      const content = `Project: ${p.name} (${p.slug})\nStatus: ${p.status}\nDescription: ${p.description ?? 'None'}`;
      out.push({
        id: p.id,
        type: 'project',
        title: p.name,
        content,
        tokenCount: this.estimateTokens(content),
        provenance: {
          entityType: 'project',
          entityId: p.id,
          projectId: p.id,
          title: p.name,
          updatedAt: p.updatedAt.toISOString(),
        },
      });
    }
  }

  private async retrieveTasksAndDependencies(
    tenantId: string,
    targetProjectIds: string[] | undefined,
    out: ContextItem[],
  ): Promise<void> {
    const tasks = await this.prisma.task.findMany({
      where: {
        tenantId,
        deletedAt: null,
        project: { tenantId, deletedAt: null },
        ...(targetProjectIds ? { projectId: { in: targetProjectIds } } : {}),
      },
      include: {
        incomingDependencies: {
          where: { tenantId, sourceTask: { tenantId, deletedAt: null } },
          include: { sourceTask: { select: { title: true, projectId: true } } },
        },
      },
      take: 40,
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
    });

    for (const t of tasks) {
      const blockerList = t.incomingDependencies
        .filter((d) => d.dependencyType === 'BLOCKS' && d.sourceTask.projectId === t.projectId)
        .map((d) => d.sourceTask.title)
        .join(', ');

      const blocksDesc = blockerList ? `\nBlocked by: ${blockerList}` : '';
      const dueDesc = t.dueDate ? `\nDue: ${t.dueDate.toISOString().slice(0, 10)}` : '';
      const content = `Task [${t.status} - ${t.priority}]: ${t.title}\nDescription: ${t.description ?? 'None'}${dueDesc}${blocksDesc}`;

      out.push({
        id: t.id,
        type: 'task',
        title: t.title,
        content,
        tokenCount: this.estimateTokens(content),
        provenance: {
          entityType: 'task',
          entityId: t.id,
          projectId: t.projectId,
          title: t.title,
          updatedAt: t.updatedAt.toISOString(),
        },
      });
    }
  }

  private async retrieveMeetingsAndIntelligence(
    tenantId: string,
    targetProjectIds: string[] | undefined,
    out: ContextItem[],
  ): Promise<void> {
    const meetings = await this.prisma.meeting.findMany({
      where: {
        tenantId,
        deletedAt: null,
        OR: [{ projectId: null }, { project: { tenantId, deletedAt: null } }],
        ...(targetProjectIds ? { projectId: { in: targetProjectIds } } : {}),
      },
      include: {
        decisions: { where: { tenantId } },
        actionItems: { where: { tenantId } },
        risks: { where: { tenantId } },
      },
      take: 10,
      orderBy: { createdAt: 'desc' },
    });

    for (const m of meetings) {
      const decStr = m.decisions.map((d) => `- Decision: ${d.title}`).join('\n');
      const actStr = m.actionItems
        .map((a) => `- Action: ${a.title} (Owner: ${a.ownerName ?? 'Unassigned'})`)
        .join('\n');
      const riskStr = m.risks.map((r) => `- Risk [${r.severity}]: ${r.title}`).join('\n');

      const content = `Meeting: ${m.title} (${m.status})\nDescription: ${m.description ?? ''}\n${decStr}\n${actStr}\n${riskStr}`;

      out.push({
        id: m.id,
        type: 'meeting',
        title: m.title,
        content,
        tokenCount: this.estimateTokens(content),
        provenance: {
          entityType: 'meeting',
          entityId: m.id,
          projectId: m.projectId ?? undefined,
          title: m.title,
          updatedAt: m.createdAt.toISOString(),
        },
      });
    }
  }

  private async retrieveDocuments(
    tenantId: string,
    targetProjectIds: string[] | undefined,
    out: ContextItem[],
  ): Promise<void> {
    const chunks = await this.prisma.documentChunk.findMany({
      where: {
        tenantId,
        document: {
          tenantId,
          deletedAt: null,
          status: 'PROCESSED',
          project: { tenantId, deletedAt: null },
          ...(targetProjectIds ? { projectId: { in: targetProjectIds } } : {}),
        },
      },
      include: {
        document: true,
      },
      take: 15,
      orderBy: { createdAt: 'desc' },
    });

    for (const ch of chunks) {
      const content = `Document [${ch.document.name}]: ${ch.content}`;
      out.push({
        id: ch.id,
        type: 'document',
        title: ch.document.name,
        content,
        tokenCount: ch.tokenCount || this.estimateTokens(content),
        provenance: {
          entityType: 'document',
          entityId: ch.documentId,
          projectId: ch.document.projectId,
          title: ch.document.name,
          updatedAt: ch.createdAt.toISOString(),
        },
      });
    }
  }

  private async retrieveComments(
    tenantId: string,
    targetProjectIds: string[] | undefined,
    role: RoleCode,
    out: ContextItem[],
  ): Promise<void> {
    const project = {
      tenantId,
      deletedAt: null,
      ...(targetProjectIds ? { id: { in: targetProjectIds } } : {}),
    };
    const [projectTasks, projects] = await Promise.all([
      roleHasPermission(role, 'task.read')
        ? this.prisma.task.findMany({
            where: { tenantId, deletedAt: null, project },
            select: { id: true, title: true, projectId: true },
            take: 100,
            orderBy: { updatedAt: 'desc' },
          })
        : [],
      roleHasPermission(role, 'project.read')
        ? this.prisma.project.findMany({
            where: project,
            select: { id: true },
            take: 100,
            orderBy: { updatedAt: 'desc' },
          })
        : [],
    ]);
    const taskMap = new Map(projectTasks.map((t) => [t.id, t]));

    const comments = await this.prisma.comment.findMany({
      where: {
        tenantId,
        deletedAt: null,
        OR: [
          { entityType: 'TASK', entityId: { in: projectTasks.map((t) => t.id) } },
          { entityType: 'PROJECT', entityId: { in: projects.map((p) => p.id) } },
        ],
      },
      take: 20,
      orderBy: { createdAt: 'desc' },
    });

    for (const c of comments) {
      const task = taskMap.get(c.entityId);
      const title = task ? `Comment on "${task.title}"` : `Discussion comment`;
      const content = `${title}: ${c.content}`;
      out.push({
        id: c.id,
        type: 'comment',
        title,
        content,
        tokenCount: this.estimateTokens(content),
        provenance: {
          entityType: 'comment',
          entityId: c.id,
          projectId: task?.projectId ?? (c.entityType === 'PROJECT' ? c.entityId : undefined),
          url: task
            ? `/projects/${task.projectId}/board?task=${task.id}`
            : c.entityType === 'PROJECT'
              ? `/projects/${c.entityId}/activity`
              : undefined,
          title,
          updatedAt: c.updatedAt.toISOString(),
        },
      });
    }
  }

  private async retrieveGitHubActivity(tenantId: string, out: ContextItem[]): Promise<void> {
    const deliveries = await this.prisma.integrationWebhookDelivery.findMany({
      where: {
        tenantId,
        provider: 'GITHUB',
      },
      take: 10,
      orderBy: { receivedAt: 'desc' },
    });

    for (const d of deliveries) {
      const content = `GitHub Event [${d.eventType}]: Delivery ${d.deliveryId} (${d.status})`;
      out.push({
        id: d.id,
        type: 'github_activity',
        title: `GitHub ${d.eventType}`,
        content,
        tokenCount: this.estimateTokens(content),
        provenance: {
          entityType: 'github_activity',
          entityId: d.id,
          title: `GitHub ${d.eventType}`,
          updatedAt: d.receivedAt.toISOString(),
        },
      });
    }
  }

  private async retrieveCalendarActivity(tenantId: string, out: ContextItem[]): Promise<void> {
    const calendarEvents = await this.prisma.calendarEvent.findMany({
      where: {
        tenantId,
      },
      take: 10,
      orderBy: { startTime: 'asc' },
    });

    for (const ce of calendarEvents) {
      const content = `Calendar Event: ${ce.title} (${ce.status})\nTime: ${ce.startTime.toISOString()} to ${ce.endTime.toISOString()}\nLocation: ${ce.location ?? 'Online'}`;
      out.push({
        id: ce.id,
        type: 'calendar_activity',
        title: ce.title,
        content,
        tokenCount: this.estimateTokens(content),
        provenance: {
          entityType: 'calendar_activity',
          entityId: ce.id,
          title: ce.title,
          updatedAt: ce.updatedAt.toISOString(),
        },
      });
    }
  }

  private scoreAndFilterRelevance(items: ContextItem[], query?: string): ContextItem[] {
    if (!query || query.trim().length === 0) {
      return items.map((i) => ({ ...i, score: 0.5 }));
    }

    const queryTokens = query
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 2);

    return items
      .map((item) => {
        const text = `${item.title} ${item.content}`.toLowerCase();
        let matches = 0;
        for (const token of queryTokens) {
          if (text.includes(token)) {
            matches++;
          }
        }

        const matchRatio = queryTokens.length > 0 ? matches / queryTokens.length : 0.5;
        // Prioritize items with keywords or critical importance
        const importanceBonus =
          item.content.includes('URGENT') || item.content.includes('CRITICAL') ? 0.3 : 0.0;
        const score = Math.min(1.0, matchRatio + importanceBonus);

        return { ...item, score: Number(score.toFixed(3)) };
      })
      .filter((item) => (item.score ?? 0) >= 0.1);
  }

  private deduplicateItems(items: ContextItem[]): ContextItem[] {
    const seen = new Set<string>();
    const deduplicated: ContextItem[] = [];

    for (const item of items) {
      const key = `${item.type}:${item.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(item);
      }
    }

    return deduplicated;
  }

  private estimateTokens(text: string): number {
    return Math.max(1, Math.ceil(text.length / 4));
  }
}
