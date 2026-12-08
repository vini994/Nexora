import { Injectable } from '@nestjs/common';
import {
  roleHasPermission,
  type ActorContext,
  type DashboardHealth,
  type DashboardTask,
  type TaskCounts,
  type TenantContext,
} from '@nexora/contracts';
import { Prisma, PrismaService } from '@nexora/database';
import { ActivityService } from '../activity/activity.service';
import { visibleNotification } from '../notifications/notification-visibility';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import { DashboardAgentService } from './dashboard-agent.service';
import type {
  DashboardGraphQuery,
  DashboardPageQuery,
  DashboardProjectQuery,
  DashboardTaskQuery,
} from './dashboard.dto';
import { canSeeAllProjects, dashboardProjectScope } from './dashboard-scope';
import { readPage, nullableIso, sortDirection } from '../../read-pagination';

const terminal = ['DONE', 'CANCELLED'] as const;
const preview = 10;
const taskColumns = {
  id: true,
  projectId: true,
  title: true,
  status: true,
  priority: true,
  version: true,
  dueDate: true,
  assigneeId: true,
  parentTaskId: true,
  isMilestone: true,
} satisfies Prisma.TaskSelect;
const projectColumns = {
  id: true,
  name: true,
  slug: true,
  status: true,
  version: true,
  updatedAt: true,
} satisfies Prisma.ProjectSelect;
const meetingColumns = {
  id: true,
  projectId: true,
  title: true,
  scheduledAt: true,
  durationSeconds: true,
  status: true,
} satisfies Prisma.MeetingSelect;
const severity = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
function mapTask({
  dueDate,
  ...task
}: Prisma.TaskGetPayload<{ select: typeof taskColumns }>): DashboardTask {
  return { ...task, dueAt: nullableIso(dueDate) };
}
function mapHealth(row: {
  overallSeverity: string;
  overallScore: number;
  analyzedAt: Date;
}): DashboardHealth | null {
  const value = severity.find((item) => item === row.overallSeverity);
  return value
    ? { severity: value, score: row.overallScore, analyzedAt: row.analyzedAt.toISOString() }
    : null;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly db: PrismaService,
    private readonly projectAuth: ProjectAuthorizationService,
    private readonly activity: ActivityService,
    private readonly agents: DashboardAgentService,
  ) {}

  async tenant(actor: ActorContext, tenant: TenantContext, query: DashboardProjectQuery) {
    const now = new Date();
    const project = dashboardProjectScope(actor, tenant);
    const task = { tenantId: tenant.tenantId, project, deletedAt: null, isMilestone: false };
    const [projects, taskCounts, overdue, highRisk, meetings, activity, approvalCount] =
      await Promise.all([
        this.projects(actor, tenant, query, now),
        this.counts(this.db, task, now),
        this.db.task.findMany({
          where: { ...task, status: { notIn: [...terminal] }, dueDate: { lt: now } },
          select: taskColumns,
          orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
          take: preview,
        }),
        roleHasPermission(tenant.role, 'ai.risk_analysis')
          ? this.highRisk(actor, tenant)
          : Promise.resolve(null),
        this.meetings(actor, tenant, now),
        roleHasPermission(tenant.role, 'activity.read')
          ? this.activity.list(actor, tenant, { limit: preview })
          : Promise.resolve({ items: [] }),
        roleHasPermission(tenant.role, 'agent.approve')
          ? this.agents.approvalCount(actor, tenant, now)
          : Promise.resolve(null),
      ]);
    return {
      generatedAt: now.toISOString(),
      projects,
      taskCounts,
      overdue: overdue.map(mapTask),
      highRisk,
      meetings,
      activity: activity.items.map(
        ({ id, actorType, actorId, action, entityType, entityId, createdAt }) => ({
          id,
          actorType,
          actorId,
          action,
          entityType,
          entityId,
          createdAt: createdAt.toISOString(),
        }),
      ),
      pendingApprovalCount: approvalCount,
    };
  }

  async projects(
    actor: ActorContext,
    tenant: TenantContext,
    query: DashboardProjectQuery,
    now = new Date(),
  ) {
    const where: Prisma.ProjectWhereInput = {
      ...dashboardProjectScope(actor, tenant),
      ...(query.status ? { status: query.status } : {}),
      ...(query.q?.trim() ? { name: { contains: query.q.trim(), mode: 'insensitive' } } : {}),
    };
    return this.db.$transaction(
      async (tx) => {
        const direction = sortDirection(query);
        const page = await readPage(
          query,
          (id) => tx.project.findFirst({ where: { ...where, id }, select: { id: true } }),
          (paging) =>
            tx.project.findMany({
              where,
              select: {
                ...projectColumns,
                ...(roleHasPermission(tenant.role, 'ai.risk_analysis')
                  ? {
                      riskAnalyses: {
                        where: { tenantId: tenant.tenantId },
                        orderBy: [{ analyzedAt: 'desc' }, { id: 'desc' }],
                        take: 1,
                        select: { overallSeverity: true, overallScore: true, analyzedAt: true },
                      },
                    }
                  : {}),
              },
              orderBy: [{ createdAt: direction }, { id: direction }],
              ...paging,
            }),
        );
        const pageTask = {
          tenantId: tenant.tenantId,
          projectId: { in: page.items.map((row) => row.id) },
          deletedAt: null,
          isMilestone: false,
        };
        const [totals, overdue] = await Promise.all([
          tx.task.groupBy({ by: ['projectId', 'status'], where: pageTask, _count: { _all: true } }),
          tx.task.groupBy({
            by: ['projectId'],
            where: { ...pageTask, status: { notIn: [...terminal] }, dueDate: { lt: now } },
            _count: { _all: true },
          }),
        ]);
        return {
          nextCursor: page.nextCursor,
          items: page.items.map(({ updatedAt, riskAnalyses, ...row }) => ({
            ...row,
            updatedAt: updatedAt.toISOString(),
            health: riskAnalyses?.[0] ? mapHealth(riskAnalyses[0]) : null,
            tasks: this.mapCounts(
              totals.filter((item) => item.projectId === row.id),
              overdue.find((item) => item.projectId === row.id)?._count._all ?? 0,
            ),
          })),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async project(actor: ActorContext, tenant: TenantContext, projectId: string) {
    const now = new Date();
    return this.db.$transaction(
      async (tx) => {
        const project = await this.projectAuth.assertProjectAccess(
          actor,
          tenant,
          projectId,
          ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'],
          {},
          tx,
        );
        const scope = { tenantId: tenant.tenantId, projectId, deletedAt: null };
        const task = { ...scope, isMilestone: false };
        const canRisk = roleHasPermission(tenant.role, 'ai.risk_analysis');
        const canReadIntelligence =
          roleHasPermission(tenant.role, 'comment.read') &&
          roleHasPermission(tenant.role, 'meeting.read') &&
          roleHasPermission(tenant.role, 'document.read');
        const [counts, workload, milestones, nodes, edges, health, intelligence, insights] =
          await Promise.all([
            this.counts(tx, task, now),
            tx.task.groupBy({
              by: ['assigneeId'],
              where: { ...task, status: { notIn: [...terminal] } },
              _count: { _all: true },
              _sum: { estimatedHours: true },
              orderBy: [{ _count: { id: 'desc' } }, { assigneeId: 'asc' }],
              take: 50,
            }),
            tx.task.findMany({
              where: { ...scope, isMilestone: true },
              select: taskColumns,
              take: 51,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            }),
            this.graphNodes(tx, scope, { limit: 25, sort: 'newest' }),
            this.graphEdges(tx, scope, { limit: 25, sort: 'newest' }),
            canRisk
              ? tx.projectRiskAnalysis.findMany({
                  where: { tenantId: tenant.tenantId, projectId },
                  select: { overallSeverity: true, overallScore: true, analyzedAt: true },
                  take: 20,
                  orderBy: [{ analyzedAt: 'desc' }, { id: 'desc' }],
                })
              : Promise.resolve(null),
            canReadIntelligence
              ? tx.workspaceIntelligence.findFirst({
                  where: { tenantId: tenant.tenantId, projectId },
                  select: { revision: true, applied: true, updatedAt: true },
                })
              : Promise.resolve(null),
            canReadIntelligence
              ? tx.workspaceInsight.findMany({
                  where: {
                    tenantId: tenant.tenantId,
                    projectId,
                    present: true,
                    status: { in: ['OPEN', 'ACKNOWLEDGED', 'CONFIRMED'] },
                  },
                  select: { id: true, kind: true, status: true, revision: true, updatedAt: true },
                  take: preview,
                  orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
                })
              : Promise.resolve([]),
          ]);
        const actionable = counts.total - counts.cancelled;
        return {
          generatedAt: now.toISOString(),
          project: {
            id: project.id,
            name: project.name,
            slug: project.slug,
            status: project.status,
            version: project.version,
            updatedAt: project.updatedAt.toISOString(),
          },
          completion: {
            ...counts,
            percent: actionable ? Math.round((counts.done / actionable) * 100) : 0,
          },
          workload: workload.map((row) => ({
            assigneeId: row.assigneeId,
            openTasks: row._count._all,
            estimatedHours: row._sum.estimatedHours,
          })),
          milestones: {
            items: milestones.slice(0, 50).map(mapTask),
            truncated: milestones.length > 50,
          },
          graph: { nodes, edges },
          healthHistory:
            health?.flatMap((row) => {
              const report = mapHealth(row);
              return report ? [report] : [];
            }) ?? null,
          intelligence: intelligence
            ? {
                revision: intelligence.revision,
                appliedRevision: intelligence.applied,
                stale: intelligence.applied !== intelligence.revision,
                updatedAt: intelligence.updatedAt.toISOString(),
                insights: insights
                  .filter(
                    (insight) =>
                      intelligence.applied === intelligence.revision &&
                      insight.revision === intelligence.applied,
                  )
                  .map(({ updatedAt, ...insight }) => ({
                    ...insight,
                    updatedAt: updatedAt.toISOString(),
                  })),
              }
            : null,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async graph(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    query: DashboardGraphQuery,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await this.projectAuth.assertProjectAccess(
          actor,
          tenant,
          projectId,
          ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'],
          {},
          tx,
        );
        const scope = { tenantId: tenant.tenantId, projectId, deletedAt: null };
        return query.kind === 'nodes'
          ? { kind: 'nodes' as const, ...(await this.graphNodes(tx, scope, query)) }
          : { kind: 'edges' as const, ...(await this.graphEdges(tx, scope, query)) };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async work(actor: ActorContext, tenant: TenantContext, query: DashboardTaskQuery) {
    const now = new Date();
    const scope = this.taskOwnerScope(actor, tenant);
    const [tasks, deadlines, meetings, notifications, unreadMention] = await Promise.all([
      this.assigned(actor, tenant, query),
      this.db.task.findMany({
        where: { ...scope, status: { notIn: [...terminal] }, dueDate: { not: null } },
        select: taskColumns,
        take: preview,
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      }),
      this.meetings(actor, tenant, now, true),
      this.notifications(actor, tenant),
      this.notifications(actor, tenant, true),
    ]);
    return {
      generatedAt: now.toISOString(),
      tasks,
      deadlines: deadlines.map(mapTask),
      meetings,
      notifications,
      mentions: unreadMention,
    };
  }

  async assigned(actor: ActorContext, tenant: TenantContext, query: DashboardTaskQuery) {
    const where: Prisma.TaskWhereInput = {
      ...this.taskOwnerScope(actor, tenant),
      ...(query.status ? { status: query.status } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.q?.trim() ? { title: { contains: query.q.trim(), mode: 'insensitive' } } : {}),
    };
    return this.db.$transaction(
      async (tx) => {
        const direction = sortDirection(query);
        const page = await readPage(
          query,
          (id) => tx.task.findFirst({ where: { ...where, id }, select: { id: true } }),
          (paging) =>
            tx.task.findMany({
              where,
              select: taskColumns,
              orderBy: [{ createdAt: direction }, { id: direction }],
              ...paging,
            }),
        );
        return { ...page, items: page.items.map(mapTask) };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  private taskOwnerScope(actor: ActorContext, tenant: TenantContext) {
    return {
      tenantId: tenant.tenantId,
      assigneeId: actor.userId,
      project: dashboardProjectScope(actor, tenant),
      deletedAt: null,
      isMilestone: false,
    };
  }

  private async meetings(actor: ActorContext, tenant: TenantContext, now: Date, own = false) {
    if (!roleHasPermission(tenant.role, 'meeting.read')) return [];
    const rows = await this.db.meeting.findMany({
      where: {
        tenantId: tenant.tenantId,
        deletedAt: null,
        scheduledAt: { gte: now },
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        OR: [{ projectId: null }, { project: dashboardProjectScope(actor, tenant) }],
        ...(own
          ? {
              AND: [
                {
                  OR: [
                    { createdBy: actor.userId },
                    { actionItems: { some: { tenantId: tenant.tenantId, ownerId: actor.userId } } },
                  ],
                },
              ],
            }
          : {}),
      },
      select: meetingColumns,
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take: preview,
    });
    return rows.map(({ scheduledAt, ...meeting }) => ({
      ...meeting,
      scheduledAt: nullableIso(scheduledAt),
    }));
  }

  private async notifications(actor: ActorContext, tenant: TenantContext, mentions = false) {
    const { tenantId } = tenant;
    const rows = await this.db.notification.findMany({
      where: {
        tenantId,
        userId: actor.userId,
        readAt: null,
        inApp: true,
        AND: [
          visibleNotification(tenantId, actor.userId),
          {
            OR: [
              { projectId: { not: null } },
              { entityType: 'TASK' },
              { entityType: 'COMMENT', type: 'MENTION' },
              { entityType: 'BILLING', type: 'BILLING_UPDATE' },
            ],
          },
        ],
        ...(mentions ? { type: 'MENTION' } : {}),
      },
      select: {
        id: true,
        projectId: true,
        type: true,
        title: true,
        body: true,
        entityType: true,
        entityId: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    const ids = rows
      .filter((row) => row.entityType === 'TASK' && /^[\da-f-]{36}$/i.test(row.entityId))
      .map((row) => row.entityId)
      .filter((id) => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id));
    const tasks = ids.length
      ? await this.db.task.findMany({
          where: {
            tenantId,
            id: { in: ids },
            project: dashboardProjectScope(actor, tenant),
            deletedAt: null,
          },
          select: { id: true, projectId: true },
        })
      : [];
    const taskProjects = new Map(tasks.map((task) => [task.id, task.projectId]));
    return rows
      .flatMap((row) => {
        const projectId =
          row.entityType === 'TASK' ? taskProjects.get(row.entityId) : row.projectId;
        if (
          row.entityType === 'TASK' &&
          (!projectId || (row.projectId && row.projectId !== projectId))
        )
          return [];
        return [{ ...row, projectId: projectId ?? null, createdAt: row.createdAt.toISOString() }];
      })
      .slice(0, preview);
  }

  private async highRisk(actor: ActorContext, tenant: TenantContext) {
    const rows = await this.db.$queryRaw<
      Array<{
        id: string;
        name: string;
        overallSeverity: string;
        overallScore: number;
        analyzedAt: Date;
      }>
    >`
      SELECT p.id, p.name, r.overall_severity AS "overallSeverity", r.overall_score AS "overallScore", r.analyzed_at AS "analyzedAt"
      FROM projects p
      JOIN LATERAL (SELECT overall_severity, overall_score, analyzed_at FROM project_risk_analyses
        WHERE tenant_id=p.tenant_id AND project_id=p.id ORDER BY analyzed_at DESC,id DESC LIMIT 1) r ON TRUE
      WHERE p.tenant_id=${tenant.tenantId}::uuid AND p.deleted_at IS NULL AND r.overall_severity IN ('HIGH','CRITICAL')
      ${canSeeAllProjects(tenant) ? Prisma.empty : Prisma.sql`AND EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.user_id=${actor.userId}::uuid)`}
      ORDER BY r.overall_score DESC, p.id LIMIT ${preview}`;
    return rows.map((row) => ({ id: row.id, name: row.name, health: mapHealth(row) }));
  }

  private async counts(db: Prisma.TransactionClient, where: Prisma.TaskWhereInput, now: Date) {
    const [grouped, overdue] = await Promise.all([
      db.task.groupBy({ by: ['status'], where, _count: { _all: true } }),
      db.task.count({
        where: { ...where, status: { notIn: [...terminal] }, dueDate: { lt: now } },
      }),
    ]);
    return this.mapCounts(grouped, overdue);
  }

  private mapCounts(
    groups: { status: string; _count: { _all: number } }[],
    overdue: number,
  ): TaskCounts {
    const byStatus = new Map(groups.map((group) => [group.status, group._count._all]));
    return {
      total: groups.reduce((sum, row) => sum + row._count._all, 0),
      overdue,
      done: byStatus.get('DONE') ?? 0,
      cancelled: byStatus.get('CANCELLED') ?? 0,
      blocked: byStatus.get('BLOCKED') ?? 0,
    };
  }

  private async graphNodes(
    db: Prisma.TransactionClient,
    scope: { tenantId: string; projectId: string; deletedAt: null },
    query: DashboardPageQuery,
  ) {
    const direction = sortDirection(query);
    const page = await readPage(
      query,
      (id) => db.task.findFirst({ where: { ...scope, id }, select: { id: true } }),
      (paging) =>
        db.task.findMany({
          where: scope,
          select: taskColumns,
          orderBy: [{ createdAt: direction }, { id: direction }],
          ...paging,
        }),
    );
    return { ...page, items: page.items.map(mapTask) };
  }

  private graphEdges(
    db: Prisma.TransactionClient,
    scope: { tenantId: string; projectId: string; deletedAt: null },
    query: DashboardPageQuery,
  ) {
    const where = { tenantId: scope.tenantId, sourceTask: scope, targetTask: scope };
    const direction = sortDirection(query);
    return readPage(
      query,
      (id) => db.taskDependency.findFirst({ where: { ...where, id }, select: { id: true } }),
      (paging) =>
        db.taskDependency.findMany({
          where,
          select: { id: true, sourceTaskId: true, targetTaskId: true, dependencyType: true },
          orderBy: [{ createdAt: direction }, { id: direction }],
          ...paging,
        }),
    );
  }
}
