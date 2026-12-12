import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public';
process.env.JWT_SECRET = 'e2e-jwt-secret-at-least-32-characters-long';
process.env.JWT_ISSUER = 'nexora-api';
process.env.JWT_AUDIENCE = 'nexora-clients';
process.env.RATE_LIMIT_MAX = '1000';
delete process.env.REDIS_URL;
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

describe('Phase 3: Projects, Tasks, Optimistic Concurrency & Dependency Graph (E2E)', () => {
  let app: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p3-ownera.${runId}@nexora.dev`;
  const viewerAEmail = `p3-viewera.${runId}@nexora.dev`;
  const memberAEmail = `p3-membera.${runId}@nexora.dev`;
  const ownerBEmail = `p3-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let viewerAToken = '';
  let memberAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let viewerAUserId = '';
  let memberAUserId = '';

  let projectAId = '';
  let projectBetaId = '';
  let projectBId = '';
  let task1Id = '';
  let task2Id = '';
  let task3Id = '';
  let taskBId = '';
  let dep12Id = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    const env = app.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(app, env);
    await app.init();

    prisma = app.get(PrismaService);

    // Setup Tenant A Owner
    const regA = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Owner A',
        tenantName: `P3 Tenant A ${runId}`,
      })
      .expect(201);
    ownerAToken = regA.body.accessToken;
    tenantAId = regA.body.activeTenant.id;

    // Setup Tenant B Owner
    const regB = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerBEmail,
        password: 'Password123!',
        name: 'Owner B',
        tenantName: `P3 Tenant B ${runId}`,
      })
      .expect(201);
    ownerBToken = regB.body.accessToken;
    tenantBId = regB.body.activeTenant.id;

    // Setup Viewer A & Member A in Tenant A
    const regViewer = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: viewerAEmail, password: 'Password123!', name: 'Viewer A' })
      .expect(201);
    viewerAUserId = regViewer.body.user.id;

    await request(app.getHttpServer())
      .post('/v1/memberships')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ email: viewerAEmail, role: 'VIEWER' })
      .expect(201);

    const loginViewer = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: viewerAEmail, password: 'Password123!', tenantId: tenantAId })
      .expect(200);
    viewerAToken = loginViewer.body.accessToken;

    const regMember = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: memberAEmail, password: 'Password123!', name: 'Member A' })
      .expect(201);
    memberAUserId = regMember.body.user.id;

    await request(app.getHttpServer())
      .post('/v1/memberships')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ email: memberAEmail, role: 'MEMBER' })
      .expect(201);

    const loginMember = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: memberAEmail, password: 'Password123!', tenantId: tenantAId })
      .expect(200);
    memberAToken = loginMember.body.accessToken;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.tenant
        .deleteMany({ where: { id: { in: [tenantAId, tenantBId].filter(Boolean) } } })
        .catch(() => undefined);
      await prisma.user
        .deleteMany({
          where: {
            email: {
              in: [ownerAEmail, viewerAEmail, memberAEmail, ownerBEmail],
            },
          },
        })
        .catch(() => undefined);
    }
    await app.close();
  });

  it('enforces project authorization, CRUD, optimistic concurrency, archive & restore', async () => {
    // VIEWER cannot create project
    await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ name: 'Unauthorized Project' })
      .expect(403);

    // Owner A creates Project A1 & A2 for pagination test
    const projRes1 = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Project Alpha', description: 'Main project' })
      .expect(201);
    projectAId = projRes1.body.id;
    expect(projRes1.body.version).toBe(1);

    const projBeta = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Project Beta' })
      .expect(201);
    projectBetaId = projBeta.body.id;

    // Owner B creates Project B
    const projResB = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ name: 'Project B' })
      .expect(201);
    projectBId = projResB.body.id;

    // Cursor pagination
    const page1 = await request(app.getHttpServer())
      .get('/v1/projects?limit=1')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.hasMore).toBe(true);
    expect(page1.body.nextCursor).toBeDefined();

    const page2 = await request(app.getHttpServer())
      .get(`/v1/projects?limit=1&cursor=${page1.body.nextCursor}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);

    // Member A is not a project member yet -> cannot read Project A
    await request(app.getHttpServer())
      .get(`/v1/projects/${projectAId}`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .expect(403);

    // Owner A adds Member A as EDITOR and Viewer A as VIEWER
    await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ userId: memberAUserId, role: 'EDITOR' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ userId: viewerAUserId, role: 'VIEWER' })
      .expect(201);

    // Now Member A can read Project A
    await request(app.getHttpServer())
      .get(`/v1/projects/${projectAId}`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .expect(200);

    // Optimistic concurrency on project update
    const updRes = await request(app.getHttpServer())
      .patch(`/v1/projects/${projectAId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ version: 1, name: 'Project Alpha Updated', status: 'ACTIVE' })
      .expect(200);
    expect(updRes.body.version).toBe(2);

    // Stale version fails with 409
    const staleRes = await request(app.getHttpServer())
      .patch(`/v1/projects/${projectAId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ version: 1, name: 'Stale Update' })
      .expect(409);
    expect(staleRes.body.error.code).toBe('VERSION_CONFLICT');

    // Archive & restore
    const archRes = await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/archive`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ version: 2 })
      .expect(201);
    expect(archRes.body.status).toBe('ARCHIVED');
    expect(archRes.body.version).toBe(3);

    const restoreRes = await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/restore`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ version: 3 })
      .expect(201);
    expect(restoreRes.body.status).toBe('ACTIVE');
    expect(restoreRes.body.version).toBe(4);
  });

  it('enforces task authorization, subtasks, optimistic concurrency, and cross-tenant isolation', async () => {
    // VIEWER cannot create task
    await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ projectId: projectAId, title: 'Forbidden Task' })
      .expect(403);

    // Member A (EDITOR on Project A) creates tasks
    const t1 = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({
        projectId: projectAId,
        title: 'Task 1',
        priority: 'HIGH',
        dueDate: '2026-12-01T00:00:00.000Z',
      })
      .expect(201);
    task1Id = t1.body.id;

    const t2 = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({
        projectId: projectAId,
        title: 'Task 2',
        parentTaskId: task1Id,
      })
      .expect(201);
    task2Id = t2.body.id;

    const t3 = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({
        projectId: projectAId,
        title: 'Task 3',
      })
      .expect(201);
    task3Id = t3.body.id;

    // Owner B creates Task B in Tenant B
    const tB = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ projectId: projectBId, title: 'Tenant B Task' })
      .expect(201);
    taskBId = tB.body.id;

    // Task 1 read includes subtask Task 2
    const getT1 = await request(app.getHttpServer())
      .get(`/v1/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);
    expect(getT1.body.subtasks).toHaveLength(1);
    expect(getT1.body.subtasks[0].id).toBe(task2Id);

    // Assign and update status with optimistic concurrency
    const assigned = await request(app.getHttpServer())
      .patch(`/v1/tasks/${task1Id}/assign`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ version: 1, assigneeId: memberAUserId })
      .expect(200);
    expect(assigned.body.version).toBe(2);
    expect(assigned.body.assigneeId).toBe(memberAUserId);

    // Stale version fails with 409
    const staleTask = await request(app.getHttpServer())
      .patch(`/v1/tasks/${task1Id}/status`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ version: 1, status: 'IN_PROGRESS' })
      .expect(409);
    expect(staleTask.body.error.code).toBe('VERSION_CONFLICT');

    // Cross-tenant isolation: Tenant A cannot read Tenant B's project or task
    await request(app.getHttpServer())
      .get(`/v1/projects/${projectBId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/v1/tasks/${taskBId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(403);
  });

  it('enforces dependency creation, duplicate rejection, cycle prevention, traversal, and impact analysis', async () => {
    // T1 BLOCKS T2
    const dep1 = await request(app.getHttpServer())
      .post(`/v1/tasks/${task1Id}/dependencies`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ targetTaskId: task2Id, dependencyType: 'BLOCKS' })
      .expect(201);
    dep12Id = dep1.body.id;

    // Duplicate dependency rejected with 409
    const dupRes = await request(app.getHttpServer())
      .post(`/v1/tasks/${task1Id}/dependencies`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ targetTaskId: task2Id, dependencyType: 'BLOCKS' })
      .expect(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_DEPENDENCY');

    // T2 BLOCKS T3
    await request(app.getHttpServer())
      .post(`/v1/tasks/${task2Id}/dependencies`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ targetTaskId: task3Id, dependencyType: 'BLOCKS' })
      .expect(201);

    // Cycle T3 BLOCKS T1 rejected with 409
    const cycleRes = await request(app.getHttpServer())
      .post(`/v1/tasks/${task3Id}/dependencies`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ targetTaskId: task1Id, dependencyType: 'BLOCKS' })
      .expect(409);
    expect(cycleRes.body.error.code).toBe('DEPENDENCY_CYCLE_DETECTED');
    expect(cycleRes.body.error.details.cyclePath).toBeDefined();

    // Cross-tenant dependency attempt rejected with 403
    await request(app.getHttpServer())
      .post(`/v1/tasks/${task1Id}/dependencies`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ targetTaskId: taskBId, dependencyType: 'BLOCKS' })
      .expect(403);

    // Upstream traversal from T3 -> [T2, T1]
    const upstreamRes = await request(app.getHttpServer())
      .get(`/v1/tasks/${task3Id}/dependencies`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);
    expect(upstreamRes.body.upstream.taskIds).toEqual([task2Id, task1Id]);

    // Downstream traversal from T1 -> [T2, T3]
    const downstreamRes = await request(app.getHttpServer())
      .get(`/v1/tasks/${task1Id}/dependents`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);
    expect(downstreamRes.body.downstream.taskIds).toEqual([task2Id, task3Id]);

    // Impact analysis from T1
    const impactRes = await request(app.getHttpServer())
      .get(`/v1/tasks/${task1Id}/impact`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);
    expect(impactRes.body.directBlockedCount).toBe(1);
    expect(impactRes.body.totalImpactedCount).toBe(2);
    expect(impactRes.body.maxDepth).toBe(2);
    expect(impactRes.body.topologicalOrder).toEqual([task1Id, task2Id, task3Id]);

    // Project topological order
    const topoRes = await request(app.getHttpServer())
      .get(`/v1/tasks/project/${projectAId}/topological-order`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(200);
    expect(topoRes.body.hasCycle).toBe(false);
    expect(topoRes.body.order).toEqual([task1Id, task2Id, task3Id]);

    // Remove dependency
    await request(app.getHttpServer())
      .delete(`/v1/tasks/${task1Id}/dependencies/${dep12Id}`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .expect(200);

    // Self dependency is rejected with 400
    const selfDep = await request(app.getHttpServer())
      .post(`/v1/tasks/${task1Id}/dependencies`)
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ targetTaskId: task1Id, dependencyType: 'BLOCKS' })
      .expect(400);
    expect(selfDep.body.error.code).toBe('SELF_DEPENDENCY_FORBIDDEN');

    // Cross-project dependency within same tenant is rejected with 400
    const betaTask = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ projectId: projectBetaId, title: 'Beta Task' })
      .expect(201);

    const crossProjDep = await request(app.getHttpServer())
      .post(`/v1/tasks/${task1Id}/dependencies`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ targetTaskId: betaTask.body.id, dependencyType: 'BLOCKS' })
      .expect(400);
    expect(crossProjDep.body.error.code).toBe('CROSS_PROJECT_DEPENDENCY_FORBIDDEN');

    // Demoting the last project owner is rejected with 400
    const membersA = await request(app.getHttpServer())
      .get(`/v1/projects/${projectAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    const ownerMember = membersA.body.find((m: { role: string }) => m.role === 'OWNER');

    const demoteOwner = await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ userId: ownerMember.userId, role: 'EDITOR' })
      .expect(400);
    expect(demoteOwner.body.error.code).toBe('LAST_PROJECT_OWNER_PROTECTED');

    // Removing the last project owner is rejected with 400
    const removeOwner = await request(app.getHttpServer())
      .delete(`/v1/projects/${projectAId}/members/${ownerMember.userId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);
    expect(removeOwner.body.error.code).toBe('LAST_PROJECT_OWNER_PROTECTED');
  });
  it('allows only one concurrent mutation against the same task version', async () => {
    const task = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ projectId: projectAId, title: 'Concurrent launch task' })
      .expect(201);
    const taskId = task.body.id as string;
    const version = task.body.version as number;
    const update = (description: string) =>
      request(app.getHttpServer())
        .patch(`/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ version, description });
    const results = await Promise.all([
      update('First proposed revision'),
      update('Second proposed revision'),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const winner = results.find((result) => result.status === 200)!;
    expect(await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).toMatchObject({
      tenantId: tenantAId,
      version: version + 1,
      description: winner.body.description,
    });
    expect(
      await prisma.outboxEvent.count({
        where: {
          tenantId: tenantAId,
          aggregateId: taskId,
          eventType: 'task.updated',
        },
      }),
    ).toBe(1);
  });

  it('serializes opposite dependency inserts for one project', async () => {
    const create = (title: string) =>
      request(app.getHttpServer())
        .post('/v1/tasks')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ projectId: projectAId, title })
        .expect(201);
    const [left, right] = await Promise.all([create('Left'), create('Right')]);
    const link = (source: string, target: string) =>
      request(app.getHttpServer())
        .post(`/v1/tasks/${source}/dependencies`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ targetTaskId: target, dependencyType: 'BLOCKS' });
    const results = await Promise.all([
      link(left.body.id, right.body.id),
      link(right.body.id, left.body.id),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(results.find((result) => result.status === 409)?.body.error.code).toBe(
      'DEPENDENCY_CYCLE_DETECTED',
    );
  });
  it('creates project milestones, clears dates and scopes the project activity feed', async () => {
    const milestone = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        projectId: projectAId,
        title: 'Release milestone',
        isMilestone: true,
        dueDate: '2099-01-01T00:00:00.000Z',
      })
      .expect(201);
    expect(milestone.body.isMilestone).toBe(true);
    await request(app.getHttpServer())
      .patch(`/v1/tasks/${milestone.body.id}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ version: milestone.body.version, dueDate: null, assigneeId: null })
      .expect(200)
      .expect(({ body }) => expect(body.dueDate).toBeNull());
    const own = await request(app.getHttpServer())
      .get('/v1/activities')
      .query({ projectId: projectAId })
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(own.body.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ entityId: milestone.body.id })]),
    );
    const other = await request(app.getHttpServer())
      .get('/v1/activities')
      .query({ projectId: projectAId })
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(200);
    expect(other.body.items).toEqual([]);
  });
});
