import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, type BackgroundJob } from '@prisma/client';
import { OutboxService } from './outbox.service';
import { PrismaService } from './prisma.service';

export const JOB_KINDS = [
  'WORKSPACE_DELETE',
  'WORKSPACE_RETENTION',
  'DOCUMENT_UPLOAD_EXPIRE',
  'MEETING_RECORDING_EXPIRE',
  'MEETING_RECORDING_PROCESS',
  'BILLING_RECONCILE',
  'BILLING_GRACE_EXPIRE',
  'DEADLINES',
  'DIGESTS',
  'EXPIRE_APPROVALS',
  'SEARCH_MAINTENANCE',
  'INTEGRATION_SYNC',
  'AGENT_START',
  'AGENT_RESUME',
  'PROJECT_PLAN_GENERATE',
  'WORKSPACE_INTELLIGENCE',
] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export type JobClaim = BackgroundJob & { leaseToken: string };

@Injectable()
export class BackgroundJobsService {
  constructor(
    private readonly db: PrismaService,
    private readonly outbox: OutboxService,
  ) {}

  async enqueue(
    tx: Prisma.TransactionClient,
    data: {
      tenantId: string;
      kind: JobKind;
      key: string;
      scheduledAt?: Date;
      payload?: Prisma.InputJsonObject;
      safeToRetry?: boolean;
      timeoutMs?: number;
      maxAttempts?: number;
    },
  ) {
    return tx.backgroundJob.createMany({
      data: { ...data, scheduledAt: data.scheduledAt ?? new Date() },
      skipDuplicates: true,
    });
  }

  async claim(kinds: readonly JobKind[]): Promise<JobClaim | null> {
    if (!kinds.length) return null;
    return this.db.$transaction(async (tx) => {
      // Serialize the short admission decision across replicas, including tenant limits.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1537816351)`;
      const expired = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM background_jobs
        WHERE status='RUNNING' AND lease_expires_at<=clock_timestamp()
        ORDER BY lease_expires_at LIMIT 16 FOR UPDATE SKIP LOCKED`;
      for (const { id } of expired) {
        const job = await tx.backgroundJob.findUniqueOrThrow({ where: { id } });
        await this.fail(
          tx,
          job,
          job.safeToRetry ? 'LEASE_EXPIRED' : 'RECONCILIATION_REQUIRED',
          job.safeToRetry,
        );
      }
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT j.id FROM background_jobs j
        JOIN tenants t ON t.id=j.tenant_id AND (t.status='ACTIVE' OR (t.status='SUSPENDED' AND j.kind='WORKSPACE_DELETE'))
        WHERE j.status='PENDING' AND j.kind IN (${Prisma.join(kinds)})
          AND j.scheduled_at<=clock_timestamp()
          AND NOT EXISTS (SELECT 1 FROM background_jobs busy WHERE busy.tenant_id=j.tenant_id
            AND busy.status='RUNNING' AND busy.lease_expires_at>clock_timestamp())
          AND (SELECT count(*) FROM background_jobs WHERE status='RUNNING' AND lease_expires_at>clock_timestamp())<8
        ORDER BY (SELECT max(prior.last_started_at) FROM background_jobs prior WHERE prior.tenant_id=j.tenant_id)
          ASC NULLS FIRST, j.scheduled_at, j.id
        LIMIT 1 FOR UPDATE OF j SKIP LOCKED`;
      if (!rows[0]) return null;
      const leaseToken = randomUUID();
      const id = rows[0].id;
      await tx.$executeRaw`UPDATE background_jobs SET status='RUNNING', attempts=attempts+1,
        lease_token=${leaseToken}::uuid, last_started_at=clock_timestamp(),
        lease_expires_at=clock_timestamp()+timeout_ms*interval '1 millisecond'
        WHERE id=${id}::uuid`;
      return { ...(await tx.backgroundJob.findUniqueOrThrow({ where: { id } })), leaseToken };
    });
  }

  async fenced<T>(
    job: JobClaim,
    effect: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T | undefined> {
    return this.db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM background_jobs
        WHERE id=${job.id}::uuid AND tenant_id=${job.tenantId}::uuid AND status='RUNNING'
          AND lease_token=${job.leaseToken}::uuid AND lease_expires_at>clock_timestamp()
        FOR UPDATE`;
        if (!rows.length) return undefined;
        return effect(tx);
      },
      { timeout: job.timeoutMs },
    );
  }

  async complete(
    job: JobClaim,
    effect: (tx: Prisma.TransactionClient) => Promise<Prisma.InputJsonObject>,
  ) {
    return this.fenced(job, async (tx) => {
      const result = await effect(tx);
      const changed = await tx.$executeRaw`UPDATE background_jobs SET status='SUCCEEDED',
        result=${JSON.stringify(result)}::jsonb, finished_at=clock_timestamp(),
        lease_token=NULL, lease_expires_at=NULL, failure_code=NULL, failure_message=NULL
        WHERE id=${job.id}::uuid AND lease_expires_at>clock_timestamp()`;
      if (!changed) throw new Error('Lease expired before commit');
      return result;
    });
  }

  async reportFailure(job: JobClaim, permanent: boolean) {
    return this.fenced(job, async (tx) => {
      const current = await tx.backgroundJob.findUniqueOrThrow({ where: { id: job.id } });
      return this.fail(
        tx,
        current,
        !current.safeToRetry ? 'RECONCILIATION_REQUIRED' : permanent ? 'PERMANENT' : 'TRANSIENT',
        current.safeToRetry && !permanent,
      );
    });
  }

  async requireReconciliationOnLoss(job: JobClaim) {
    return this.fenced(job, (tx) =>
      tx.backgroundJob.update({ where: { id: job.id }, data: { safeToRetry: false } }),
    );
  }

  private async fail(
    tx: Prisma.TransactionClient,
    job: BackgroundJob,
    code: string,
    retry: boolean,
  ) {
    const willRetry = retry && job.attempts < job.maxAttempts;
    const delay = Math.min(900000, 5000 * 2 ** Math.min(job.attempts - 1, 8));
    const scheduledAt = new Date(Date.now() + delay / 2 + (Math.random() * delay) / 2);
    const message = willRetry
      ? 'Retry scheduled'
      : 'Job stopped. Review worker logs and job status.';
    await tx.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: willRetry ? 'PENDING' : 'FAILED',
        scheduledAt: willRetry ? scheduledAt : job.scheduledAt,
        failureCode: retry && !willRetry ? 'RETRY_EXHAUSTED' : code,
        failureMessage: message,
        finishedAt: willRetry ? null : new Date(),
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    if (willRetry) return;
    if (job.kind === 'MEETING_RECORDING_PROCESS')
      await tx.meeting.updateMany({
        where: {
          tenantId: job.tenantId,
          recordingEventId: job.key,
          status: 'PROCESSING',
          deletedAt: null,
        },
        data: { status: 'FAILED', errorReason: code },
      });
    const payload = { jobId: job.id, kind: job.kind, code };
    await tx.deadLetterEvent.create({
      data: {
        eventId: job.id,
        tenantId: job.tenantId,
        topic: 'nexora.jobs',
        consumerGroup: 'background-jobs',
        payload,
        errorMessage: message,
        retryCount: job.attempts,
      },
    });
    await this.outbox.create(tx, {
      tenantId: job.tenantId,
      eventType: 'job.failed',
      aggregateType: 'JOB',
      aggregateId: job.id,
      causationId: job.id,
      payload,
    });
  }

  async cancel(tenantId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      const cancelled = await tx.backgroundJob.updateManyAndReturn({
        where: {
          id,
          tenantId,
          status: 'PENDING',
          kind: {
            notIn: [
              'BILLING_RECONCILE',
              'BILLING_GRACE_EXPIRE',
              'DOCUMENT_UPLOAD_EXPIRE',
              'MEETING_RECORDING_EXPIRE',
              'MEETING_RECORDING_PROCESS',
              'WORKSPACE_DELETE',
              'WORKSPACE_RETENTION',
            ],
          },
        },
        data: { status: 'CANCELLED', finishedAt: new Date() },
      });
      const job = cancelled[0];
      const payload = job?.payload as { runId?: string } | undefined;
      if (job && payload?.runId && (job.kind === 'AGENT_START' || job.kind === 'AGENT_RESUME')) {
        await tx.agentRun.updateMany({
          where: {
            id: payload.runId,
            tenantId,
            status: { in: ['QUEUED', 'WAITING_FOR_APPROVAL'] },
          },
          data: { status: 'CANCELLED' },
        });
        await tx.agentApproval.updateMany({
          where: { tenantId, agentRunId: payload.runId, status: { in: ['PENDING', 'APPROVED'] } },
          data: { status: 'CANCELLED' },
        });
      }
      return { count: cancelled.length };
    });
  }

  async retry(tenantId: string, id: string) {
    return this.db.backgroundJob.updateMany({
      where: {
        id,
        tenantId,
        status: 'FAILED',
        safeToRetry: true,
        failureCode: 'RETRY_EXHAUSTED',
        manualRetries: 0,
      },
      data: {
        status: 'PENDING',
        attempts: 0,
        manualRetries: { increment: 1 },
        scheduledAt: new Date(),
        finishedAt: null,
        failureCode: null,
        failureMessage: null,
      },
    });
  }
}
