import 'reflect-metadata';
import { createHmac, randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
process.env.JWT_SECRET = 'e2e-jwt-secret-at-least-32-characters-long';
process.env.JWT_ISSUER = 'nexora-api';
process.env.JWT_AUDIENCE = 'nexora-clients';
process.env.RATE_LIMIT_MAX = '1000';
process.env.OAUTH_GITHUB_WEBHOOK_SECRET = 'e2e-github-webhook-secret-key-32b!';
process.env.OAUTH_GOOGLE_WEBHOOK_SECRET = 'e2e-google-channel-secret-key-32b!';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { WorkerModule } from '../../apps/worker/src/worker.module';
import { IntegrationEventsConsumer } from '../../apps/worker/src/consumers/integration-events.consumer';
import { INTEGRATION_EVENT_TYPES } from '@nexora/contracts';

describe('Phase 9: Generic Integration Framework, GitHub & Calendar (E2E)', () => {
  let apiModule: TestingModule;
  let workerModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let integrationConsumer: IntegrationEventsConsumer;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p9-ownera.${runId}@nexora.dev`;
  const ownerBEmail = `p9-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let ownerBToken = '';
  let tenantAId = '';
  let _tenantBId = '';

  beforeAll(async () => {
    // 1. Initialize API Module
    apiModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiApp.get(PrismaService);

    // 2. Initialize Worker Module
    workerModule = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();

    integrationConsumer = workerModule.get(IntegrationEventsConsumer);

    // 3. Register Tenant A
    const registerARes = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Owner Tenant A',
        tenantName: `Tenant A Integrations ${runId}`,
        tenantSlug: `tenant-a-int-${runId}`,
      })
      .expect(201);

    ownerAToken = registerARes.body.accessToken;
    tenantAId = registerARes.body.activeTenant.id;

    // 4. Register Tenant B
    const registerBRes = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerBEmail,
        password: 'Password123!',
        name: 'Owner Tenant B',
        tenantName: `Tenant B Integrations ${runId}`,
        tenantSlug: `tenant-b-int-${runId}`,
      })
      .expect(201);

    ownerBToken = registerBRes.body.accessToken;
    _tenantBId = registerBRes.body.activeTenant.id;
  });

  afterAll(async () => {
    if (apiApp) {
      await apiApp.close();
    }
    if (workerModule) {
      await workerModule.close();
    }
  });

  describe('1. GitHub OAuth Flow & State Validation', () => {
    let validState = '';
    let githubIntegrationId = '';

    it('GET /v1/integrations/GITHUB/authorize should generate authorization URL with signed state', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/integrations/GITHUB/authorize')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      expect(res.body.authorizationUrl).toBeDefined();
      expect(res.body.authorizationUrl).toContain('https://github.com/login/oauth/authorize');
      expect(res.body.state).toBeDefined();
      validState = res.body.state;
    });

    it('POST /v1/integrations/GITHUB/callback should reject invalid / tampered state', async () => {
      const [payload, sig] = validState.split('.');
      const tamperedState = `${payload}.${sig!.slice(0, -4)}ffff`;

      const res = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/callback')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          code: `mock_${runId}_gh`,
          state: tamperedState,
        })
        .expect(400);

      expect(res.body.error?.message ?? res.body.message).toMatch(/OAuth state validation failed/i);
    });

    it('POST /v1/integrations/GITHUB/callback should reject cross-tenant state usage', async () => {
      // Tenant B tries to use state issued for Tenant A
      const res = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/callback')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({
          code: `mock_${runId}_gh`,
          state: validState,
        })
        .expect(400);

      expect(res.body.error?.message ?? res.body.message).toMatch(/tenant mismatch/i);
    });

    it('POST /v1/integrations/GITHUB/callback should complete exchange, encrypt credentials, and save integration', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/callback')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          code: `mock_${runId}_gh`,
          state: validState,
        })
        .expect(200);

      expect(res.body.id).toBeDefined();
      expect(res.body.provider).toBe('GITHUB');
      expect(res.body.status).toBe('CONNECTED');
      expect(res.body.tenantId).toBe(tenantAId);
      // Ensure tokens are NOT leaked in API response
      expect(res.body.credentials).toBeUndefined();
      expect(res.body.encryptedCredentials).toBeUndefined();

      githubIntegrationId = res.body.id;

      // Verify PostgreSQL database stores ENCRYPTED credentials, never plaintext
      const dbRecord = await prisma.integration.findUnique({
        where: { id: githubIntegrationId },
      });
      expect(dbRecord).toBeDefined();
      expect(dbRecord?.encryptedCredentials).toBeDefined();
      expect(dbRecord?.encryptedCredentials).not.toContain('gho_mock_access_token');
      const parsedCrypto = JSON.parse(dbRecord!.encryptedCredentials);
      expect(parsedCrypto.iv).toBeDefined();
      expect(parsedCrypto.tag).toBeDefined();
      expect(parsedCrypto.ciphertext).toBeDefined();
    });

    it('GET /v1/integrations should list integrations without exposing tokens', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/integrations')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      const item = (res.body as Array<{ id: string; provider: string }>).find(
        (i) => i.id === githubIntegrationId,
      );
      expect(item).toBeDefined();
      expect(item?.provider).toBe('GITHUB');
      expect(JSON.stringify(item)).not.toContain('gho_mock');
    });
  });

  describe('2. GitHub Webhook Signature & Idempotency / Replay Handling', () => {
    const webhookSecret = process.env.OAUTH_GITHUB_WEBHOOK_SECRET!;
    const deliveryId = `delivery-${randomUUID()}`;

    const webhookBody = {
      action: 'opened',
      number: 101,
      pull_request: {
        id: 9001,
        title: 'feat: implement integrations',
        body: 'Details here',
        state: 'open',
        user: { id: 1234, login: 'octodev' },
        html_url: 'https://github.com/octo/repo/pull/101',
      },
      repository: {
        id: 8888,
        owner: { id: `gh_user_${`mock_${runId}_gh`.slice(0, 12)}` },
        full_name: 'octo/repo',
      },
    };

    it('POST /v1/integrations/GITHUB/webhooks should reject missing or invalid signature', async () => {
      await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/webhooks')
        .set('x-github-delivery', deliveryId)
        .set('x-github-event', 'pull_request')
        .send(webhookBody)
        .expect(401);

      await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/webhooks')
        .set('x-github-delivery', deliveryId)
        .set('x-github-event', 'pull_request')
        .set(
          'x-hub-signature-256',
          'sha256=invalid000000000000000000000000000000000000000000000000000000000000',
        )
        .send(webhookBody)
        .expect(401);
    });

    it('POST /v1/integrations/GITHUB/webhooks should accept valid HMAC signature and record delivery', async () => {
      const rawBody = JSON.stringify(webhookBody);
      const signature = `sha256=${createHmac('sha256', webhookSecret).update(rawBody).digest('hex')}`;

      const res = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/webhooks')
        .set('x-github-delivery', deliveryId)
        .set('x-github-event', 'pull_request')
        .set('x-hub-signature-256', signature)
        .set('Content-Type', 'application/json')
        .send(rawBody)
        .expect(200);

      expect(res.body.status).toBe('accepted');
      expect(res.body.deliveryId).toBe(deliveryId);

      // Verify delivery record in DB
      const delivery = await prisma.integrationWebhookDelivery.findUnique({
        where: {
          provider_deliveryId: {
            provider: 'GITHUB',
            deliveryId,
          },
        },
      });
      expect(delivery).toBeDefined();
      expect(delivery?.status).toBe('PROCESSED');
      expect(delivery?.tenantId).toBe(tenantAId);
    });

    it('acknowledges an unknown signed repository without assigning it to another tenant', async () => {
      const raw = JSON.stringify({ repository: { owner: { id: randomUUID() } } });
      const signature = `sha256=${createHmac('sha256', webhookSecret).update(raw).digest('hex')}`;
      const response = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/webhooks')
        .set('content-type', 'application/json')
        .set('x-hub-signature-256', signature)
        .set('x-github-delivery', randomUUID())
        .send(raw)
        .expect(200);
      expect(response.body.status).toBe('unmapped_integration');
      expect(response.body.eventsProcessed).toBe(0);
    });

    it('POST /v1/integrations/GITHUB/webhooks should handle replayed / duplicate webhooks idempotently', async () => {
      const rawBody = JSON.stringify(webhookBody);
      const signature = `sha256=${createHmac('sha256', webhookSecret).update(rawBody).digest('hex')}`;

      // Send identical webhook delivery second time
      const res = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GITHUB/webhooks')
        .set('x-github-delivery', deliveryId)
        .set('x-github-event', 'pull_request')
        .set('x-hub-signature-256', signature)
        .set('Content-Type', 'application/json')
        .send(rawBody)
        .expect(200);

      expect(res.body.status).toBe('duplicate_ignored');
    });
  });

  describe('3. Google Calendar OAuth, Webhook & Incremental Sync', () => {
    let calendarIntegrationId = '';

    it('should complete Google Calendar OAuth and connect integration', async () => {
      const authRes = await request(apiApp.getHttpServer())
        .get('/v1/integrations/GOOGLE_CALENDAR/authorize')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      const callbackRes = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GOOGLE_CALENDAR/callback')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          code: 'mock_google_calendar_code_456',
          state: authRes.body.state,
        })
        .expect(200);

      expect(callbackRes.body.provider).toBe('GOOGLE_CALENDAR');
      calendarIntegrationId = callbackRes.body.id;
      await prisma.integration.update({
        where: { id: calendarIntegrationId },
        data: { metadata: { channelId: runId } },
      });
    });

    it('POST /v1/integrations/GOOGLE_CALENDAR/webhooks should verify Google push notification token', async () => {
      const channelToken = process.env.OAUTH_GOOGLE_WEBHOOK_SECRET!;
      const msgNumber = `msg-${randomUUID()}`;

      const res = await request(apiApp.getHttpServer())
        .post('/v1/integrations/GOOGLE_CALENDAR/webhooks')
        .set('x-goog-channel-token', channelToken)
        .set('x-goog-message-number', msgNumber)
        .set('x-goog-channel-id', runId)
        .set('x-goog-resource-state', 'exists')
        .send({ channelId: 'ch_1', resourceId: 'res_1' })
        .expect(200);

      expect(res.body.status).toBe('accepted');
    });

    it('POST /v1/integrations/:id/sync should perform incremental synchronization and persist calendar events', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/integrations/${calendarIntegrationId}/sync`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({})
        .expect(200);

      expect(res.body.syncedCount).toBeGreaterThan(0);
      expect(res.body.nextCursor).toBeDefined();

      // Verify calendar event was persisted in PostgreSQL
      const events = await prisma.calendarEvent.findMany({
        where: { integrationId: calendarIntegrationId },
      });
      expect(events.length).toBeGreaterThan(0);
      expect(events[0]?.title).toBe('Project Sync & Architecture Review');
    });

    it('POST /v1/integrations/:id/sync with fullResync should reset cursor', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/integrations/${calendarIntegrationId}/sync`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ fullResync: true })
        .expect(200);

      expect(res.body.syncedCount).toBeGreaterThan(0);
    });
  });

  describe('4. Cross-Tenant Security & Isolation', () => {
    it('Tenant B should receive 404 when attempting to access or sync Tenant A integration', async () => {
      // Find Tenant A's GitHub integration
      const integrationA = await prisma.integration.findFirst({
        where: { tenantId: tenantAId, provider: 'GITHUB' },
      });

      expect(integrationA).toBeDefined();

      await request(apiApp.getHttpServer())
        .get(`/v1/integrations/${integrationA!.id}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(404);

      await request(apiApp.getHttpServer())
        .post(`/v1/integrations/${integrationA!.id}/sync`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({})
        .expect(404);
    });

    it('rejects invalid or malformed integration UUIDs with 400 Bad Request', async () => {
      await request(apiApp.getHttpServer())
        .get('/v1/integrations/not-a-valid-uuid')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(400);

      await request(apiApp.getHttpServer())
        .post('/v1/integrations/not-a-valid-uuid/sync')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({})
        .expect(400);

      await request(apiApp.getHttpServer())
        .delete('/v1/integrations/not-a-valid-uuid')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(400);
    });

    it('enforces RBAC permissions: VIEWER cannot read; MEMBER can read but cannot manage', async () => {
      const viewerEmail = `viewer.${runId}@nexora.dev`;
      const memberEmail = `member.${runId}@nexora.dev`;

      // 1. Register viewer user (without initial tenant)
      await request(apiApp.getHttpServer())
        .post('/v1/auth/register')
        .send({ email: viewerEmail, password: 'Password123!', name: 'Viewer User' })
        .expect(201);

      // Add to Tenant A as VIEWER
      await request(apiApp.getHttpServer())
        .post('/v1/memberships')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ email: viewerEmail, role: 'VIEWER' })
        .expect(201);

      // Login as VIEWER bound to Tenant A
      const viewerLogin = await request(apiApp.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: viewerEmail, password: 'Password123!', tenantId: tenantAId })
        .expect(200);
      const viewerToken = viewerLogin.body.accessToken;

      // 2. Register member user
      await request(apiApp.getHttpServer())
        .post('/v1/auth/register')
        .send({ email: memberEmail, password: 'Password123!', name: 'Member User' })
        .expect(201);

      // Add to Tenant A as MEMBER
      await request(apiApp.getHttpServer())
        .post('/v1/memberships')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ email: memberEmail, role: 'MEMBER' })
        .expect(201);

      // Login as MEMBER bound to Tenant A
      const memberLogin = await request(apiApp.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: memberEmail, password: 'Password123!', tenantId: tenantAId })
        .expect(200);
      const memberToken = memberLogin.body.accessToken;

      const integrationA = await prisma.integration.findFirst({
        where: { tenantId: tenantAId, provider: 'GITHUB' },
      });
      expect(integrationA).toBeDefined();

      // VIEWER cannot read integrations (lacks integration.read)
      await request(apiApp.getHttpServer())
        .get('/v1/integrations')
        .set('Authorization', `Bearer ${viewerToken}`)
        .expect(403);

      await request(apiApp.getHttpServer())
        .get(`/v1/integrations/${integrationA!.id}`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .expect(403);

      // MEMBER can read integrations (has integration.read)
      const memberListRes = await request(apiApp.getHttpServer())
        .get('/v1/integrations')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(200);
      expect(Array.isArray(memberListRes.body)).toBe(true);

      // MEMBER cannot manage/sync/disconnect integrations (lacks integration.manage)
      await request(apiApp.getHttpServer())
        .get('/v1/integrations/GITHUB/authorize')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(403);

      await request(apiApp.getHttpServer())
        .post(`/v1/integrations/${integrationA!.id}/sync`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({})
        .expect(403);

      await request(apiApp.getHttpServer())
        .delete(`/v1/integrations/${integrationA!.id}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(403);
    });
  });

  describe('5. Worker Integration Events Consumer', () => {
    it('should process PR merged event idempotently and auto-close referenced task', async () => {
      // Create a test project and task via API in Tenant A
      const projRes = await request(apiApp.getHttpServer())
        .post('/v1/projects')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ name: 'Integration Test Project', description: 'Testing PR task close' })
        .expect(201);
      const project = projRes.body;

      const taskRes = await request(apiApp.getHttpServer())
        .post('/v1/tasks')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ projectId: project.id, title: 'Auto-close via PR task', status: 'IN_PROGRESS' })
        .expect(201);
      const task = taskRes.body;

      const eventEnvelope = {
        eventId: randomUUID(),
        eventType: INTEGRATION_EVENT_TYPES.GITHUB_PULL_REQUEST,
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'INTEGRATION',
        aggregateId: randomUUID(),
        occurredAt: new Date().toISOString(),
        payload: {
          action: 'closed',
          number: 77,
          title: 'Implement feature',
          body: `This closes ${task.id}`,
          merged: true,
        },
      };

      await integrationConsumer.handleIntegrationEvent(eventEnvelope);

      // Verify task status transitioned to DONE
      const updatedTask = await prisma.task.findUnique({
        where: { id: task.id },
      });
      expect(updatedTask?.status).toBe('DONE');

      // Replay same event - should be skipped idempotently
      await expect(
        integrationConsumer.handleIntegrationEvent(eventEnvelope),
      ).resolves.not.toThrow();
    });
  });

  describe('6. Disconnect Integration', () => {
    it('DELETE /v1/integrations/:id should transition status to DISCONNECTED', async () => {
      const integration = await prisma.integration.findFirst({
        where: { tenantId: tenantAId, provider: 'GITHUB' },
      });

      await request(apiApp.getHttpServer())
        .delete(`/v1/integrations/${integration!.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      const updated = await prisma.integration.findUnique({
        where: { id: integration!.id },
      });
      expect(updated?.status).toBe('DISCONNECTED');
    });
  });
});
