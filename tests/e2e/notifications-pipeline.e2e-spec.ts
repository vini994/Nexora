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
process.env.STORAGE_DRIVER = 'memory';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { TokenService } from '@nexora/auth';
import { DigestFrequency, NotificationType } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { EmailProviderRegistry, type MemoryEmailProvider } from '@nexora/integrations';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { NotificationEventsConsumer } from '../../apps/worker/src/consumers/notification-events.consumer';
import { type EventBus, IdempotencyService } from '@nexora/events';
import { RedisService } from '@nexora/redis';
import { StructuredLoggerService } from '@nexora/observability';
import { AutomationRuleEngine } from '@nexora/integrations';

describe('Phase 13: Notifications Pipeline, Async Email, Automations & Tenant Isolation (E2E)', () => {
  let apiModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let tokenService: TokenService;
  let memoryEmailProvider: MemoryEmailProvider;
  let notificationConsumer: NotificationEventsConsumer;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p13-ownera.${runId}@nexora.dev`;
  const memberAEmail = `p13-membera.${runId}@nexora.dev`;
  const ownerBEmail = `p13-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let memberAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let ownerAId = '';
  let memberAId = '';
  let ownerBId = '';

  let projectAId = '';
  let taskAId = '';

  beforeAll(async () => {
    // 1. Initialize NestJS App
    apiModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiModule.get(PrismaService);
    tokenService = apiModule.get(TokenService);

    // Get MemoryEmailProvider
    const emailRegistry = apiModule.get(EmailProviderRegistry);
    emailRegistry.setActiveProvider('memory');
    memoryEmailProvider = emailRegistry.getProvider() as MemoryEmailProvider;

    // Initialize NotificationEventsConsumer for worker simulation
    const idempotency = new IdempotencyService(
      prisma,
      new StructuredLoggerService({ serviceName: 'test', level: 'info' }),
    );
    const mockEventBus = {
      subscribeEnvelope: jest.fn().mockResolvedValue({ stop: jest.fn() }),
      publishEnvelope: jest.fn().mockResolvedValue(undefined),
    };
    notificationConsumer = new NotificationEventsConsumer(
      mockEventBus as unknown as EventBus,
      memoryEmailProvider,
      new AutomationRuleEngine(prisma),
      idempotency,
      prisma,
      new StructuredLoggerService({ serviceName: 'test-worker', level: 'info' }),
      apiModule.get(RedisService),
    );

    // 2. Provision Tenant A & Users
    const tenantA = await prisma.tenant.create({
      data: {
        name: `Tenant A P13 ${runId}`,
        slug: `tenant-a-p13-${runId}`,
      },
    });
    tenantAId = tenantA.id;

    const userOwnerA = await prisma.user.create({
      data: {
        email: ownerAEmail,
        name: 'Owner User A',
        passwordHash: 'dummy-hash',
      },
    });
    ownerAId = userOwnerA.id;

    const userMemberA = await prisma.user.create({
      data: {
        email: memberAEmail,
        name: 'Member User A',
        passwordHash: 'dummy-hash',
      },
    });
    memberAId = userMemberA.id;

    await prisma.membership.createMany({
      data: [
        { tenantId: tenantAId, userId: ownerAId, role: 'OWNER' },
        { tenantId: tenantAId, userId: memberAId, role: 'MEMBER' },
      ],
    });

    // 3. Provision Tenant B & User
    const tenantB = await prisma.tenant.create({
      data: {
        name: `Tenant B P13 ${runId}`,
        slug: `tenant-b-p13-${runId}`,
      },
    });
    tenantBId = tenantB.id;

    const userOwnerB = await prisma.user.create({
      data: {
        email: ownerBEmail,
        name: 'Owner User B',
        passwordHash: 'dummy-hash',
      },
    });
    ownerBId = userOwnerB.id;

    await prisma.membership.create({
      data: { tenantId: tenantBId, userId: ownerBId, role: 'OWNER' },
    });

    // 4. Generate Auth Tokens
    ownerAToken = tokenService.signAccessToken({
      userId: ownerAId,
      email: ownerAEmail,
      tenantId: tenantAId,
    });

    memberAToken = tokenService.signAccessToken({
      userId: memberAId,
      email: memberAEmail,
      tenantId: tenantAId,
    });

    ownerBToken = tokenService.signAccessToken({
      userId: ownerBId,
      email: ownerBEmail,
      tenantId: tenantBId,
    });

    // 5. Seed Project & Task in Tenant A
    const project = await prisma.project.create({
      data: {
        tenantId: tenantAId,
        name: 'Phase 13 Core Project',
        slug: `phase-13-project-${runId}`,
        description: 'Testing Notifications & Automations',
        ownerId: ownerAId,
        createdBy: ownerAId,
      },
    });
    projectAId = project.id;

    const task = await prisma.task.create({
      data: {
        tenantId: tenantAId,
        projectId: projectAId,
        title: 'Complete Notification Engine',
        createdBy: ownerAId,
        assigneeId: memberAId,
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        dueDate: new Date(Date.now() - 3600000), // overdue by 1 hour
      },
    });
    taskAId = task.id;
  });

  afterAll(async () => {
    // Cleanup created test records
    await prisma.notificationDelivery.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.notification.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.notificationPreference.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.automationRule.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.task.deleteMany({ where: { tenantId: tenantAId } });
    await prisma.project.deleteMany({ where: { tenantId: tenantAId } });
    await prisma.membership.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [ownerAId, memberAId, ownerBId] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantAId, tenantBId] } },
    });

    if (apiApp) {
      await apiApp.close();
    }
  });

  beforeEach(() => {
    memoryEmailProvider.clear();
  });

  // -------------------------------------------------------------
  // Test 1: Notifications REST API & Read Lifecycle
  // -------------------------------------------------------------
  describe('Notification Querying, Unread Badges & Read Lifecycle', () => {
    let createdNotifId: string;

    beforeAll(async () => {
      // Create initial notifications for Member A
      const notif1 = await prisma.notification.create({
        data: {
          tenantId: tenantAId,
          userId: memberAId,
          type: NotificationType.TASK_ASSIGNED,
          title: 'New Task Assigned',
          body: 'You have been assigned to Complete Notification Engine',
          entityType: 'TASK',
          entityId: taskAId,
          readAt: null,
        },
      });
      createdNotifId = notif1.id;

      await prisma.notification.create({
        data: {
          tenantId: tenantAId,
          userId: memberAId,
          type: NotificationType.MENTION,
          title: 'Mentioned in Discussion',
          body: '@member Please review the specifications',
          entityType: 'COMMENT',
          entityId: randomUUID(),
          readAt: null,
        },
      });
    });

    it('GET /v1/notifications should return paginated notifications for current user', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/notifications')
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(200);

      expect(res.body.items).toBeDefined();
      expect(res.body.items.length).toBeGreaterThanOrEqual(2);
      expect(res.body.total).toBeGreaterThanOrEqual(2);
      expect(res.body.items[0].userId).toBe(memberAId);
    });

    it('GET /v1/notifications/unread-count should return active unread counter', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/notifications/unread-count')
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(200);

      expect(res.body.count).toBeGreaterThanOrEqual(2);
    });

    it('PATCH /v1/notifications/:id/read should mark a single notification as read', async () => {
      const res = await request(apiApp.getHttpServer())
        .patch(`/v1/notifications/${createdNotifId}/read`)
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(200);

      expect(res.body.id).toBe(createdNotifId);
      expect(res.body.readAt).not.toBeNull();

      // Verify unread count decremented
      const countRes = await request(apiApp.getHttpServer())
        .get('/v1/notifications/unread-count')
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(200);

      expect(countRes.body.count).toBe(1);
    });

    it('POST /v1/notifications/mark-all-read should mark all unread notifications as read', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/notifications/mark-all-read')
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(201);

      expect(res.body.updatedCount).toBeGreaterThanOrEqual(1);

      // Verify unread count is now zero
      const countRes = await request(apiApp.getHttpServer())
        .get('/v1/notifications/unread-count')
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(200);

      expect(countRes.body.count).toBe(0);
    });
  });

  // -------------------------------------------------------------
  // Test 2: Tenant Isolation & Unauthorized Access Prevention
  // -------------------------------------------------------------
  describe('Tenant Isolation & RBAC Protection', () => {
    let tenantANotifId: string;

    beforeAll(async () => {
      const n = await prisma.notification.create({
        data: {
          tenantId: tenantAId,
          userId: ownerAId,
          type: NotificationType.PROJECT_RISK,
          title: 'Project Risk Warning',
          body: 'Critical risk detected',
          entityType: 'PROJECT',
          entityId: projectAId,
        },
      });
      tenantANotifId = n.id;
    });

    it('Tenant B user cannot view Tenant A notifications', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/notifications')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(200);

      // Must be empty for Tenant B
      expect(res.body.items).toHaveLength(0);
      expect(res.body.total).toBe(0);
    });

    it('Tenant B user cannot mark Tenant A notification as read (strict 404 / access denied)', async () => {
      await request(apiApp.getHttpServer())
        .patch(`/v1/notifications/${tenantANotifId}/read`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(404);
    });
  });

  // -------------------------------------------------------------
  // Test 3: User Preferences & Muting
  // -------------------------------------------------------------
  describe('User Preferences Management', () => {
    it('GET & PUT /v1/notifications/preferences should get and update preferences', async () => {
      // 1. Get default preferences
      const getRes = await request(apiApp.getHttpServer())
        .get('/v1/notifications/preferences')
        .set('Authorization', `Bearer ${memberAToken}`)
        .expect(200);

      expect(getRes.body.emailEnabled).toBe(true);
      expect(getRes.body.inAppEnabled).toBe(true);
      expect(getRes.body.mutedTypes).toEqual([]);

      // 2. Update preferences: mute TASK_OVERDUE and disable email
      const updateRes = await request(apiApp.getHttpServer())
        .put('/v1/notifications/preferences')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          emailEnabled: false,
          inAppEnabled: true,
          digestFrequency: DigestFrequency.WEEKLY,
          mutedTypes: [NotificationType.TASK_OVERDUE, NotificationType.TASK_BLOCKED],
        })
        .expect(200);

      expect(updateRes.body.emailEnabled).toBe(false);
      expect(updateRes.body.digestFrequency).toBe('WEEKLY');
      expect(updateRes.body.mutedTypes).toContain(NotificationType.TASK_OVERDUE);
      expect(updateRes.body.mutedTypes).toContain(NotificationType.TASK_BLOCKED);
    });
  });

  // -------------------------------------------------------------
  // Test 4: Automation Rules Creation, Validation & Security
  // -------------------------------------------------------------
  describe('Declarative Automation Rules API & Defense', () => {
    let createdRuleId: string;

    it('POST /v1/notifications/automation-rules should block code execution exploits', async () => {
      // Prototype pollution attempt
      await request(apiApp.getHttpServer())
        .post('/v1/notifications/automation-rules')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          name: 'Exploit Attempt',
          trigger: 'TASK_OVERDUE',
          conditions: {
            code: "eval(\"require('child_process').execSync('whoami')\")",
          },
          action: 'NOTIFY_OWNER',
        })
        .expect(400);

      // Script injection attempt
      await request(apiApp.getHttpServer())
        .post('/v1/notifications/automation-rules')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          name: 'Script Exploit',
          trigger: 'TASK_OVERDUE',
          conditions: {
            payload: '<script>alert(1)</script>',
          },
          action: 'NOTIFY_OWNER',
        })
        .expect(400);
    });

    it('POST /v1/notifications/automation-rules should create valid declarative rule', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/notifications/automation-rules')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          name: 'Notify Owner on Overdue High Priority Tasks',
          trigger: 'TASK_OVERDUE',
          conditions: {
            priority: 'HIGH',
          },
          action: 'NOTIFY_OWNER',
          actionConfig: {},
          enabled: true,
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.name).toBe('Notify Owner on Overdue High Priority Tasks');
      createdRuleId = res.body.id;
    });

    it('GET /v1/notifications/automation-rules should list tenant rules', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/notifications/automation-rules')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      expect(res.body).toBeInstanceOf(Array);
      expect(res.body.length).toBeGreaterThanOrEqual(1);
      expect(res.body.some((r: { id: string }) => r.id === createdRuleId)).toBe(true);
    });

    it('restricts pause and resume to the owning workspace administrators', async () => {
      const path = '/v1/notifications/automation-rules/' + createdRuleId;
      await request(apiApp.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${memberAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ enabled: false })
        .expect(403);
      await request(apiApp.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({ enabled: false })
        .expect(404);
      const admin = () =>
        request(apiApp.getHttpServer())
          .patch(path)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('X-Tenant-Id', tenantAId);
      await admin().send({ enabled: 'false' }).expect(400);
      const paused = await admin().send({ enabled: false }).expect(200);
      expect(paused.body.enabled).toBe(false);
      expect(
        await prisma.automationRule.findUnique({ where: { id: createdRuleId } }),
      ).toMatchObject({ enabled: false });
      const resumed = await admin().send({ enabled: true }).expect(200);
      expect(resumed.body.enabled).toBe(true);
    });

    it('DELETE /v1/notifications/automation-rules/:id should delete rule', async () => {
      await request(apiApp.getHttpServer())
        .delete(`/v1/notifications/automation-rules/${createdRuleId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      // Confirm deleted
      const res = await request(apiApp.getHttpServer())
        .get('/v1/notifications/automation-rules')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      expect(res.body.some((r: { id: string }) => r.id === createdRuleId)).toBe(false);
    });
  });

  // -------------------------------------------------------------
  // Test 5: On-demand Daily Digest & Weekly Project Health Summary
  // -------------------------------------------------------------
  describe('Digests & Executive Health Briefings', () => {
    it('POST /v1/notifications/digests/daily compiles daily briefing', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/notifications/digests/daily')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(201);

      expect(res.body.subject).toContain('Daily Digest');
      expect(res.body.html).toBeDefined();
      expect(res.body.text).toBeDefined();
    });

    it('POST /v1/notifications/digests/weekly-health/:projectId compiles executive report', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/notifications/digests/weekly-health/${projectAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(201);

      expect(res.body.projectId).toBe(projectAId);
      expect(res.body.projectName).toBe('Phase 13 Core Project');
      expect(res.body.totalTasks).toBeGreaterThanOrEqual(1);
      expect(res.body.html).toContain('Phase 13 Core Project');
    });
  });

  // -------------------------------------------------------------
  // Test 6: Asynchronous Worker Email Delivery, Retries & Duplicate Prevention
  // -------------------------------------------------------------
  describe('Worker Asynchronous Email Delivery, Retries & Idempotency', () => {
    let testNotificationId: string;

    beforeEach(async () => {
      const n = await prisma.notification.create({
        data: {
          tenantId: tenantAId,
          userId: ownerAId,
          type: NotificationType.APPROVAL_REQUESTED,
          title: 'Urgent Approval Required',
          body: 'Agent requested approval for send_email',
          entityType: 'AGENT_APPROVAL',
          entityId: randomUUID(),
        },
      });
      testNotificationId = n.id;
    });

    it('should deliver email asynchronously via worker and mark status SENT', async () => {
      const envelope = {
        eventId: randomUUID(),
        eventType: 'notification.delivery.requested',
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'NOTIFICATION',
        aggregateId: testNotificationId,
        occurredAt: new Date().toISOString(),
        payload: {
          notificationId: testNotificationId,
          tenantId: tenantAId,
          userId: ownerAId,
          type: NotificationType.APPROVAL_REQUESTED,
          title: 'Urgent Approval Required',
          body: 'Agent requested approval for send_email',
          entityType: 'AGENT_APPROVAL',
          entityId: randomUUID(),
        },
      };

      await notificationConsumer.handleNotificationEvent(envelope);

      // Verify email was sent via MemoryEmailProvider
      const sent = memoryEmailProvider.getSentMessages();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.to).toBe(ownerAEmail);
      expect(sent[0]!.subject).toBe('[Nexora] Urgent Approval Required');

      // Verify delivery record in DB
      const delivery = await prisma.notificationDelivery.findFirst({
        where: { notificationId: testNotificationId },
      });
      expect(delivery).not.toBeNull();
      expect(delivery!.status).toBe('SENT');
      expect(delivery!.sentAt).not.toBeNull();
      expect(delivery!.attempts).toBe(1);
    });

    it('should prevent duplicate delivery on duplicate event envelope', async () => {
      const envelope = {
        eventId: randomUUID(),
        eventType: 'notification.delivery.requested',
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'NOTIFICATION',
        aggregateId: testNotificationId,
        occurredAt: new Date().toISOString(),
        payload: {
          notificationId: testNotificationId,
          tenantId: tenantAId,
          userId: ownerAId,
          type: NotificationType.APPROVAL_REQUESTED,
          title: 'Urgent Approval Required',
          body: 'Agent requested approval for send_email',
          entityType: 'AGENT_APPROVAL',
          entityId: randomUUID(),
        },
      };

      // Deliver once
      await notificationConsumer.handleNotificationEvent(envelope);
      expect(memoryEmailProvider.getSentMessages()).toHaveLength(1);

      // Re-deliver same notification
      const duplicateEnvelope = { ...envelope, eventId: randomUUID() };
      await notificationConsumer.handleNotificationEvent(duplicateEnvelope);

      // Email sent messages count must NOT increment
      expect(memoryEmailProvider.getSentMessages()).toHaveLength(1);
    });

    it('should record delivery failure, increment attempts, and recover on retry', async () => {
      // Simulate transport failure
      memoryEmailProvider.simulateFailureNext(new Error('Connection reset by peer'));

      const envelope = {
        eventId: randomUUID(),
        eventType: 'notification.delivery.requested',
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'NOTIFICATION',
        aggregateId: testNotificationId,
        occurredAt: new Date().toISOString(),
        payload: {
          notificationId: testNotificationId,
          tenantId: tenantAId,
          userId: ownerAId,
          type: NotificationType.APPROVAL_REQUESTED,
          title: 'Urgent Approval Required',
          body: 'Agent requested approval for send_email',
          entityType: 'AGENT_APPROVAL',
          entityId: randomUUID(),
        },
      };

      // First attempt fails
      await expect(notificationConsumer.handleNotificationEvent(envelope)).rejects.toThrow(
        'Connection reset by peer',
      );

      const failedDelivery = await prisma.notificationDelivery.findFirst({
        where: { notificationId: testNotificationId },
      });
      expect(failedDelivery).not.toBeNull();
      expect(failedDelivery!.status).toBe('FAILED');
      expect(failedDelivery!.attempts).toBe(1);
      expect(failedDelivery!.error).toContain('Connection reset by peer');

      // Retry attempt succeeds (transport recovered)
      const retryEnvelope = { ...envelope, eventId: randomUUID() };
      await notificationConsumer.handleNotificationEvent(retryEnvelope);

      const recoveredDelivery = await prisma.notificationDelivery.findFirst({
        where: { notificationId: testNotificationId },
      });
      expect(recoveredDelivery!.status).toBe('SENT');
      expect(recoveredDelivery!.attempts).toBe(2);
      expect(recoveredDelivery!.error).toBeNull();
      expect(memoryEmailProvider.getSentMessages()).toHaveLength(1);
    });
  });
});
