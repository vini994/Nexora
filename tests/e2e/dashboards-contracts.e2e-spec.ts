import type { INestApplication } from '@nestjs/common';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { APP_ENV_TOKEN, validateEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import request from 'supertest';
import { NexoraApiClient } from '../../packages/api-client/src';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

describe('Phase 20 dashboard and client contracts', () => {
  const env = validateEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    STORAGE_DRIVER: 'memory',
    SWAGGER_ENABLED: true,
    JWT_SECRET: randomUUID() + randomUUID(),
  });
  let app: INestApplication;
  let db: PrismaService;
  let tenantId: string,
    otherTenantId: string,
    privateProject: string,
    visibleProject: string,
    visibleTask: string;
  let owner: string, manager: string, outsider: string;
  const api = () => request(app.getHttpServer());
  const authorization = (token: string) => `Bearer ${token}`;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_ENV_TOKEN)
      .useValue(env)
      .compile();
    app = module.createNestApplication();
    configureApiApp(app, env);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    const register = async (hasTenant = true) =>
      (
        await api()
          .post('/v1/auth/register')
          .send({
            name: 'Dashboard fixture user',
            email: `${randomUUID()}@example.test`,
            password: 'Local fixture strong password',
            ...(hasTenant ? { tenantName: `Dashboard ${randomUUID()}` } : {}),
          })
          .expect(201)
      ).body as { user: { id: string }; activeTenant: { id: string }; accessToken: string };
    const tenant = await register();
    const foreign = await register();
    const member = await register(false);
    tenantId = tenant.activeTenant.id;
    otherTenantId = foreign.activeTenant.id;
    owner = tenant.accessToken;
    outsider = foreign.accessToken;
    await db.membership.create({
      data: { tenantId, userId: member.user.id, role: 'MANAGER', status: 'ACTIVE' },
    });
    manager = (
      await api()
        .post('/v1/auth/switch-tenant')
        .set('Authorization', authorization(member.accessToken))
        .send({ tenantId })
        .expect(200)
    ).body.accessToken as string;
    const projects = await Promise.all([
      db.project.create({
        data: {
          tenantId,
          name: 'Visible launch',
          slug: 'launch',
          ownerId: tenant.user.id,
          createdBy: tenant.user.id,
          members: { create: { userId: member.user.id, role: 'EDITOR' } },
        },
      }),
      db.project.create({
        data: {
          tenantId,
          name: 'Restricted acquisition',
          slug: 'restricted',
          ownerId: tenant.user.id,
          createdBy: tenant.user.id,
        },
      }),
      db.project.create({
        data: {
          tenantId: otherTenantId,
          name: 'Foreign workspace plan',
          slug: 'foreign',
          ownerId: foreign.user.id,
          createdBy: foreign.user.id,
        },
      }),
    ]);
    visibleProject = projects[0].id;
    privateProject = projects[1].id;
    await db.meeting.createMany({
      data: [
        { projectId: visibleProject, title: 'Launch review' },
        { projectId: visibleProject, title: 'Launch handoff' },
        { projectId: privateProject, title: 'Launch acquisition' },
      ].map((meeting) => ({
        ...meeting,
        tenantId,
        createdBy: member.user.id,
        scheduledAt: new Date(Date.now() + 3600000),
      })),
    });
    const deadline = new Date(Date.now() - 3600000);
    const task = (projectId: string, title: string, isMilestone = false) =>
      db.task.create({
        data: {
          tenantId,
          projectId,
          title,
          isMilestone,
          dueDate: deadline,
          assigneeId: member.user.id,
          createdBy: tenant.user.id,
        },
      });
    const start = await task(visibleProject, 'Launch authentication');
    const milestone = await task(visibleProject, 'Release milestone', true);
    visibleTask = start.id;
    await task(privateProject, 'Restricted assignment');
    await db.taskDependency.create({
      data: {
        tenantId,
        sourceTaskId: start.id,
        targetTaskId: milestone.id,
        dependencyType: 'BLOCKS',
        createdBy: tenant.user.id,
      },
    });
    await db.projectRiskAnalysis.createMany({
      data: [
        {
          tenantId,
          projectId: visibleProject,
          overallScore: 71,
          overallSeverity: 'HIGH',
          signals: {},
          risks: [],
        },
        {
          tenantId,
          projectId: privateProject,
          overallScore: 99,
          overallSeverity: 'CRITICAL',
          signals: {},
          risks: [],
        },
      ],
    });
    await db.aiUsageRecord.createMany({
      data: [
        {
          tenantId,
          userId: member.user.id,
          provider: 'local',
          model: 'fixture',
          operation: 'test',
          totalTokens: 15,
          estimatedCost: '0.123456',
        },
        {
          tenantId,
          userId: tenant.user.id,
          provider: 'local',
          model: 'fixture',
          operation: 'test',
          totalTokens: 200,
          estimatedCost: '0.200000',
        },
      ],
    });
    const run = await db.agentRun.create({
      data: {
        tenantId,
        projectId: visibleProject,
        userId: tenant.user.id,
        title: 'Visible agent',
        prompt: 'Test only',
        status: 'WAITING_FOR_APPROVAL',
      },
    });
    const hiddenRun = await db.agentRun.create({
      data: {
        tenantId,
        projectId: privateProject,
        userId: tenant.user.id,
        title: 'Hidden agent',
        prompt: 'Test only',
        status: 'WAITING_FOR_APPROVAL',
      },
    });
    const expiry = new Date(Date.now() + 3600000);
    await db.agentApproval.createMany({
      data: [run.id, hiddenRun.id].map((agentRunId) => ({
        tenantId,
        agentRunId,
        toolName: 'create_task',
        input: {},
        inputHash: '0'.repeat(64),
        riskLevel: 'HIGH',
        expiresAt: expiry,
      })),
    });
    await api()
      .post('/v1/comments')
      .set('Authorization', authorization(owner))
      .send({
        entityType: 'TASK',
        entityId: visibleTask,
        content: 'Review launch',
        mentionedUserIds: [member.user.id],
      })
      .expect(201);
    await api()
      .post('/v1/comments')
      .set('Authorization', authorization(owner))
      .send({
        entityType: 'PROJECT',
        entityId: privateProject,
        content: 'Restricted mention',
        mentionedUserIds: [member.user.id],
      })
      .expect(201);
  });

  afterAll(async () => {
    if (db && tenantId && otherTenantId)
      await db.tenant.deleteMany({ where: { id: { in: [tenantId, otherTenantId] } } });
    await app?.close();
  });

  it('scopes tenant aggregates, approval inbox, personal work, and AI totals to authorized resources', async () => {
    const client = new NexoraApiClient({ origin: await app.getUrl(), accessToken: manager });
    const snapshot = await client.request('DashboardController_tenant');
    expect(snapshot.taskCounts).toMatchObject({ total: 1, overdue: 1 });
    expect(snapshot.projects.items.map((project) => project.id)).toEqual([visibleProject]);
    expect(snapshot.highRisk?.map((project) => project.id)).toEqual([visibleProject]);
    expect(snapshot.pendingApprovalCount).toBe(1);
    expect((await client.request('DashboardController_approvals')).items).toHaveLength(1);
    expect(
      (await client.request('DashboardController_runs')).items.map((run) => run.projectId),
    ).toEqual([visibleProject]);
    const work = await client.request('DashboardController_work');
    expect(work.tasks.items.map((task) => task.id)).toEqual([visibleTask]);
    expect(work.meetings).toHaveLength(2);
    expect(work.meetings.every((meeting) => meeting.projectId === visibleProject)).toBe(true);
    expect(work.mentions).toHaveLength(1);
    expect(work.mentions[0]?.projectId).toBe(visibleProject);
    expect((await client.request('DashboardController_usage')).estimatedCost).toEqual({
      currency: 'USD',
      amount: '0.123456',
    });
    client.setAccessToken(owner);
    expect((await client.request('DashboardController_usage')).tokens).toBe(215);
    client.setAccessToken(outsider);
    expect((await client.request('DashboardController_tenant')).taskCounts.total).toBe(0);
  });

  it('paginates graph and project lists with valid filters and rejects foreign or stale cursors', async () => {
    const client = new NexoraApiClient({ origin: await app.getUrl(), accessToken: owner });
    const first = await client.request('DashboardController_projects', {
      query: { limit: 1, sort: 'oldest' },
    });
    expect(first.nextCursor).toEqual(first.items[0]?.id);
    const next = await client.request('DashboardController_projects', {
      query: { limit: 1, sort: 'oldest', cursor: first.nextCursor! },
    });
    expect(next.items[0]?.id).not.toBe(first.items[0]?.id);
    expect(next.nextCursor).toBeNull();
    const overview = await client.request('DashboardController_project', {
      path: { projectId: visibleProject },
    });
    expect(overview.milestones.items[0]?.isMilestone).toBe(true);
    expect(overview.completion.total).toBe(1);
    expect(overview.graph.edges.items[0]?.sourceTaskId).toBe(visibleTask);
    const graph = await client.request('DashboardController_graph', {
      path: { projectId: visibleProject },
      query: { limit: 1, kind: 'nodes' },
    });
    expect(graph.nextCursor).toBeTruthy();
    client.setAccessToken(manager);
    await expect(
      client.request('DashboardController_projects', { query: { cursor: privateProject } }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_CURSOR', requestId: expect.any(String) });
    await expect(
      client.request('DashboardController_project', { path: { projectId: privateProject } }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('uses scoped cursor and search for existing meeting and task lists', async () => {
    const client = new NexoraApiClient({ origin: await app.getUrl(), accessToken: manager });
    const query = { q: 'launch', limit: 1, sort: 'oldest' as const };
    const first = await client.request('MeetingsController_list', { query });
    expect(first.total).toBe(2);
    expect(first.nextCursor).toBe(first.items[0]?.id);
    const second = await client.request('MeetingsController_list', {
      query: { ...query, cursor: first.nextCursor! },
    });
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    expect(second.nextCursor).toBeNull();
    await expect(
      client.request('MeetingsController_list', {
        query: { ...query, q: 'restricted', cursor: first.nextCursor! },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CURSOR' });
    const tasks = await client.request('TasksController_list', { query });
    expect(tasks.items.map((task) => task.id)).toEqual([visibleTask]);
  });

  it('publishes schemas across operations and emits field-validation details with a request ID', async () => {
    const res = await api().get('/docs-json').expect(200);
    const paths = res.body.paths as Record<
      string,
      Record<
        string,
        {
          operationId: string;
          responses: Record<string, { content?: unknown }>;
        }
      >
    >;
    const operations = Object.values(paths).flatMap((path) => Object.values(path));
    expect(operations.length).toBeGreaterThan(80);
    expect(new Set(operations.map((operation) => operation.operationId)).size).toBe(
      operations.length,
    );
    for (const operation of operations) {
      expect(operation.responses.default?.content).toBeDefined();
      const status = Object.keys(operation.responses).find((code) => code.startsWith('2'));
      expect(status).toBeDefined();
      if (status !== '204') expect(operation.responses[status!]?.content).toBeDefined();
    }
    expect(res.body.paths['/v1/comments'].post.requestBody).toBeDefined();
    const error = await api()
      .get('/v1/dashboards/projects?limit=0')
      .set('Authorization', authorization(owner))
      .set('X-Request-Id', 'dashboard-bad-page')
      .expect(400);
    expect(error.get('x-request-id')).toBe('dashboard-bad-page');
    expect(error.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      validation: [{ field: 'limit', constraints: expect.any(Array) }],
    });
  });
});
