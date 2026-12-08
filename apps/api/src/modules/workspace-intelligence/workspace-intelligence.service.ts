import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ActorContext, TenantContext, WorkspaceImpact } from '@nexora/contracts';
import {
  BackgroundJobsService,
  EntitlementService,
  PrismaService,
  type Prisma,
  type WorkspaceInsightStatus,
} from '@nexora/database';
import { ApprovalService, computeInputHash } from '../agents/approval.service';
import { PolicyEngine } from '../agents/policy.engine';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';

const view = ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const;
const write = ['OWNER', 'EDITOR'] as const;

@Injectable()
export class WorkspaceIntelligenceService {
  constructor(
    private readonly db: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly auth: ProjectAuthorizationService,
    private readonly jobs: BackgroundJobsService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalService,
    private readonly policy: PolicyEngine,
  ) {}

  async read(actor: ActorContext, tenant: TenantContext, projectId: string) {
    await this.auth.assertProjectAccess(actor, tenant, projectId, view);
    const scope = { tenantId: tenant.tenantId, projectId };
    const state = await this.db.workspaceIntelligence.findFirst({ where: scope });
    const stale = Boolean(!state?.snapshot || state.applied !== state.revision);
    const insights = stale
      ? []
      : await this.db.workspaceInsight.findMany({
          where: { ...scope, present: true, revision: state!.applied },
          orderBy: { updatedAt: 'desc' },
          take: 100,
        });
    const published = await this.db.workspaceIntelligence.findFirst({
      where: { ...scope, revision: state?.revision },
    });
    if (!published || published.applied !== published.revision)
      return { projectId, stale: true, snapshot: null, insights: [] };
    return {
      projectId,
      revision: state?.revision ?? 0,
      stale,
      snapshot: stale ? null : state!.snapshot,
      insights: insights.map((item) => ({ ...item, recommendations: this.recommend(item) })),
    };
  }

  async impact(actor: ActorContext, tenant: TenantContext, projectId: string, taskId: string) {
    const result = await this.read(actor, tenant, projectId);
    const task = await this.db.task.findFirst({
      where: { id: taskId, tenantId: tenant.tenantId, projectId, deletedAt: null },
      select: { id: true },
    });
    if (!task) throw new NotFoundException('Project task not found');
    const snapshot = result.snapshot as { impacts?: WorkspaceImpact[] } | null;
    return {
      taskId,
      stale: result.stale,
      impact: snapshot?.impacts?.find((item) => item.taskId === taskId) ?? null,
    };
  }

  async review(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    id: string,
    status: WorkspaceInsightStatus,
    feedback?: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const insight = await this.findCurrent(tx, actor, tenant, projectId, id);
      if (status === 'CONFIRMED' && insight.kind !== 'DUPLICATE_WORK')
        throw new BadRequestException('Only duplicate suggestions can be confirmed');
      const result = await tx.workspaceInsight.update({ where: { id }, data: { status } });
      await this.audit.record(
        {
          tenantId: tenant.tenantId,
          actorUserId: actor.userId,
          action: 'workspace_insight.reviewed',
          targetType: 'workspace_insight',
          targetId: id,
          metadata: { projectId, from: insight.status, to: status, feedback },
        },
        tx,
      );
      return result;
    });
  }

  async mitigation(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    id: string,
    patch: {
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      dueDate?: string;
      assigneeId?: string | null;
    },
  ) {
    return this.db.$transaction(async (tx) => {
      const insight = await this.findCurrent(tx, actor, tenant, projectId, id);
      if (['DISMISSED', 'RESOLVED'].includes(insight.status))
        throw new ConflictException('The insight is closed');
      const { taskId, taskVersion } = insight.details as { taskId?: string; taskVersion?: number };
      if (!taskId || !taskVersion)
        throw new BadRequestException('No eligible task is attached to this insight');
      const task = await tx.task.findFirst({
        where: { id: taskId, tenantId: tenant.tenantId, projectId, deletedAt: null },
      });
      if (task?.version !== taskVersion) throw new ConflictException('Task changed after analysis');
      const proposed = {
        taskId,
        expectedVersion: taskVersion,
        ...(patch.priority === undefined ? {} : { priority: patch.priority }),
        ...(patch.dueDate === undefined ? {} : { dueDate: patch.dueDate }),
        ...(patch.assigneeId === undefined ? {} : { assigneeId: patch.assigneeId }),
      };
      const vetted = await this.policy.evaluateAction('update_task', proposed, actor, tenant, tx);
      const fingerprint = computeInputHash(vetted.validatedInput);
      const existing = await tx.agentApproval.findFirst({
        where: {
          tenantId: tenant.tenantId,
          inputHash: fingerprint,
          agentRun: { projectId, projectRestricted: true, userId: actor.userId },
          status: { in: ['PENDING', 'APPROVED'] },
          expiresAt: { gt: new Date() },
        },
      });
      if (existing)
        return { runId: existing.agentRunId, approvalId: existing.id, status: existing.status };
      const createdAt = await this.entitlements.reserveResource(
        tx,
        tenant.tenantId,
        'agentRuns',
        1n,
        'AGENTS',
      );
      const run = await tx.agentRun.create({
        data: {
          createdAt,
          tenantId: tenant.tenantId,
          userId: actor.userId,
          projectId,
          projectRestricted: true,
          title: 'Workspace insight mitigation',
          prompt: 'Review a proposed task change',
          status: 'WAITING_FOR_APPROVAL',
          totalSteps: 1,
        },
      });
      const action = await tx.agentAction.create({
        data: {
          tenantId: tenant.tenantId,
          agentRunId: run.id,
          stepIndex: 0,
          toolName: 'update_task',
          input: vetted.validatedInput as Prisma.InputJsonObject,
          status: 'WAITING_APPROVAL',
          requiresApproval: true,
          riskLevel: 'HIGH',
          idempotencyKey: fingerprint,
        },
      });
      const approval = await this.approvals.createApproval(
        {
          tenantId: tenant.tenantId,
          agentRunId: run.id,
          actionId: action.id,
          toolName: 'update_task',
          input: vetted.validatedInput,
          riskLevel: 'HIGH',
          actor,
          projectRestricted: true,
        },
        tx,
      );
      await this.audit.record(
        {
          tenantId: tenant.tenantId,
          actorUserId: actor.userId,
          action: 'workspace_insight.mitigation_requested',
          targetType: 'workspace_insight',
          targetId: id,
          metadata: { projectId, approvalId: approval.id, taskId },
        },
        tx,
      );
      return { runId: run.id, approvalId: approval.id, status: approval.status };
    });
  }

  async bind(actor: ActorContext, tenant: TenantContext, projectId: string, integrationId: string) {
    const tenantId = tenant.tenantId;
    return this.db.$transaction(async (tx) => {
      await this.auth.assertProjectAccess(actor, tenant, projectId, ['OWNER'], {}, tx);
      await tx.$queryRaw`SELECT id FROM integrations WHERE id=${integrationId}::uuid AND tenant_id=${tenantId}::uuid FOR UPDATE`;
      const integration = await tx.integration.findFirst({
        where: { id: integrationId, tenantId, status: 'CONNECTED' },
      });
      if (!integration) throw new NotFoundException('Connected integration not found');
      const metadata = (integration.metadata ?? {}) as Prisma.InputJsonObject & {
        intelligenceProjectId?: string;
      };
      if (metadata.intelligenceProjectId === projectId) return { projectId, integrationId };
      if (metadata.intelligenceProjectId) {
        await this.auth.assertProjectAccess(
          actor,
          tenant,
          metadata.intelligenceProjectId,
          ['OWNER'],
          {},
          tx,
        );
        await tx.workspaceIntelligence.updateMany({
          where: { tenantId, projectId: metadata.intelligenceProjectId },
          data: { revision: { increment: 1 } },
        });
        await tx.workspaceSignal.deleteMany({
          where: {
            tenantId,
            projectId: metadata.intelligenceProjectId,
            entityType: { in: ['GITHUB', 'CALENDAR'] },
          },
        });
      }
      await tx.integration.update({
        where: { id: integrationId },
        data: {
          metadata: {
            ...metadata,
            intelligenceProjectId: projectId,
            intelligenceLinkedAt: new Date().toISOString(),
          },
        },
      });
      await this.jobs.enqueue(tx, {
        tenantId,
        kind: 'WORKSPACE_INTELLIGENCE',
        key: `${projectId}:bind:${integration.updatedAt.getTime()}`,
        payload: { projectId },
      });
      await this.audit.record(
        {
          tenantId,
          actorUserId: actor.userId,
          action: 'workspace_intelligence.integration_linked',
          targetType: 'project',
          targetId: projectId,
          metadata: { integrationId },
        },
        tx,
      );
      return { projectId, integrationId };
    });
  }

  private async findCurrent(
    tx: Prisma.TransactionClient,
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    id: string,
  ) {
    await this.auth.assertProjectAccess(actor, tenant, projectId, write, {}, tx);
    const scope = { tenantId: tenant.tenantId, projectId };
    await tx.$queryRaw`SELECT project_id FROM workspace_intelligence WHERE project_id=${projectId}::uuid AND tenant_id=${scope.tenantId}::uuid FOR UPDATE`;
    const state = await tx.workspaceIntelligence.findFirst({ where: scope });
    const insight = await tx.workspaceInsight.findFirst({ where: { id, ...scope } });
    if (!insight) throw new NotFoundException('Insight not found');
    if (
      !state ||
      state.applied !== state.revision ||
      !insight.present ||
      insight.revision !== state.applied
    )
      throw new ConflictException('Intelligence is stale. Wait for recomputation.');
    return insight;
  }

  private recommend(item: { kind: string; details: Prisma.JsonValue }) {
    const { taskId } = item.details as { taskId?: string };
    switch (item.kind) {
      case 'MISSING_OWNER':
        return [{ type: 'REASSIGN', taskId, reason: 'Select an active project participant' }];
      case 'OVERDUE':
        return [
          { type: 'ADJUST_DEADLINE', taskId, reason: 'Agree a revised deadline with the owner' },
        ];
      case 'DEPENDENCY_BOTTLENECK':
      case 'RELEASE_RISK':
        return [
          { type: 'CHANGE_PRIORITY', taskId, suggestedPriority: 'HIGH' },
          {
            type: 'MITIGATION_PLAN',
            taskId,
            steps: [
              'Confirm the reported blocker',
              'Review the critical path',
              'Agree on a revised delivery plan',
            ],
          },
        ];
      default:
        return [];
    }
  }
}
