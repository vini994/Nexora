import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { TokenService } from '@nexora/auth';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { BackgroundJobsService, PrismaService } from '@nexora/database';
import { EVENT_BUS_TOKEN, IdempotencyService } from '@nexora/events';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { JobsService } from '../../apps/api/src/modules/jobs/jobs.service';
import { DuplicatesService } from '../../apps/api/src/modules/workspace-intelligence/duplicates.service';
import { WorkspaceIntelligenceConsumer } from '../../apps/worker/src/consumers/workspace-intelligence.consumer';

process.env.STORAGE_DRIVER = 'memory';
process.env.JWT_SECRET = randomUUID() + randomUUID();

describe('Proactive workspace intelligence', () => {
  let app: ReturnType<TestingModule['createNestApplication']>;
  let db: PrismaService, jobs: BackgroundJobsService, consumer: WorkspaceIntelligenceConsumer;
  let tenantId: string,
    foreignTenant: string,
    owner: string,
    outsider: string,
    restricted: string,
    projectId: string;
  let authTask: string, deployTask: string, releaseTask: string, commentId: string;
  const path = () => `/v1/projects/${projectId}/intelligence`;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApiApp(app, app.get<AppEnv>(APP_ENV_TOKEN));
    await app.init();
    db = app.get(PrismaService);
    jobs = app.get(BackgroundJobsService);
    consumer = new WorkspaceIntelligenceConsumer(
      app.get(EVENT_BUS_TOKEN),
      app.get(IdempotencyService),
      jobs,
      db,
    );
    const register = () =>
      api()
        .post('/v1/auth/register')
        .send({
          name: 'Intelligence member',
          tenantName: `Intelligence ${randomUUID()}`,
          email: `${randomUUID()}@example.test`,
          password: 'StrongPassword123!',
        })
        .expect(201);
    const first = await register(),
      second = await register();
    tenantId = first.body.activeTenant.id;
    foreignTenant = second.body.activeTenant.id;
    owner = `Bearer ${first.body.accessToken}`;
    outsider = `Bearer ${second.body.accessToken}`;
    await db.membership.create({
      data: { tenantId, userId: second.body.user.id, role: 'MANAGER', status: 'ACTIVE' },
    });
    restricted = `Bearer ${app.get(TokenService).signAccessToken({ tenantId, userId: second.body.user.id, email: second.body.user.email })}`;
    const project = await api()
      .post('/v1/projects')
      .set('Authorization', owner)
      .send({ name: 'Launch team' })
      .expect(201);
    projectId = project.body.id;
    const task = async (title: string) =>
      (
        await api()
          .post('/v1/tasks')
          .set('Authorization', owner)
          .send({
            projectId,
            title,
            estimatedHours: 4,
            dueDate: new Date(Date.now() + 86400000).toISOString(),
          })
          .expect(201)
      ).body.id as string;
    authTask = await task('Authentication');
    deployTask = await task('Deploy public beta');
    releaseTask = await task('Publish release notes');
    await task('Publish release notes');
    for (const [source, target] of [
      [authTask, deployTask],
      [deployTask, releaseTask],
    ]) {
      await api()
        .post(`/v1/tasks/${source}/dependencies`)
        .set('Authorization', owner)
        .send({ targetTaskId: target, dependencyType: 'BLOCKS' })
        .expect(201);
    }
  });

  afterAll(async () => {
    if (db && tenantId && foreignTenant)
      await db.tenant.deleteMany({ where: { id: { in: [tenantId, foreignTenant] } } });
    await app?.close();
  });

  async function ingest(type: string, id: string) {
    const row = await db.outboxEvent.findFirstOrThrow({
      where: { tenantId, eventType: type, aggregateId: id },
      orderBy: { createdAt: 'desc' },
    });
    return consumer.ingest({
      ...row,
      occurredAt: row.occurredAt.toISOString(),
      correlationId: row.correlationId ?? undefined,
      causationId: row.causationId ?? undefined,
    });
  }

  async function claim() {
    await db.backgroundJob.updateMany({
      where: { tenantId, kind: 'WORKSPACE_INTELLIGENCE', status: 'PENDING' },
      data: { scheduledAt: new Date(0) },
    });
    const job = await jobs.claim(['WORKSPACE_INTELLIGENCE']);
    expect(job?.tenantId).toBe(tenantId);
    return job!;
  }

  it('takes an authentication delay from a project comment through the outbox to downstream risk', async () => {
    const comment = await api()
      .post('/v1/comments')
      .set('Authorization', owner)
      .send({
        entityType: 'PROJECT',
        entityId: projectId,
        content: 'Authentication is delayed while we wait for sign-off.',
      })
      .expect(201);
    commentId = comment.body.id;
    expect(await ingest('comment.created', commentId)).toBe(true);
    expect(await ingest('comment.created', commentId)).toBe(false);
    expect(
      await db.backgroundJob.count({ where: { tenantId, kind: 'WORKSPACE_INTELLIGENCE' } }),
    ).toBe(1);
    await app.get(JobsService).execute(await claim());
    const data = await api().get(path()).set('Authorization', owner).expect(200);
    expect(data.body.snapshot.signals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityId: commentId,
          taskId: authTask,
          classification: 'INFERRED',
          kind: 'DELAY',
        }),
      ]),
    );
    expect(data.body.snapshot.impacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          taskId: authTask,
          affected: [deployTask, releaseTask],
          delayHours: null,
          criticalHours: 12,
        }),
      ]),
    );
    const risk = await db.projectRiskAnalysis.findUniqueOrThrow({
      where: { id: data.body.snapshot.riskId },
    });
    expect(risk.risks).toEqual(
      expect.arrayContaining([expect.objectContaining({ severity: 'MEDIUM' })]),
    );
    expect((await db.task.findUniqueOrThrow({ where: { id: deployTask } })).version).toBe(1);
    const other = await db.membership.findFirstOrThrow({ where: { tenantId, role: 'MANAGER' } });
    const hidden = await db.notification.create({
      data: {
        tenantId,
        projectId,
        userId: other.userId,
        type: 'PROJECT_RISK',
        title: 'Project intelligence updated',
        body: 'Review a project dependency finding',
        entityType: 'WORKSPACE_INTELLIGENCE',
        entityId: randomUUID(),
      },
    });
    const unread = await api()
      .get('/v1/notifications/unread-count')
      .set('Authorization', restricted)
      .expect(200);
    expect(unread.body.count).toBe(0);
    await api()
      .patch(`/v1/notifications/${hidden.id}/read`)
      .set('Authorization', restricted)
      .expect(404);
    await api().get(path()).set('Authorization', restricted).expect(403);
    await api().get(path()).set('Authorization', outsider).expect(403);
  });

  it('requires existing human approval before applying a proposed mitigation', async () => {
    const insight = await db.workspaceInsight.findFirstOrThrow({
      where: { tenantId, projectId, key: `impact:${authTask}` },
    });
    const proposal = await api()
      .post(path() + `/insights/${insight.id}/mitigation`)
      .set('Authorization', owner)
      .send({ priority: 'URGENT' })
      .expect(201);
    const approval = `/v1/agents/approvals/${proposal.body.approvalId}`;
    await api().get(approval).set('Authorization', restricted).expect(404);
    await api()
      .post(approval + '/execute')
      .set('Authorization', owner)
      .send({})
      .expect(403);
    await api()
      .post(approval + '/approve')
      .set('Authorization', owner)
      .expect(201);
    await api()
      .post(approval + '/execute')
      .set('Authorization', owner)
      .send({})
      .expect(201);
    expect((await db.task.findUniqueOrThrow({ where: { id: authTask } })).priority).toBe('URGENT');
    await api()
      .post(approval + '/execute')
      .set('Authorization', owner)
      .send({})
      .expect(400);
  });

  it('keeps dismissed suggestions dismissed and discards a computation overtaken by an edit', async () => {
    const found = await api()
      .get(path() + '/duplicates')
      .set('Authorization', owner)
      .expect(200);
    const id = found.body.items[0].id as string;
    await api()
      .patch(path() + `/insights/${id}`)
      .set('Authorization', owner)
      .send({ status: 'DISMISSED', feedback: 'Separate rollout tracks' })
      .expect(200);
    await ingest('task.updated', authTask);
    const first = await claim();
    const service = app.get(DuplicatesService);
    const original = service.compare.bind(service);
    const hook = jest.spyOn(service, 'compare').mockImplementationOnce(async (...args) => {
      await api()
        .patch(`/v1/comments/${commentId}`)
        .set('Authorization', owner)
        .send({ version: 1, content: 'Authentication is ready. No delay.' })
        .expect(200);
      await ingest('comment.updated', commentId);
      return original(...args);
    });
    try {
      expect(await app.get(JobsService).execute(first)).toEqual({ stale: true });
    } finally {
      hook.mockRestore();
    }
    await app.get(JobsService).execute(await claim());
    const updated = await api().get(path()).set('Authorization', owner).expect(200);
    expect(updated.body.snapshot.impacts).toHaveLength(0);
    expect((await db.workspaceInsight.findUniqueOrThrow({ where: { id } })).status).toBe(
      'DISMISSED',
    );
    expect(
      (
        await db.workspaceInsight.findFirstOrThrow({
          where: { tenantId, key: `impact:${authTask}` },
        })
      ).present,
    ).toBe(false);

    const root = await db.task.findUniqueOrThrow({ where: { id: authTask } });
    const nextDue = new Date(root.dueDate!.getTime() + 3 * 3600000);
    await api()
      .patch(`/v1/tasks/${authTask}`)
      .set('Authorization', owner)
      .send({ version: root.version, dueDate: nextDue.toISOString() })
      .expect(200);
    await ingest('task.updated', authTask);
    await app.get(JobsService).execute(await claim());
    const estimate = await api()
      .get(path() + `/impact/${authTask}`)
      .set('Authorization', owner)
      .expect(200);
    expect(estimate.body.impact.delayHours).toBeCloseTo(11, 1);
  });
});
