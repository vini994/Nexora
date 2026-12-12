import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
process.env.JWT_SECRET = 'e2e-jwt-secret-at-least-32-characters-long';
process.env.JWT_ISSUER = 'nexora-api';
process.env.JWT_AUDIENCE = 'nexora-clients';
process.env.RATE_LIMIT_MAX = '1000';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

describe('Phase 4: Comments, Activities, Sanitization & Permissions (E2E)', () => {
  let app: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p4-ownera.${runId}@nexora.dev`;
  const memberAEmail = `p4-membera.${runId}@nexora.dev`;
  const viewerAEmail = `p4-viewera.${runId}@nexora.dev`;
  const ownerBEmail = `p4-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let memberAToken = '';
  let viewerAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';

  let projectAId = '';
  let taskAId = '';
  let commentAId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    const env = app.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(app, env);
    await app.init();

    prisma = app.get(PrismaService);

    // 1. Setup Tenant A
    const regA = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Owner A',
        tenantName: `Tenant Alpha ${runId}`,
      })
      .expect(201);

    ownerAToken = regA.body.accessToken;
    tenantAId = regA.body.activeTenant.id;

    // Create Project A & Task A
    const projARes = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({ name: 'Project Alpha' })
      .expect(201);
    projectAId = projARes.body.id;

    const taskARes = await request(app.getHttpServer())
      .post('/v1/tasks')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({ projectId: projectAId, title: 'Task Alpha 1' })
      .expect(201);
    taskAId = taskARes.body.id;

    // Register member and viewer in Tenant A
    const regMember = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: memberAEmail,
        password: 'Password123!',
        name: 'Member A',
        tenantName: `Temp Member Tenant ${runId}`,
      })
      .expect(201);

    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        userId: regMember.body.user.id,
        role: 'MEMBER',
        status: 'ACTIVE',
      },
    });

    const loginMember = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: memberAEmail, password: 'Password123!', tenantId: tenantAId })
      .expect(200);
    memberAToken = loginMember.body.accessToken;

    const regViewer = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: viewerAEmail,
        password: 'Password123!',
        name: 'Viewer A',
        tenantName: `Temp Viewer Tenant ${runId}`,
      })
      .expect(201);

    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        userId: regViewer.body.user.id,
        role: 'VIEWER',
        status: 'ACTIVE',
      },
    });

    const loginViewer = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: viewerAEmail, password: 'Password123!', tenantId: tenantAId })
      .expect(200);
    viewerAToken = loginViewer.body.accessToken;

    // Add memberA to Project A as COMMENTER
    await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({ userId: regMember.body.user.id, role: 'COMMENTER' })
      .expect(201);

    // Add viewerA to Project A as VIEWER
    await request(app.getHttpServer())
      .post(`/v1/projects/${projectAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({ userId: regViewer.body.user.id, role: 'VIEWER' })
      .expect(201);

    // 2. Setup Tenant B
    const regB = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerBEmail,
        password: 'Password123!',
        name: 'Owner B',
        tenantName: `Tenant Beta ${runId}`,
      })
      .expect(201);

    ownerBToken = regB.body.accessToken;
    tenantBId = regB.body.activeTenant.id;

    await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('x-tenant-id', tenantBId)
      .send({ name: 'Project Beta' })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Comment Permissions & Sanitization', () => {
    it('should create comment and sanitize HTML content', async () => {
      const malicious =
        'Hello <b>World</b><script>alert("hack")</script><a href="javascript:alert(1)">Click</a>';

      const res = await request(app.getHttpServer())
        .post('/v1/comments')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          entityType: 'TASK',
          entityId: taskAId,
          content: malicious,
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.content).not.toContain('<script>');
      expect(res.body.content).not.toContain('alert("hack")');
      expect(res.body.content).not.toContain('javascript:');
      expect(res.body.content).toContain('<b>World</b>');
      commentAId = res.body.id;
    });

    it('should reject comment if content is empty or only malicious tags', async () => {
      await request(app.getHttpServer())
        .post('/v1/comments')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          entityType: 'TASK',
          entityId: taskAId,
          content: '<script>alert("only code")</script>',
        })
        .expect(400);
    });

    it('should allow commenter member to create comment on assigned project task', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/comments')
        .set('Authorization', `Bearer ${memberAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          entityType: 'TASK',
          entityId: taskAId,
          content: 'Member comment on task',
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
    });

    it('should forbid viewer role from creating comments', async () => {
      await request(app.getHttpServer())
        .post('/v1/comments')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          entityType: 'TASK',
          entityId: taskAId,
          content: 'Viewer trying to comment',
        })
        .expect(403);
    });

    it('should list comments for authorized viewers and members', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/comments')
        .query({ entityType: 'TASK', entityId: taskAId })
        .set('Authorization', `Bearer ${viewerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      expect(res.body.items).toBeInstanceOf(Array);
      expect(res.body.items.length).toBeGreaterThanOrEqual(2);
    });

    it('should enforce optimistic concurrency version on comment update', async () => {
      // Stale version should return 409
      await request(app.getHttpServer())
        .patch(`/v1/comments/${commentAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({ content: 'Updated content', version: 999 })
        .expect(409);

      // Current version should succeed
      const res = await request(app.getHttpServer())
        .patch(`/v1/comments/${commentAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({ content: 'Updated content safely', version: 1 })
        .expect(200);

      expect(res.body.version).toBe(2);
      expect(res.body.content).toBe('Updated content safely');
    });

    it('should forbid non-author non-admin from updating another users comment', async () => {
      await request(app.getHttpServer())
        .patch(`/v1/comments/${commentAId}`)
        .set('Authorization', `Bearer ${memberAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({ content: 'Sneaky edit', version: 2 })
        .expect(403);
    });
  });

  it('scopes reply parents and reactions to their authorized tenant and entity', async () => {
    const http = request(app.getHttpServer());
    const create = (
      token: string,
      entityType: string,
      entityId: string,
      content: string,
      parentId?: string,
    ) =>
      http
        .post('/v1/comments')
        .set('Authorization', `Bearer ${token}`)
        .send({ entityType, entityId, content, parentId });
    const parent = (await create(ownerAToken, 'TASK', taskAId, 'Phase 25 thread').expect(201)) as {
      body: { id: string };
    };
    const reply = (await create(
      memberAToken,
      'TASK',
      taskAId,
      'Reply to Phase 25',
      parent.body.id,
    ).expect(201)) as { body: { id: string; parentId: string } };
    expect(reply.body.parentId).toBe(parent.body.id);
    await create(ownerAToken, 'PROJECT', projectAId, 'Invalid thread', parent.body.id).expect(404);
    const path = `/v1/comments/${reply.body.id}/reactions/like`;
    await http.put(path).set('Authorization', `Bearer ${ownerBToken}`).expect(404);
    await http.put(path).set('Authorization', `Bearer ${viewerAToken}`).expect(403);
    await Promise.all(
      [1, 2].map(() => http.put(path).set('Authorization', `Bearer ${memberAToken}`).expect(200)),
    );
    const read = (token: string) =>
      http
        .get('/v1/comments')
        .query({ entityType: 'TASK', entityId: taskAId })
        .set('Authorization', `Bearer ${token}`)
        .expect(200) as PromiseLike<{ body: { items: { id: string; reactions: unknown[] }[] } }>;
    expect(
      (await read(memberAToken)).body.items.find((item) => item.id === reply.body.id)?.reactions,
    ).toEqual([{ emoji: 'like', count: 1, selected: true }]);
    expect(
      (await read(ownerAToken)).body.items.find((item) => item.id === reply.body.id)?.reactions,
    ).toEqual([{ emoji: 'like', count: 1, selected: false }]);
    await http.delete(path).set('Authorization', `Bearer ${memberAToken}`).expect(200);
    expect(
      (await read(ownerAToken)).body.items.find((item) => item.id === reply.body.id)?.reactions,
    ).toEqual([]);
  });

  describe('Cross-Tenant Isolation for Comments & Activities', () => {
    it('should forbid cross-tenant comment creation', async () => {
      // Owner B attempts to comment on Task A (Tenant A)
      await request(app.getHttpServer())
        .post('/v1/comments')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .send({
          entityType: 'TASK',
          entityId: taskAId,
          content: 'Cross tenant attack',
        })
        .expect(404);
    });

    it('should forbid cross-tenant comment retrieval', async () => {
      await request(app.getHttpServer())
        .get('/v1/comments')
        .query({ entityType: 'TASK', entityId: taskAId })
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(404);
    });

    it('filters project activity by the current project grant', async () => {
      const privateProject = await request(app.getHttpServer())
        .post('/v1/projects')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ name: 'Private audit project' })
        .expect(201);
      const response = await request(app.getHttpServer())
        .get('/v1/activities')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .query({ entityType: 'PROJECT', entityId: privateProject.body.id })
        .expect(200);
      expect(response.body.items).toEqual([]);
      const visible = await request(app.getHttpServer())
        .get('/v1/activities')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .query({ entityType: 'TASK', entityId: taskAId })
        .expect(200);
      expect(visible.body.items.length).toBeGreaterThan(0);
    });

    it('should list activities strictly scoped to tenant', async () => {
      const resA = await request(app.getHttpServer())
        .get('/v1/activities')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      expect(resA.body.items).toBeInstanceOf(Array);
      for (const item of resA.body.items) {
        expect(item.tenantId).toBe(tenantAId);
      }

      const resB = await request(app.getHttpServer())
        .get('/v1/activities')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(200);

      expect(resB.body.items).toBeInstanceOf(Array);
      for (const item of resB.body.items) {
        expect(item.tenantId).toBe(tenantBId);
      }
    });
  });
});
