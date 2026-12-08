import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ProjectExecutionPlanSchema,
  SubmitProductBriefSchema,
  roleHasPermission,
  type ProductBrief,
  type ProjectExecutionPlan,
  type TenantContext,
  type PermissionCode,
} from '@nexora/contracts';
import {
  BackgroundJobsService,
  EntitlementService,
  OutboxService,
  PrismaService,
  type Prisma,
  type ProjectPlan,
  type ProjectPlanVersion,
} from '@nexora/database';
import { computeInputHash, hasApprovalPermission } from '../agents/approval.service';
import { PolicyEngine } from '../agents/policy.engine';
import { AuditService } from '../audit/audit.service';
import { ProjectsService } from '../projects/projects.service';
import { SearchService } from '../search/search.service';
import { TasksService } from '../tasks/tasks.service';
import { analyzePlan } from './plan-analysis';
import { PlanningSourceService, type SourceReference } from './planning-source.service';

@Injectable()
export class PlanningService {
  constructor(
    private readonly db: PrismaService,
    private readonly jobs: BackgroundJobsService,
    private readonly entitlements: EntitlementService,
    private readonly sources: PlanningSourceService,
    private readonly audit: AuditService,
    private readonly policy: PolicyEngine,
    private readonly projects: ProjectsService,
    private readonly tasks: TasksService,
    private readonly outbox: OutboxService,
    private readonly search: SearchService,
  ) {}

  async submit(tenantId: string, userId: string, input: ProductBrief) {
    const { actor, tenant } = await this.sources.identity(tenantId, userId);
    this.require(tenant, 'project.create', 'task.create', 'task.update');
    await this.sources.documents(actor, tenant, input);
    return this.db.$transaction(async (tx) => {
      const plan = await tx.projectPlan.create({
        data: { tenantId, requesterId: userId, submission: input },
      });
      return this.queue(tx, plan, userId);
    });
  }

  private async queue(tx: Prisma.TransactionClient, plan: ProjectPlan, userId: string) {
    await this.entitlements.requireFeature(plan.tenantId, 'AI', tx);
    const version = await tx.projectPlanVersion.create({
      data: {
        tenantId: plan.tenantId,
        planId: plan.id,
        version: plan.currentVersion,
        createdBy: userId,
      },
    });
    await this.jobs.enqueue(tx, {
      tenantId: plan.tenantId,
      kind: 'PROJECT_PLAN_GENERATE',
      key: version.id,
      payload: { versionId: version.id },
      maxAttempts: 2,
      timeoutMs: 120000,
    });
    await this.record(tx, plan, userId, 'queued', version.version);
    return { id: plan.id, version: version.version, status: version.status };
  }

  async get(tenantId: string, userId: string, id: string, number?: number) {
    const { plan, actor, tenant } = await this.access(this.db, tenantId, userId, id);
    const version = await this.version(this.db, plan, number ?? plan.currentVersion);
    const history = await this.db.projectPlanVersion.findMany({
      where: { tenantId, planId: id },
      select: { version: true, status: true, createdAt: true, createdBy: true, approvedAt: true },
      orderBy: { version: 'desc' },
      take: 100,
    });
    const job =
      version.status === 'QUEUED'
        ? await this.db.backgroundJob.findUnique({
            where: {
              tenantId_kind_key: { tenantId, kind: 'PROJECT_PLAN_GENERATE', key: version.id },
            },
            select: { status: true, failureCode: true },
          })
        : null;
    const input = SubmitProductBriefSchema.parse(plan.submission);
    const content = version.content ? ProjectExecutionPlanSchema.parse(version.content) : null;
    const evidence = this.evidence(version);
    const preview = content ? this.preview(plan, content) : null;
    const analysis = content ? this.validate(content, evidence, input.deadline) : null;
    const result = {
      id,
      currentVersion: plan.currentVersion,
      version: version.version,
      history,
      status: job?.status === 'FAILED' || job?.status === 'CANCELLED' ? 'FAILED' : version.status,
      failureCode:
        version.failureCode ??
        job?.failureCode ??
        (job?.status === 'CANCELLED' ? 'CANCELLED' : null),
      approval: version.approvedAt
        ? {
            by: version.approvedBy,
            at: version.approvedAt,
            expiresAt: version.expiresAt,
            stale:
              version.version !== plan.currentVersion ||
              !version.expiresAt ||
              version.expiresAt <= new Date(),
          }
        : null,
      appliedVersion: plan.appliedVersion,
      result: plan.result,
      content,
      evidence,
      preview,
      analysis,
    };
    if (!content) return result;
    const similar = await Promise.all(
      content.tasks.map(async (task) => {
        const found = await this.search.search(actor, tenant, {
          query: task.title,
          mode: 'hybrid',
          entityType: 'TASK',
          projectId: input.contextProjectId,
          limit: 3,
          offset: 0,
        });
        return {
          task: task.id,
          matches: found.items.map((item) => ({
            id: item.id,
            title: item.title,
            projectId: item.projectId,
            score: item.score,
          })),
        };
      }),
    );
    return { ...result, similar, suggestedOwners: await this.suggest(tenantId, input, content) };
  }

  private async suggest(tenantId: string, input: ProductBrief, content: ProjectExecutionPlan) {
    const userIds = input.candidates.map((candidate) => candidate.userId);
    if (!userIds.length) return [];
    const [members, assignments] = await Promise.all([
      this.db.membership.findMany({
        where: { tenantId, userId: { in: userIds }, status: 'ACTIVE', user: { status: 'ACTIVE' } },
        select: { userId: true },
      }),
      this.db.task.groupBy({
        by: ['assigneeId'],
        where: {
          tenantId,
          assigneeId: { in: userIds },
          deletedAt: null,
          project: { tenantId, deletedAt: null },
          status: { notIn: ['DONE', 'CANCELLED'] },
        },
        _sum: { estimatedHours: true },
        _count: { estimatedHours: true, _all: true },
      }),
    ]);
    const assigned = new Map(assignments.map((row) => [row.assigneeId, row]));
    const eligible = new Set(members.map((member) => member.userId));
    const available = input.candidates
      .filter((candidate) => eligible.has(candidate.userId))
      .flatMap((candidate) => {
        const load = assigned.get(candidate.userId);
        if (load && load._count._all !== load._count.estimatedHours) return [];
        const assignedHours = Number(load?._sum.estimatedHours ?? 0);
        return [
          { ...candidate, assignedHours, remaining: candidate.capacityHours - assignedHours },
        ];
      });
    return content.tasks.flatMap((task) => {
      const matching = available
        .filter(
          (candidate) =>
            task.skill &&
            candidate.skills.includes(task.skill) &&
            candidate.remaining >= task.effortHours,
        )
        .sort((left, right) => right.remaining - left.remaining);
      const candidate = matching[0];
      if (!candidate || candidate.remaining === matching[1]?.remaining) return [];
      const remainingHours = candidate.remaining;
      candidate.remaining -= task.effortHours;
      return [
        {
          task: task.id,
          userId: candidate.userId,
          skill: task.skill,
          assignedHours: candidate.assignedHours,
          declaredCapacityHours: candidate.capacityHours,
          remainingHours,
        },
      ];
    });
  }

  async compare(tenantId: string, userId: string, id: string, from: number, to: number) {
    const { plan } = await this.access(this.db, tenantId, userId, id);
    const [left, right] = await Promise.all([
      this.version(this.db, plan, from),
      this.version(this.db, plan, to),
    ]);
    const before = this.ready(left),
      after = this.ready(right);
    const old = new Map(before.tasks.map((task) => [task.id, task]));
    const next = new Map(after.tasks.map((task) => [task.id, task]));
    return {
      from,
      to,
      added: after.tasks.filter((task) => !old.has(task.id)),
      removed: before.tasks.filter((task) => !next.has(task.id)),
      changed: after.tasks.flatMap((task) => {
        const previous = old.get(task.id);
        return previous && computeInputHash(previous) !== computeInputHash(task)
          ? [{ before: previous, after: task }]
          : [];
      }),
      sections: Object.keys(after).filter((raw) => {
        const field = raw as keyof ProjectExecutionPlan;
        return (
          field !== 'tasks' &&
          computeInputHash({ value: before[field] }) !== computeInputHash({ value: after[field] })
        );
      }),
    };
  }

  async revise(
    tenantId: string,
    userId: string,
    id: string,
    base: number,
    content?: ProjectExecutionPlan,
  ) {
    return this.db.$transaction(async (tx) => {
      const { plan, tenant } = await this.lock(tx, tenantId, userId, id, true);
      this.require(tenant, 'project.create', 'task.create', 'task.update');
      this.current(plan, base);
      const previous = await this.version(tx, plan, base);
      const updated = await tx.projectPlan.update({
        where: { id },
        data: { currentVersion: { increment: 1 } },
      });
      if (!content) return this.queue(tx, updated, userId);
      this.ready(previous);
      const evidence = this.evidence(previous);
      const analysis = this.validate(
        content,
        evidence,
        SubmitProductBriefSchema.parse(plan.submission).deadline,
      );
      await tx.projectPlanVersion.create({
        data: {
          tenantId,
          planId: id,
          version: updated.currentVersion,
          createdBy: userId,
          status: 'READY',
          content,
          evidence: evidence.map((item) => ({ ...item })),
          analysis,
        },
      });
      await this.record(tx, plan, userId, 'edited', updated.currentVersion);
      return { id, version: updated.currentVersion, status: 'READY' };
    });
  }

  async approve(tenantId: string, userId: string, id: string, number: number) {
    return this.db.$transaction(async (tx) => {
      const { plan, actor, tenant } = await this.lock(tx, tenantId, userId, id);
      if (!hasApprovalPermission(tenant.role))
        throw new ForbiddenException('Approval permission required');
      this.current(plan, number);
      const version = await this.version(tx, plan, number);
      const content = this.ready(version);
      const evidence = this.evidence(version);
      await this.checkSources(tx, plan, actor, tenant, evidence);
      this.checkDeadline(plan, content, evidence);
      if (version.approvedAt && version.expiresAt && version.expiresAt > new Date())
        throw new ConflictException('The current version is already approved');
      const approvedAt = new Date(),
        expiresAt = new Date(approvedAt.getTime() + 3600000);
      const hash = this.hash(plan, version, content);
      await tx.projectPlanVersion.update({
        where: { id: version.id },
        data: { approvedBy: userId, approvedAt, expiresAt, approvalHash: hash },
      });
      await this.record(tx, plan, userId, 'approved', number);
      return { id, version: number, approvedAt, expiresAt };
    });
  }

  async apply(tenantId: string, userId: string, id: string, number: number) {
    return this.db.$transaction(
      async (tx) => {
        const { plan, actor, tenant } = await this.lock(tx, tenantId, userId, id, true);
        this.require(tenant, 'project.create', 'task.create', 'task.update');
        if (plan.appliedVersion === number) return plan.result;
        this.current(plan, number);
        const version = await this.version(tx, plan, number);
        const content = this.ready(version);
        if (
          !version.approvedBy ||
          !version.expiresAt ||
          version.expiresAt <= new Date() ||
          version.approvalHash !== this.hash(plan, version, content)
        )
          throw new ConflictException('A current approval is required');
        const approver = await this.sources.identity(tenantId, version.approvedBy, tx);
        if (!hasApprovalPermission(approver.tenant.role))
          throw new ForbiddenException('Approver permission revoked');
        const evidence = this.evidence(version);
        await this.checkSources(tx, plan, actor, tenant, evidence);
        await this.checkSources(tx, plan, approver.actor, approver.tenant, evidence);
        const analysis = this.checkDeadline(plan, content, evidence);
        const preview = this.preview(plan, content);
        await this.policy.evaluateAction(
          'create_project',
          { name: preview.project.name, description: preview.project.description },
          actor,
          tenant,
          tx,
        );
        const project = await this.projects.create(actor, tenant, preview.project, tx);
        const milestones = new Map<string, string>();
        for (const milestone of preview.milestones) {
          await this.policy.evaluateAction(
            'create_task',
            {
              projectId: project.id,
              title: milestone.title,
              description: milestone.description,
              priority: milestone.priority,
            },
            actor,
            tenant,
            tx,
          );
          const row = await this.tasks.create(
            actor,
            tenant,
            {
              projectId: project.id,
              title: milestone.title,
              description: milestone.description,
              priority: milestone.priority,
              estimatedHours: 0,
            },
            tx,
            { isMilestone: true },
          );
          milestones.set(milestone.key, row.id);
        }

        const created = new Map<string, string>();
        const tasks = new Map(preview.tasks.map((task) => [task.key, task]));
        for (const key of analysis.creationOrder) {
          const task = tasks.get(key)!;
          await this.policy.evaluateAction(
            'create_task',
            {
              projectId: project.id,
              title: task.title,
              description: task.description,
              priority: task.priority,
            },
            actor,
            tenant,
            tx,
          );
          const row = await this.tasks.create(
            actor,
            tenant,
            {
              projectId: project.id,
              title: task.title,
              description: task.description,
              priority: task.priority,
              estimatedHours: task.estimatedHours,
              parentTaskId: task.parentKey
                ? created.get(task.parentKey)!
                : milestones.get(task.milestoneKey)!,
            },
            tx,
          );
          created.set(key, row.id);
        }
        for (const dependency of preview.dependencies) {
          await this.tasks.createDependency(
            actor,
            tenant,
            created.get(dependency.before)!,
            { targetTaskId: created.get(dependency.after)!, dependencyType: 'BLOCKS' },
            tx,
          );
        }
        const result = {
          projectId: project.id,
          taskIds: Object.fromEntries(created),
          milestoneTaskIds: Object.fromEntries(milestones),
        };
        await tx.projectPlan.update({ where: { id }, data: { appliedVersion: number, result } });
        await this.record(tx, plan, userId, 'applied', number);
        await this.outbox.create(tx, {
          tenantId,
          eventType: 'project_plan.applied',
          aggregateType: 'PROJECT_PLAN',
          aggregateId: id,
          causationId: version.id,
          payload: { planId: id, version: number, ...result },
        });
        return result;
      },
      { timeout: 30000 },
    );
  }

  private preview(plan: ProjectPlan, content: ProjectExecutionPlan) {
    const milestones = new Map(
      content.milestones.map((milestone) => [milestone.id, milestone.title]),
    );
    return {
      project: {
        name: content.name,
        slug: `plan-${plan.id}`,
        description: content.summary,
        status: 'PLANNING' as const,
      },
      ownerId: plan.requesterId,
      milestones: content.milestones.map((milestone) => ({
        key: milestone.id,
        title: `Milestone: ${milestone.title}`,
        description: milestone.criteria.map((item) => `- ${item}`).join(String.fromCharCode(10)),
        status: 'BACKLOG',
        priority: 'MEDIUM' as const,
        assigneeId: null,
        estimatedHours: 0,
      })),
      tasks: content.tasks.map((task) => ({
        key: task.id,
        parentKey: task.parentId,
        milestoneKey: task.milestoneId,
        title: task.title,
        priority: task.priority,
        status: 'BACKLOG',
        assigneeId: null,
        estimatedHours: task.effortHours,
        description: [
          task.description,
          `Milestone: ${milestones.get(task.milestoneId)}`,
          task.rationale,
          ...task.acceptanceCriteria.map((criterion) => `- ${criterion}`),
        ].join('\n'),
      })),
      dependencies: content.dependencies.map((item) => ({
        before: item.before,
        after: item.after,
        type: 'BLOCKS',
      })),
    };
  }

  private hash(plan: ProjectPlan, version: ProjectPlanVersion, content: ProjectExecutionPlan) {
    return computeInputHash({
      id: plan.id,
      version: version.version,
      content,
      evidence: version.evidence,
      preview: this.preview(plan, content),
    });
  }

  private async access(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    id: string,
    ownerOnly = false,
  ) {
    const plan = await tx.projectPlan.findFirst({ where: { id, tenantId } });
    if (!plan) throw new NotFoundException('Plan not found');
    const { actor, tenant } = await this.sources.identity(tenantId, userId, tx);
    if (plan.requesterId !== userId && (ownerOnly || !hasApprovalPermission(tenant.role)))
      throw new NotFoundException('Plan not found');
    await this.sources.documents(
      actor,
      tenant,
      SubmitProductBriefSchema.parse(plan.submission),
      tx,
    );
    return { plan, actor, tenant };
  }

  private async lock(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    id: string,
    ownerOnly = false,
  ) {
    await tx.$queryRaw`SELECT id FROM project_plans WHERE id=${id}::uuid AND tenant_id=${tenantId}::uuid FOR UPDATE`;
    return this.access(tx, tenantId, userId, id, ownerOnly);
  }

  private async version(tx: Prisma.TransactionClient, plan: ProjectPlan, number: number) {
    const row = await tx.projectPlanVersion.findUnique({
      where: {
        tenantId_planId_version: { tenantId: plan.tenantId, planId: plan.id, version: number },
      },
    });
    if (!row) throw new NotFoundException('Plan version not found');
    return row;
  }

  private evidence(version: ProjectPlanVersion) {
    return (version.evidence ?? []) as unknown as SourceReference[];
  }

  private ready(version: ProjectPlanVersion) {
    if (version.status !== 'READY' || !version.content)
      throw new ConflictException('Plan version is not ready');
    return ProjectExecutionPlanSchema.parse(version.content);
  }

  private current(plan: ProjectPlan, number: number) {
    if (plan.appliedVersion || plan.currentVersion !== number)
      throw new ConflictException('Plan version is stale or already applied');
  }

  private require(tenant: TenantContext, ...permissions: PermissionCode[]) {
    if (!permissions.every((permission) => roleHasPermission(tenant.role, permission)))
      throw new ForbiddenException('Missing planning permission');
  }

  private validate(content: ProjectExecutionPlan, evidence: SourceReference[], deadline?: string) {
    try {
      return analyzePlan(
        content,
        evidence.map((item) => item.id),
        deadline,
      );
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid plan');
    }
  }

  private checkDeadline(
    plan: ProjectPlan,
    content: ProjectExecutionPlan,
    evidence: SourceReference[],
  ) {
    const analysis = this.validate(
      content,
      evidence,
      SubmitProductBriefSchema.parse(plan.submission).deadline,
    );
    if (analysis.impossibleDeadline)
      throw new ConflictException('The deadline is shorter than the critical path');
    return analysis;
  }

  private async checkSources(
    tx: Prisma.TransactionClient,
    plan: ProjectPlan,
    actor: Awaited<ReturnType<PlanningSourceService['identity']>>['actor'],
    tenant: TenantContext,
    sources: SourceReference[],
  ) {
    const input = SubmitProductBriefSchema.parse(plan.submission);
    const documents = await this.sources.documents(actor, tenant, input, tx);
    for (const doc of documents) {
      if (
        !sources.some(
          (source) =>
            source.kind === 'DOCUMENT' &&
            source.entityId === doc.id &&
            source.updatedAt === doc.updatedAt.toISOString(),
        )
      )
        throw new ConflictException('Source changed. Regenerate the plan.');
    }
    const context = sources.find((source) => source.kind === 'CONTEXT');
    if (context) {
      const project = await tx.project.findFirst({
        where: { id: context.entityId, tenantId: tenant.tenantId, deletedAt: null },
      });
      if (!project || context.updatedAt !== project.updatedAt.toISOString())
        throw new ConflictException('Workspace context changed. Regenerate the plan.');
    }
  }

  private record(
    tx: Prisma.TransactionClient,
    plan: ProjectPlan,
    userId: string,
    action: string,
    version: number,
  ) {
    return this.audit.record(
      {
        action: `project_plan.${action}`,
        tenantId: plan.tenantId,
        actorUserId: userId,
        targetType: 'project_plan',
        targetId: plan.id,
        metadata: { version },
      },
      tx,
    );
  }
}
