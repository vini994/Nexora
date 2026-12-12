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
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

describe('Phase 2: Auth, Tenants, Memberships, RBAC & Tenant Isolation (E2E)', () => {
  let app: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `OwnerA.${runId}@Nexora.DEV`;
  const memberAEmail = `membera.${runId}@nexora.dev`;
  const ownerBEmail = `ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let memberAToken = '';
  let ownerBToken = '';
  let tenantAId = '';
  let tenantBId = '';
  let memberAMembershipId = '';
  let ownerBMembershipId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    const env = app.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(app, env);
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.tenant
        .deleteMany({
          where: { id: { in: [tenantAId, tenantBId].filter(Boolean) } },
        })
        .catch(() => undefined);
      await prisma.user
        .deleteMany({
          where: {
            email: {
              in: [
                ownerAEmail.toLowerCase(),
                memberAEmail.toLowerCase(),
                ownerBEmail.toLowerCase(),
              ],
            },
          },
        })
        .catch(() => undefined);
    }
    await app.close();
  });

  it('registers Tenant A Owner with normalized email and Tenant B Owner', async () => {
    const resA = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Owner A',
        tenantName: `Tenant A ${runId}`,
      })
      .expect(201);

    expect(resA.body.user.email).toBe(ownerAEmail.toLowerCase());
    expect(resA.body.user.passwordHash).toBeUndefined();
    expect(resA.body.activeTenant.role).toBe('OWNER');
    ownerAToken = resA.body.accessToken;
    tenantAId = resA.body.activeTenant.id;

    const resB = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerBEmail,
        password: 'Password123!',
        name: 'Owner B',
        tenantName: `Tenant B ${runId}`,
      })
      .expect(201);

    ownerBToken = resB.body.accessToken;
    tenantBId = resB.body.activeTenant.id;

    const membershipsB = await request(app.getHttpServer())
      .get('/v1/memberships')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(200);
    ownerBMembershipId = membershipsB.body[0].id;
  });

  it('rejects missing, invalid, and expired JWTs with 401', async () => {
    await request(app.getHttpServer()).get('/v1/users/me').expect(401);

    await request(app.getHttpServer())
      .get('/v1/users/me')
      .set('Authorization', 'Bearer not-a-valid-jwt')
      .expect(401);

    const expired = jwt.sign(
      { email: ownerAEmail.toLowerCase(), tid: tenantAId },
      process.env.JWT_SECRET!,
      {
        issuer: process.env.JWT_ISSUER,
        audience: process.env.JWT_AUDIENCE,
        subject: randomUUID(),
        expiresIn: '-5s',
      },
    );

    const expiredRes = await request(app.getHttpServer())
      .get('/v1/users/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('allows valid JWT login and user profile update', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({
        email: ownerAEmail.toUpperCase(),
        password: 'Password123!',
      })
      .expect(200);

    expect(loginRes.body.accessToken).toBeDefined();
    ownerAToken = loginRes.body.accessToken;

    const meRes = await request(app.getHttpServer())
      .get('/v1/users/me')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(meRes.body.email).toBe(ownerAEmail.toLowerCase());

    const patchRes = await request(app.getHttpServer())
      .patch('/v1/users/me')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Owner A Updated' })
      .expect(200);
    expect(patchRes.body.name).toBe('Owner A Updated');
  });

  it('prevents arbitrary tenant switching when user has no membership', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/switch-tenant')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ tenantId: tenantBId })
      .expect(403);

    expect(res.body.error.code).toBe('INVALID_TENANT_MEMBERSHIP');
  });

  it('prevents cross-tenant access from Tenant A to Tenant B resources', async () => {
    const tenantRes = await request(app.getHttpServer())
      .get(`/v1/tenants/${tenantBId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(403);
    expect(tenantRes.body.error.code).toBe('CROSS_TENANT_ACCESS_DENIED');

    const membershipRes = await request(app.getHttpServer())
      .patch(`/v1/memberships/${ownerBMembershipId}/role`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ role: 'VIEWER' })
      .expect(403);
    expect(membershipRes.body.error.code).toBe('CROSS_TENANT_ACCESS_DENIED');
  });

  it('enforces RBAC permissions, prevents self-role elevation, and records audit logs', async () => {
    // Register Member A without tenant
    const regMember = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: memberAEmail,
        password: 'Password123!',
        name: 'Member A',
      })
      .expect(201);
    expect(regMember.body.activeTenant).toBeNull();

    // Owner A adds Member A as VIEWER to Tenant A
    const addRes = await request(app.getHttpServer())
      .post('/v1/memberships')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ email: memberAEmail, role: 'VIEWER' })
      .expect(201);
    memberAMembershipId = addRes.body.id;

    // Member A logs in bound to Tenant A
    const memberLogin = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: memberAEmail, password: 'Password123!', tenantId: tenantAId })
      .expect(200);
    memberAToken = memberLogin.body.accessToken;

    // VIEWER cannot manage memberships or read audit logs
    const forbiddenManage = await request(app.getHttpServer())
      .post('/v1/memberships')
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ email: ownerBEmail, role: 'MEMBER' })
      .expect(403);
    expect(forbiddenManage.body.error.code).toBe('FORBIDDEN_PERMISSION');

    const forbiddenAudit = await request(app.getHttpServer())
      .get('/v1/audit-logs')
      .set('Authorization', `Bearer ${memberAToken}`)
      .expect(403);
    expect(forbiddenAudit.body.error.code).toBe('FORBIDDEN_PERMISSION');
    await request(app.getHttpServer())
      .patch('/v1/tenants/current')
      .set('Authorization', `Bearer ${memberAToken}`)
      .send({ name: 'Forbidden rename' })
      .expect(403);

    // Owner A cannot change their own role
    const membershipsA = await request(app.getHttpServer())
      .get('/v1/memberships')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    const ownerAMembership = membershipsA.body.find((m: { role: string }) => m.role === 'OWNER');
    await request(app.getHttpServer())
      .patch(`/v1/memberships/${ownerAMembership.id}/role`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ role: 'ADMIN' })
      .expect(403);

    // Owner A promotes Member A to ADMIN
    const roleChange = await request(app.getHttpServer())
      .patch(`/v1/memberships/${memberAMembershipId}/role`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ role: 'ADMIN' })
      .expect(200);
    expect(roleChange.body.role).toBe('ADMIN');

    // Owner A reads audit logs and verifies membership & role changes were recorded
    const auditRes = await request(app.getHttpServer())
      .get('/v1/audit-logs')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    const actions = (auditRes.body as Array<{ action: string }>).map((a) => a.action);
    expect(actions).toContain('membership.created');
    expect(actions).toContain('membership.role_changed');

    // Invalid audit-logs query limit returns 400 VALIDATION_ERROR (not 500)
    const badLimit = await request(app.getHttpServer())
      .get('/v1/audit-logs?limit=not-a-number')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');

    // Invalid UUID param returns 400
    await request(app.getHttpServer())
      .get('/v1/tenants/not-a-uuid')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);

    // Duplicate email registration returns 409
    const dupEmail = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Duplicate',
      })
      .expect(409);
    expect(dupEmail.body.error.code).toBe('EMAIL_ALREADY_EXISTS');

    // ADMIN cannot demote OWNER
    const memberAsAdminLogin = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: memberAEmail, password: 'Password123!', tenantId: tenantAId })
      .expect(200);
    const adminToken = memberAsAdminLogin.body.accessToken as string;

    const demoteOwner = await request(app.getHttpServer())
      .patch(`/v1/memberships/${ownerAMembership.id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'MEMBER' })
      .expect(403);
    expect(demoteOwner.body.error.code).toBe('FORBIDDEN_ROLE_ASSIGNMENT');

    // Cannot remove the last active OWNER
    const removeLastOwner = await request(app.getHttpServer())
      .delete(`/v1/memberships/${ownerAMembership.id}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);
    expect(removeLastOwner.body.error.code).toBe('LAST_OWNER_PROTECTED');
  });
  it('renames only the authorized workspace and records an audit event', async () => {
    const update = (token: string, tenantId: string) =>
      request(app.getHttpServer())
        .patch('/v1/tenants/current')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant-Id', tenantId);
    const other = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantBId } });
    await update(ownerAToken, tenantAId)
      .send({ name: 'Forbidden rename', tenantId: tenantBId })
      .expect(400);
    await update(ownerAToken, tenantAId).send({ name: '   ' }).expect(400);
    const before = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantAId } });
    const updated = await update(ownerAToken, tenantBId)
      .send({ name: ' Phase 27 workspace ' })
      .expect(200);
    expect(updated.body).toEqual({ name: 'Phase 27 workspace' });
    expect(await prisma.tenant.findUnique({ where: { id: tenantBId } })).toMatchObject({
      name: other.name,
      slug: other.slug,
    });
    expect(await prisma.tenant.findUnique({ where: { id: tenantAId } })).toMatchObject({
      name: 'Phase 27 workspace',
      slug: before.slug,
    });
    expect(
      await prisma.auditLog.count({
        where: { tenantId: tenantAId, action: 'tenant.renamed', targetId: tenantAId },
      }),
    ).toBe(1);
  });

  it('validates the signed-in profile and clears an existing avatar', async () => {
    const profile = () =>
      request(app.getHttpServer())
        .patch('/v1/users/me')
        .set('Authorization', `Bearer ${ownerAToken}`);
    await profile().send({ name: '  ' }).expect(400);
    await profile().send({ avatarUrl: 'https://example.org/profile.png' }).expect(200);
    const cleared = await profile().send({ avatarUrl: null }).expect(200);
    expect(cleared.body.avatarUrl).toBeNull();
  });
});
