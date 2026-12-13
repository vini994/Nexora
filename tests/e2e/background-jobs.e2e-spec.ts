import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { BackgroundJobsService, OutboxService, PrismaService } from '@nexora/database';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { StructuredLoggerService } from '@nexora/observability';
import type { MeetingEventsConsumer } from '../../apps/worker/src/consumers/meeting-events.consumer';
import { ScheduledJobsService } from '../../apps/worker/src/services/scheduled-jobs.service';
import { ScheduledNotificationsService } from '../../apps/api/src/modules/jobs/scheduled-notifications.service';
import { JobsService } from '../../apps/api/src/modules/jobs/jobs.service';

process.env.STORAGE_DRIVER = 'memory';
process.env.JWT_SECRET = 'e2e-job-checks-local-secret-only-value';

describe('Durable jobs', () => {
  let app: ReturnType<TestingModule['createNestApplication']>;
  let db: PrismaService;
  let jobs: BackgroundJobsService;
  let tenantId: string;
  let otherTenant: string;
  let owner: string;
  let outsider: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApiApp(app, app.get<AppEnv>(APP_ENV_TOKEN));
    await app.init();
    db = app.get(PrismaService);
    jobs = app.get(BackgroundJobsService);
    const register = () =>
      request(app.getHttpServer())
        .post('/v1/auth/register')
        .send({
          name: 'Job Owner',
          tenantName: `Job audit ${randomUUID()}`,
          email: `${randomUUID()}@example.test`,
          password: 'StrongPassword123!',
        })
        .expect(201);
    const first = await register(),
      second = await register();
    tenantId = first.body.activeTenant.id;
    owner = first.body.accessToken;
    otherTenant = second.body.activeTenant.id;
    outsider = second.body.accessToken;
  });
  afterAll(async () => {
    if (!db) {
      await app?.close();
      return;
    }
    await db.deadLetterEvent.deleteMany({ where: { tenantId: { in: [tenantId, otherTenant] } } });
    await db.tenant.deleteMany({ where: { id: { in: [tenantId, otherTenant] } } });
    await app.close();
  });

  it('deduplicates enqueue, serializes workers and fences a dead worker after takeover', async () => {
    const key = randomUUID();
    const enqueue = () => jobs.enqueue(db, { tenantId, kind: 'SEARCH_MAINTENANCE', key });
    const duplicates = await Promise.all([enqueue(), enqueue()]);
    expect(duplicates.reduce((total, current) => total + current.count, 0)).toBe(1);
    const replica = new BackgroundJobsService(db, app.get(OutboxService));
    const claims = await Promise.all([
      jobs.claim(['SEARCH_MAINTENANCE']),
      replica.claim(['SEARCH_MAINTENANCE']),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const job = claims.find(Boolean)!;
    // Simulate a dead process that cannot commit, renew or release the lease.
    await db.backgroundJob.update({ where: { id: job.id }, data: { leaseExpiresAt: new Date(0) } });
    expect(await replica.claim(['SEARCH_MAINTENANCE'])).toBeNull();
    await db.backgroundJob.update({ where: { id: job.id }, data: { scheduledAt: new Date(0) } });
    const successor = await replica.claim(['SEARCH_MAINTENANCE']);
    expect(successor?.attempts).toBe(2);
    expect(await jobs.complete(job, async () => ({ unfenced: true }))).toBeUndefined();
    expect(await replica.complete(successor!, async () => ({ recovered: true }))).toEqual({
      recovered: true,
    });
  });

  it('recovers a claim abandoned by a separate worker process', async () => {
    const key = randomUUID();
    await jobs.enqueue(db, {
      tenantId,
      kind: 'SEARCH_MAINTENANCE',
      key,
      timeoutMs: 4000,
    });
    try {
      const child = spawnSync(
        process.execPath,
        [
          '-e',
          `
        const {PrismaClient}=require('@prisma/client');
        const {BackgroundJobsService,OutboxService}=require('./packages/database/dist');
        const db=new PrismaClient();
        const jobs=new BackgroundJobsService(db,new OutboxService(db));
        jobs.claim(['SEARCH_MAINTENANCE']).then(job=>{
          if(!job) process.exit(2);
          process.stdout.write(job.id,()=>process.exit(73));
        }).catch(error=>{ console.error(error.message); process.exit(1); });
      `,
        ],
        {
          encoding: 'utf8',
          timeout: 30000,
          env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
        },
      );
      if (child.error) throw child.error;
      expect(child.status).toBe(73);
      const id = child.stdout.trim();
      const abandoned = await db.backgroundJob.findUniqueOrThrow({ where: { id, tenantId, key } });
      expect(abandoned.status).toBe('RUNNING');
      await db.backgroundJob.update({ where: { id }, data: { leaseExpiresAt: new Date(0) } });
      expect(await jobs.claim(['SEARCH_MAINTENANCE'])).toBeNull();
      expect((await db.backgroundJob.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING');
    } finally {
      await db.backgroundJob.deleteMany({ where: { tenantId, kind: 'SEARCH_MAINTENANCE', key } });
    }
  });

  it('admits a second tenant when the first reaches its concurrency limit', async () => {
    const first = await db.backgroundJob.create({
      data: { tenantId, kind: 'SEARCH_MAINTENANCE', key: randomUUID(), scheduledAt: new Date(0) },
    });
    const second = await db.backgroundJob.create({
      data: { tenantId, kind: 'SEARCH_MAINTENANCE', key: randomUUID(), scheduledAt: new Date(0) },
    });
    const initial = (await jobs.claim(['SEARCH_MAINTENANCE']))!;
    expect([first.id, second.id]).toContain(initial.id);
    const other = await db.backgroundJob.create({
      data: {
        tenantId: otherTenant,
        kind: 'SEARCH_MAINTENANCE',
        key: randomUUID(),
        scheduledAt: new Date(),
      },
    });
    const parallel = (await jobs.claim(['SEARCH_MAINTENANCE']))!;
    expect(parallel.id).toBe(other.id);
    await jobs.complete(initial, async () => ({}));
    await jobs.complete(parallel, async () => ({}));
    await jobs.cancel(tenantId, initial.id === first.id ? second.id : first.id);
  });

  it('dead-letters exhausted jobs and permits one controlled retry', async () => {
    await jobs.enqueue(db, {
      tenantId,
      kind: 'SEARCH_MAINTENANCE',
      key: randomUUID(),
      maxAttempts: 1,
    });
    const job = (await jobs.claim(['SEARCH_MAINTENANCE']))!;
    await jobs.reportFailure(job, false);
    expect(
      (await db.deadLetterEvent.findFirst({ where: { tenantId, eventId: job.id } }))?.retryCount,
    ).toBe(1);
    await request(app.getHttpServer())
      .post(`/v1/jobs/${job.id}/retry`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(201);
    const retried = (await jobs.claim(['SEARCH_MAINTENANCE']))!;
    await jobs.reportFailure(retried, false);
    await request(app.getHttpServer())
      .post(`/v1/jobs/${job.id}/retry`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(409);
  });

  it('keeps an uncertain external job out of automatic and manual retries', async () => {
    await jobs.enqueue(db, {
      tenantId,
      kind: 'INTEGRATION_SYNC',
      key: randomUUID(),
      safeToRetry: false,
    });
    const job = (await jobs.claim(['INTEGRATION_SYNC']))!;
    await db.backgroundJob.update({ where: { id: job.id }, data: { leaseExpiresAt: new Date(0) } });
    expect(await jobs.claim(['INTEGRATION_SYNC'])).toBeNull();
    expect((await db.backgroundJob.findUniqueOrThrow({ where: { id: job.id } })).failureCode).toBe(
      'RECONCILIATION_REQUIRED',
    );
    expect((await jobs.retry(tenantId, job.id)).count).toBe(0);
  });

  it('protects job monitoring and cancellation across tenants', async () => {
    const job = await db.backgroundJob.create({
      data: { tenantId, kind: 'SEARCH_MAINTENANCE', key: randomUUID(), scheduledAt: new Date() },
    });
    await request(app.getHttpServer())
      .get(`/v1/jobs/${job.id}`)
      .set('Authorization', `Bearer ${outsider}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/v1/jobs/${job.id}/cancel`)
      .set('Authorization', `Bearer ${outsider}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/v1/jobs/${job.id}/cancel`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(201);
    expect(await jobs.claim(['SEARCH_MAINTENANCE'])).toBeNull();
  });

  it('persists and executes a deferred agent run through the registered handler', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/agents/runs')
      .set('Authorization', `Bearer ${owner}`)
      .send({ prompt: 'Search for current tasks' })
      .expect(201);
    expect(response.body.status).toBe('QUEUED');
    const job = (await jobs.claim(['AGENT_START']))!;
    expect(job.payload).toEqual({ runId: response.body.id });
    await app.get(JobsService).execute(job);
    const updated = await db.agentRun.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(updated.status).toBe('COMPLETED');
  });

  it('queues an approval continuation and executes it once', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/agents/runs')
      .set('Authorization', `Bearer ${owner}`)
      .send({ prompt: 'Send an email to stakeholders@example.test with sprint milestone update' })
      .expect(201);
    const service = app.get(JobsService);
    await service.execute((await jobs.claim(['AGENT_START']))!);
    const action = await db.agentAction.findFirstOrThrow({
      where: { tenantId, agentRunId: response.body.id, status: 'WAITING_APPROVAL' },
    });
    expect(await jobs.claim(['AGENT_RESUME'])).toBeNull();
    await request(app.getHttpServer())
      .post(`/v1/agents/runs/${response.body.id}/actions/${action.id}/approve`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ approved: true })
      .expect(201);
    const resumed = (await jobs.claim(['AGENT_RESUME']))!;
    await service.execute(resumed);
    expect(await jobs.claim(['AGENT_RESUME'])).toBeNull();
    expect((await db.agentAction.findUniqueOrThrow({ where: { id: action.id } })).status).toBe(
      'COMPLETED',
    );
  });

  it('deduplicates recurring schedules and emits one reminder across repeated deadline checks', async () => {
    const logger = app.get(StructuredLoggerService);
    const meetings = { processJob: jest.fn() } as unknown as MeetingEventsConsumer;
    const createWorker = () =>
      new ScheduledJobsService(db, jobs, logger, meetings, app.get<AppEnv>(APP_ENV_TOKEN));
    await Promise.all([createWorker().schedule(tenantId), createWorker().schedule(tenantId)]);
    expect(await db.backgroundJob.count({ where: { tenantId, kind: 'DEADLINES' } })).toBe(1);
    const project = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${owner}`)
      .send({ name: 'Deadline fixture' })
      .expect(201);
    const task = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${owner}`)
      .send({
        title: 'Deadline fixture',
        projectId: project.body.id,
        dueDate: new Date(Date.now() + 3600000).toISOString(),
      })
      .expect(201);
    const due = (await jobs.claim(['DEADLINES']))!;
    await app.get(JobsService).execute(due);
    await jobs.enqueue(db, { tenantId, kind: 'DEADLINES', key: randomUUID() });
    await app.get(JobsService).execute((await jobs.claim(['DEADLINES']))!);
    expect(
      await db.notification.count({
        where: { tenantId, entityId: task.body.id, type: 'TASK_DUE_SOON' },
      }),
    ).toBe(1);
    const events = await db.outboxEvent.findMany({
      where: { tenantId, eventType: 'notification.delivery.requested', causationId: due.id },
    });
    expect(events).toHaveLength(1);
  });
  it('delivers weekly project health on the local Monday and respects email-only preferences', async () => {
    const authorization = `Bearer ${owner}`;
    const prefs = await request(app.getHttpServer())
      .put('/v1/notifications/preferences')
      .set('Authorization', authorization)
      .send({
        timeZone: 'Pacific/Auckland',
        digestFrequency: 'WEEKLY',
        emailEnabled: true,
        inAppEnabled: false,
      })
      .expect(200);
    expect(prefs.body.timeZone).toBe('Pacific/Auckland');
    const notifications = app.get(ScheduledNotificationsService);
    const due = (await jobs.claim(['DIGESTS']))!;
    await notifications.run(due, new Date('2026-12-06T20:00:00Z'));
    const report = (await jobs.claim(['DIGESTS']))!;
    await notifications.run(report, new Date('2026-12-06T20:05:00Z'));
    const generated = await db.notification.findMany({
      where: { tenantId, type: 'WEEKLY_PROJECT_HEALTH' },
    });
    expect(generated.length).toBeGreaterThan(0);
    expect(generated.every((row) => !row.inApp)).toBe(true);
    expect(
      await db.outboxEvent.count({
        where: { tenantId, eventType: 'notification.delivery.requested', causationId: report.id },
      }),
    ).toBe(generated.length);
    const response = await request(app.getHttpServer())
      .get('/v1/notifications')
      .set('Authorization', authorization)
      .expect(200);
    expect(
      (response.body.items as Array<{ type: string }>).some(
        (row) => row.type === 'WEEKLY_PROJECT_HEALTH',
      ),
    ).toBe(false);
  });
});
