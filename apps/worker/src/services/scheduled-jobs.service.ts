import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { BackgroundJobsService, PrismaService, type JobClaim } from '@nexora/database';
import { BackgroundJobRunner } from '@nexora/events';
import { MeetingEventsConsumer } from '../consumers/meeting-events.consumer';
import { StructuredLoggerService } from '@nexora/observability';

@Injectable()
export class ScheduledJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly runner: BackgroundJobRunner;
  private lastSlot = -1;

  constructor(
    private readonly db: PrismaService,
    jobs: BackgroundJobsService,
    logger: StructuredLoggerService,
    private readonly meetings: MeetingEventsConsumer,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {
    this.runner = new BackgroundJobRunner(
      jobs,
      ['EXPIRE_APPROVALS', 'SEARCH_MAINTENANCE', 'MEETING_RECORDING_PROCESS'],
      (job) => this.execute(jobs, job),
      (error) =>
        logger.error(
          'Scheduled worker job failed',
          error instanceof Error ? error.stack : undefined,
        ),
      () => this.schedule(),
    );
  }

  async schedule(tenantId?: string) {
    const slot = Math.floor(Date.now() / 300000);
    if (!tenantId && slot === this.lastSlot) return;
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1537816352)`;
      if (!tenantId) {
        await tx.$executeRaw`DELETE FROM identity_challenges WHERE digest IN
          (SELECT digest FROM identity_challenges WHERE expires_at < now()-interval '1 day' LIMIT 250)`;
        await tx.$executeRaw`DELETE FROM oauth_attempts WHERE digest IN
          (SELECT digest FROM oauth_attempts WHERE expires_at < now()-interval '1 day' LIMIT 250)`;
        await tx.$executeRaw`DELETE FROM auth_sessions WHERE id IN
          (SELECT id FROM auth_sessions WHERE expires_at < now()-interval '7 days' LIMIT 250)`;
      }
      await tx.$executeRaw`INSERT INTO background_jobs(id,tenant_id,kind,key,scheduled_at)
          SELECT gen_random_uuid(),t.id,s.kind,(floor(extract(epoch FROM now()) / s.seconds))::text,now()
          FROM tenants t CROSS JOIN (VALUES ('DEADLINES',300),('DIGESTS',300),
            ('EXPIRE_APPROVALS',300),('SEARCH_MAINTENANCE',86400)) AS s(kind,seconds)
          WHERE t.status='ACTIVE' AND (${tenantId ?? null}::uuid IS NULL OR t.id=${tenantId ?? null}::uuid)
          AND NOT EXISTS (SELECT 1 FROM background_jobs j WHERE j.tenant_id=t.id AND j.kind=s.kind AND j.status IN ('PENDING','RUNNING'))
          ON CONFLICT (tenant_id,kind,key) DO NOTHING`;
      await tx.$executeRaw`INSERT INTO background_jobs(id,tenant_id,kind,key,scheduled_at,payload)
        SELECT gen_random_uuid(),p.tenant_id,'WORKSPACE_INTELLIGENCE',
          p.id::text||':hour:'||floor(extract(epoch FROM now())/3600)::text,now(),jsonb_build_object('projectId',p.id)
        FROM projects p JOIN tenants t ON t.id=p.tenant_id AND t.status='ACTIVE'
        WHERE p.deleted_at IS NULL AND p.status<>'ARCHIVED'
          AND (${tenantId ?? null}::uuid IS NULL OR t.id=${tenantId ?? null}::uuid)
        ON CONFLICT (tenant_id,kind,key) DO NOTHING`;
      await tx.$executeRaw`INSERT INTO background_jobs(id,tenant_id,kind,key,scheduled_at,timeout_ms)
        SELECT gen_random_uuid(),t.id,'WORKSPACE_RETENTION',floor(extract(epoch FROM now())/3600)::text,now(),120000
        FROM tenants t WHERE t.status='ACTIVE' AND t.deleted_document_retention_days IS NOT NULL
          AND (${tenantId ?? null}::uuid IS NULL OR t.id=${tenantId ?? null}::uuid)
          AND EXISTS (SELECT 1 FROM documents d WHERE d.tenant_id=t.id AND d.storage_quota_released_at IS NULL
            AND d.deleted_at<=now()-t.deleted_document_retention_days*interval '1 day')
        ON CONFLICT (tenant_id,kind,key) DO NOTHING`;
      if (this.env.BILLING_PROVIDER === 'stripe') {
        await tx.$executeRaw`INSERT INTO background_jobs(id,tenant_id,kind,key,scheduled_at,timeout_ms)
          SELECT gen_random_uuid(),a.tenant_id,'BILLING_RECONCILE',
            'periodic:'||floor(extract(epoch FROM now())/3600)::text,now(),20000
          FROM billing_accounts a JOIN tenants t ON t.id=a.tenant_id AND t.status='ACTIVE'
          WHERE a.provider='stripe' AND a.customer_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM background_jobs j WHERE j.tenant_id=a.tenant_id
              AND j.kind='BILLING_RECONCILE' AND j.key LIKE 'periodic:%' AND j.status IN ('PENDING','RUNNING'))
            AND (${tenantId ?? null}::uuid IS NULL OR a.tenant_id=${tenantId ?? null}::uuid)
          ON CONFLICT (tenant_id,kind,key) DO NOTHING`;
      }
      await tx.$executeRaw`INSERT INTO background_jobs(id,tenant_id,kind,key,scheduled_at,payload,safe_to_retry,max_attempts)
          SELECT gen_random_uuid(),i.tenant_id,'INTEGRATION_SYNC',
            i.id::text||':'||floor(extract(epoch FROM now())/3600)::text,now(),
            jsonb_build_object('integrationId',i.id),false,1
          FROM integrations i JOIN tenants t ON i.tenant_id=t.id AND t.status='ACTIVE'
          WHERE i.status='CONNECTED' AND (${tenantId ?? null}::uuid IS NULL OR t.id=${tenantId ?? null}::uuid)
          AND NOT EXISTS (SELECT 1 FROM background_jobs j WHERE j.tenant_id=i.tenant_id
            AND j.kind='INTEGRATION_SYNC' AND j.payload->>'integrationId'=i.id::text
            AND (j.status IN ('PENDING','RUNNING') OR j.failure_code='RECONCILIATION_REQUIRED'))
          ON CONFLICT (tenant_id,kind,key) DO NOTHING`;
    });
    if (!tenantId) this.lastSlot = slot;
  }

  onModuleInit() {
    this.runner.start();
  }
  onModuleDestroy() {
    return this.runner.stop();
  }

  private execute(jobs: BackgroundJobsService, job: JobClaim) {
    if (job.kind === 'MEETING_RECORDING_PROCESS') return this.meetings.processJob(job);
    return jobs.complete(job, async (tx) => {
      if (job.kind === 'EXPIRE_APPROVALS') {
        const { count } = await tx.agentApproval.updateMany({
          where: {
            tenantId: job.tenantId,
            status: { in: ['PENDING', 'APPROVED'] },
            expiresAt: { lte: new Date() },
          },
          data: { status: 'EXPIRED' },
        });
        return { expired: count };
      }
      const repaired = await tx.$executeRaw`UPDATE document_chunks c
        SET embedding_vector=(c.embedding::text)::vector
        FROM documents d JOIN projects p ON p.id=d.project_id AND p.tenant_id=d.tenant_id
        WHERE c.tenant_id=${job.tenantId}::uuid AND d.tenant_id=c.tenant_id AND d.id=c.document_id
          AND p.deleted_at IS NULL AND d.deleted_at IS NULL AND c.embedding_vector IS NULL
          AND CASE WHEN jsonb_typeof(c.embedding)='array' THEN jsonb_array_length(c.embedding)=1536
             AND NOT jsonb_path_exists(c.embedding, '$[*] ? (@.type() != "number")') ELSE false END`;
      return { repaired };
    });
  }
}
