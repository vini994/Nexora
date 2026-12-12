import { AppException } from '@nexora/common';
import { Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { roleHasPermission } from '@nexora/contracts';
import { BackgroundJobsService, PrismaService, type JobClaim } from '@nexora/database';
import { BackgroundJobRunner, PermanentError } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { AgentExecutorService } from '../agents/agent-executor.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { PlanGenerationService } from '../planning/plan-generation.service';
import { IntelligenceRecomputeService } from '../workspace-intelligence/recompute.service';
import { ScheduledNotificationsService } from './scheduled-notifications.service';

import { MeetingsService } from '../meetings/meetings.service';
import { DocumentsService } from '../documents/documents.service';
import { GovernanceService } from '../governance/governance.service';
import { BillingService } from '../billing/billing.service';

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly runner: BackgroundJobRunner;

  constructor(
    private readonly jobs: BackgroundJobsService,
    private readonly db: PrismaService,
    private readonly agents: AgentExecutorService,
    private readonly integrations: IntegrationsService,
    private readonly notifications: ScheduledNotificationsService,
    private readonly plans: PlanGenerationService,
    private readonly intelligence: IntelligenceRecomputeService,
    private readonly billing: BillingService,
    private readonly governance: GovernanceService,
    private readonly documents: DocumentsService,
    private readonly meetings: MeetingsService,
    logger: StructuredLoggerService,
  ) {
    this.runner = new BackgroundJobRunner(
      jobs,
      [
        'DOCUMENT_UPLOAD_EXPIRE',
        'MEETING_RECORDING_EXPIRE',
        'WORKSPACE_DELETE',
        'WORKSPACE_RETENTION',
        'BILLING_RECONCILE',
        'BILLING_GRACE_EXPIRE',
        'DEADLINES',
        'DIGESTS',
        'INTEGRATION_SYNC',
        'AGENT_START',
        'AGENT_RESUME',
        'PROJECT_PLAN_GENERATE',
        'WORKSPACE_INTELLIGENCE',
      ],
      (job) => this.execute(job),
      (error) =>
        logger.error(
          'Background execution failed',
          error instanceof Error ? error.stack : undefined,
        ),
    );
  }

  onModuleInit() {
    this.runner.start();
  }
  onModuleDestroy() {
    return this.runner.stop();
  }

  async execute(job: JobClaim) {
    if (job.kind === 'WORKSPACE_DELETE' || job.kind === 'WORKSPACE_RETENTION')
      return this.governance.execute(job);
    if (job.kind === 'DOCUMENT_UPLOAD_EXPIRE') return this.documents.expireUpload(job);
    if (job.kind === 'MEETING_RECORDING_EXPIRE') return this.meetings.expireRecording(job);
    if (job.kind === 'BILLING_RECONCILE') return this.billing.reconcile(job);
    if (job.kind === 'BILLING_GRACE_EXPIRE') return this.billing.expireGrace(job);
    if (job.kind === 'WORKSPACE_INTELLIGENCE') return this.intelligence.execute(job);
    if (job.kind === 'PROJECT_PLAN_GENERATE') return this.plans.execute(job);
    if (job.kind === 'DEADLINES' || job.kind === 'DIGESTS') return this.notifications.run(job);
    const payload = job.payload as { runId?: string; integrationId?: string };
    if (job.kind === 'INTEGRATION_SYNC') {
      if (!payload.integrationId) throw new PermanentError('Missing integration target');
      const id = payload.integrationId;
      try {
        return await this.integrations.syncForTenant(job.tenantId, id, {}, undefined, (effect) =>
          this.jobs.complete(job, effect),
        );
      } catch (error) {
        if (!(error instanceof AppException && error.code === 'FEATURE_NOT_ENTITLED')) throw error;
        return this.jobs.complete(job, async () => ({ skipped: 'FEATURE_NOT_ENTITLED' }));
      }
    }

    if (!payload.runId) throw new PermanentError('Missing agent run target');
    const run = await this.db.agentRun.findFirst({
      where: { id: payload.runId, tenantId: job.tenantId },
    });
    if (!run) throw new PermanentError('Agent run unavailable');
    const membership = await this.db.membership.findFirst({
      where: {
        tenantId: job.tenantId,
        userId: run.userId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        tenant: { status: 'ACTIVE' },
      },
      include: { user: true, tenant: true },
    });
    if (!membership || !roleHasPermission(membership.role, 'agent.execute'))
      throw new PermanentError('Agent permission revoked');
    const tenant = {
      tenantId: job.tenantId,
      slug: membership.tenant.slug,
      name: membership.tenant.name,
      role: membership.role,
    };
    const actor = {
      userId: run.userId,
      name: membership.user.name,
      email: membership.user.email,
      tenantId: job.tenantId,
      role: membership.role,
    };
    if (
      run.projectId &&
      !(await this.db.project.findFirst({
        where: {
          id: run.projectId,
          tenantId: job.tenantId,
          deletedAt: null,
          ...(membership.role === 'OWNER' || membership.role === 'ADMIN'
            ? {}
            : { members: { some: { userId: run.userId } } }),
        },
      }))
    )
      throw new PermanentError('Agent project access revoked');
    const assertLease = async () => {
      const active = await this.jobs.fenced(job, async () => true);
      if (!active) throw new PermanentError('Execution lease expired');
    };
    const beforeEffect = async () => {
      if (!(await this.jobs.requireReconciliationOnLoss(job)))
        throw new PermanentError('Execution lease expired');
    };
    await assertLease();
    const updated =
      job.kind === 'AGENT_START'
        ? await this.agents.planAndExecute(run.id, actor, tenant, assertLease, beforeEffect)
        : await this.agents.executeSteps(run.id, actor, tenant, assertLease, beforeEffect);
    if (updated.status === 'FAILED') throw new PermanentError('Agent execution failed');
    return this.jobs.complete(job, async () => ({ runId: run.id, status: updated.status }));
  }
}
