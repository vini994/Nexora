import type { AppEnv } from '@nexora/config';
import { randomUUID } from 'node:crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { NotificationType } from '@nexora/contracts';
import type { OutboxService, PrismaService } from '@nexora/database';
import {
  AutomationRuleEngine,
  ConsoleEmailProvider,
  EmailProviderRegistry,
  MemoryEmailProvider,
  SmtpEmailProvider,
  ResendEmailProvider,
} from '@nexora/integrations';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { DigestService } from '../../apps/api/src/modules/notifications/digests/digest.service';

describe('Phase 13 Unit: Notifications, Email Providers, Automation & Digests', () => {
  const tenantAId = randomUUID();
  const userAId = randomUUID();

  // -------------------------------------------------------------
  // 1. EmailProvider Abstraction & Registry Tests
  // -------------------------------------------------------------
  describe('EmailProvider Abstraction & Dynamic Registry', () => {
    let memoryProvider: MemoryEmailProvider;
    let consoleProvider: ConsoleEmailProvider;
    let smtpProvider: SmtpEmailProvider;
    let registry: EmailProviderRegistry;

    beforeEach(() => {
      memoryProvider = new MemoryEmailProvider();
      consoleProvider = new ConsoleEmailProvider();
      smtpProvider = new SmtpEmailProvider();
      registry = new EmailProviderRegistry(
        consoleProvider,
        memoryProvider,
        smtpProvider,
        new ResendEmailProvider({} as AppEnv),
      );
    });

    it('should default to MemoryEmailProvider in test environments', () => {
      const activeProvider = registry.getProvider();
      expect(activeProvider.name).toBe('memory');
    });

    it('should allow dynamic runtime switching between email providers', async () => {
      registry.setActiveProvider('console');
      expect(registry.getProvider().name).toBe('console');

      const consoleResult = await registry.getProvider().sendEmail({
        tenantId: tenantAId,
        to: 'user@example.dev',
        subject: 'Console Test',
        html: '<p>Console</p>',
      });
      expect(consoleResult.delivered).toBe(true);

      registry.setActiveProvider('smtp');
      expect(registry.getProvider().name).toBe('smtp');

      registry.setActiveProvider('memory');
      expect(registry.getProvider().name).toBe('memory');
    });

    it('preserves idempotency and uses the provider message ID for external delivery', async () => {
      const resend = new ResendEmailProvider({
        IDENTITY_EMAIL_API_KEY: 'unit-test-credential',
        IDENTITY_EMAIL_FROM: 'notifications@example.test',
      } as AppEnv);
      const send = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ id: 'provider-message-id' }), { status: 200 }),
        );
      try {
        await expect(
          resend.sendEmail({
            to: 'member@example.test',
            subject: 'Daily digest',
            text: 'Workspace update',
            html: '',
            idempotencyKey: 'delivery:notification:user',
          }),
        ).resolves.toMatchObject({ messageId: 'provider-message-id', delivered: true });
        expect(send).toHaveBeenCalledWith(
          'https://api.resend.com/emails',
          expect.objectContaining({
            redirect: 'error',
            headers: expect.objectContaining({ 'Idempotency-Key': 'delivery:notification:user' }),
          }),
        );
      } finally {
        send.mockRestore();
      }
    });

    it('should track sent messages in MemoryEmailProvider with full introspection', async () => {
      expect(memoryProvider.getSentMessages()).toHaveLength(0);

      const result = await memoryProvider.sendEmail({
        tenantId: tenantAId,
        to: 'qa-tester@nexora.dev',
        subject: 'Test Notification',
        html: '<b>Hello QA</b>',
        text: 'Hello QA',
        idempotencyKey: 'msg-001',
      });

      expect(result.delivered).toBe(true);
      expect(memoryProvider.getSentMessages()).toHaveLength(1);

      const sent = memoryProvider.getSentMessages();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.to).toBe('qa-tester@nexora.dev');
      expect(sent[0]!.subject).toBe('Test Notification');
      expect(sent[0]!.tenantId).toBe(tenantAId);
    });

    it('should simulate failure and throw when configured in MemoryEmailProvider', async () => {
      memoryProvider.simulateFailureNext(new Error('SMTP connection timeout'));

      await expect(
        memoryProvider.sendEmail({
          tenantId: tenantAId,
          to: 'error-target@nexora.dev',
          subject: 'Will Fail',
          html: '<p>Fail</p>',
        }),
      ).rejects.toThrow('SMTP connection timeout');

      // Failure simulation should not record as successfully sent
      expect(memoryProvider.getSentMessages()).toHaveLength(0);

      // Next send without failure will succeed
      const recovered = await memoryProvider.sendEmail({
        tenantId: tenantAId,
        to: 'recovered@nexora.dev',
        subject: 'Will Succeed',
        html: '<p>Succeed</p>',
      });
      expect(recovered.delivered).toBe(true);
      expect(memoryProvider.getSentMessages()).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------
  // 2. AutomationRuleEngine & Condition Security Tests
  // -------------------------------------------------------------
  describe('AutomationRuleEngine Declarative Evaluation & Security Guardrails', () => {
    let findRulesMock: jest.Mock;
    let findTaskMock: jest.Mock;
    let findProjectMock: jest.Mock;
    let findMembershipsMock: jest.Mock;
    let ruleEngine: AutomationRuleEngine;

    beforeEach(() => {
      findRulesMock = jest.fn();
      findTaskMock = jest.fn();
      findProjectMock = jest.fn();
      findMembershipsMock = jest.fn();

      const mockPrisma = {
        automationRule: {
          findMany: findRulesMock,
        },
        task: {
          findUnique: findTaskMock,
        },
        project: {
          findUnique: findProjectMock,
        },
        membership: {
          findMany: findMembershipsMock,
        },
      } as unknown as PrismaService;

      ruleEngine = new AutomationRuleEngine(mockPrisma);
    });

    it('should reject malicious conditions containing prototype pollution or eval', () => {
      expect(() =>
        ruleEngine.validateConditions({
          __proto__: { polluted: true },
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        ruleEngine.validateConditions({
          constructor: { name: 'exploit' },
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        ruleEngine.validateConditions({
          code: 'eval("process.exit(1)")',
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        ruleEngine.validateConditions({
          fn: '() => console.log("pwned")',
        }),
      ).toThrow(BadRequestException);
    });

    it('should accept valid declarative operator conditions ($eq, $neq, $in, $gt, etc.)', () => {
      expect(() =>
        ruleEngine.validateConditions({
          priority: 'URGENT',
          status: { $in: ['TODO', 'IN_PROGRESS'] },
          daysOverdue: { $gt: 3 },
        }),
      ).not.toThrow();
    });

    it('should correctly evaluate declarative conditions and resolve owner recipients', async () => {
      findRulesMock.mockResolvedValue([
        {
          id: randomUUID(),
          name: 'Notify Owner on Overdue Urgent Tasks',
          trigger: 'TASK_OVERDUE',
          conditions: { priority: 'URGENT', daysOverdue: { $gt: 2 } },
          action: 'NOTIFY_OWNER',
          actionConfig: {},
          enabled: true,
        },
      ]);

      const mockOwnerId = randomUUID();
      const mockCreatorId = randomUUID();
      const mockTaskId = randomUUID();

      findTaskMock.mockResolvedValue({
        id: mockTaskId,
        createdBy: mockCreatorId,
        project: { ownerId: mockOwnerId },
      });

      // Match payload
      const matches = await ruleEngine.evaluateEvent({
        tenantId: tenantAId,
        trigger: 'TASK_OVERDUE',
        entityType: 'TASK',
        entityId: mockTaskId,
        payload: { priority: 'URGENT', daysOverdue: 5 },
      });

      expect(matches).toHaveLength(1);
      expect(matches[0]!.ruleName).toBe('Notify Owner on Overdue Urgent Tasks');
      expect(matches[0]!.recipientUserIds).toContain(mockOwnerId);
      expect(matches[0]!.recipientUserIds).toContain(mockCreatorId);

      // Non-match payload (priority is LOW)
      const nonMatches = await ruleEngine.evaluateEvent({
        tenantId: tenantAId,
        trigger: 'TASK_OVERDUE',
        entityType: 'TASK',
        entityId: mockTaskId,
        payload: { priority: 'LOW', daysOverdue: 5 },
      });

      expect(nonMatches).toHaveLength(0);
    });

    it('should resolve managers for high risk projects', async () => {
      findRulesMock.mockResolvedValue([
        {
          id: randomUUID(),
          name: 'Notify Managers on High Project Risk',
          trigger: 'PROJECT_RISK_HIGH',
          conditions: { severity: { $in: ['HIGH', 'CRITICAL'] } },
          action: 'NOTIFY_MANAGER',
          actionConfig: {},
          enabled: true,
        },
      ]);

      const manager1 = randomUUID();
      const manager2 = randomUUID();
      findMembershipsMock.mockResolvedValue([{ userId: manager1 }, { userId: manager2 }]);
      findProjectMock.mockResolvedValue({
        id: randomUUID(),
        ownerId: manager1,
      });

      const matches = await ruleEngine.evaluateEvent({
        tenantId: tenantAId,
        trigger: 'PROJECT_RISK_HIGH',
        entityType: 'PROJECT',
        entityId: randomUUID(),
        payload: { severity: 'CRITICAL', score: 85 },
      });

      expect(matches).toHaveLength(1);
      expect(matches[0]!.recipientUserIds).toContain(manager1);
      expect(matches[0]!.recipientUserIds).toContain(manager2);
    });
  });

  // -------------------------------------------------------------
  // 3. NotificationsService Deduplication & Preference Muting
  // -------------------------------------------------------------
  describe('NotificationsService Deduplication, Preferences & Async Eventing', () => {
    let notifCreateMock: jest.Mock;
    let notifFindFirstMock: jest.Mock;
    let prefFindUniqueMock: jest.Mock;
    let outboxCreateMock: jest.Mock;

    let notificationsService: NotificationsService;

    beforeEach(() => {
      notifCreateMock = jest.fn();
      notifFindFirstMock = jest.fn();
      prefFindUniqueMock = jest.fn();
      outboxCreateMock = jest.fn().mockResolvedValue({ id: 'outbox-1' });

      const mockPrisma = {
        $transaction: (handler: (tx: unknown) => unknown) => handler(mockPrisma),
        $queryRaw: jest.fn().mockResolvedValue([{ id: userAId }]),
        notification: {
          create: notifCreateMock,
          findFirst: notifFindFirstMock,
          findMany: jest.fn(),
          count: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
        notificationPreference: {
          findUnique: prefFindUniqueMock,
          create: jest.fn(),
          upsert: jest.fn(),
        },
        automationRule: {
          create: jest.fn(),
          findMany: jest.fn(),
          findFirst: jest.fn(),
          delete: jest.fn(),
        },
      } as unknown as PrismaService;

      const mockRuleEngine = {
        validateConditions: jest.fn(),
        evaluateEvent: jest.fn(),
      } as unknown as AutomationRuleEngine;

      const mockDigestService = {
        compileDailyDigest: jest.fn(),
        compileWeeklyProjectHealthSummary: jest.fn(),
      } as unknown as DigestService;

      const mockOutbox = {
        create: outboxCreateMock,
      } as unknown as OutboxService;

      notificationsService = new NotificationsService(
        mockPrisma,
        mockRuleEngine,
        mockDigestService,
        mockOutbox,
      );
    });

    it('should suppress notification when notification type is in user mutedTypes', async () => {
      prefFindUniqueMock.mockResolvedValue({
        tenantId: tenantAId,
        userId: userAId,
        emailEnabled: true,
        inAppEnabled: true,
        mutedTypes: [NotificationType.TASK_OVERDUE],
      });

      const result = await notificationsService.createNotification({
        tenantId: tenantAId,
        userId: userAId,
        type: NotificationType.TASK_OVERDUE,
        title: 'Task Overdue',
        body: 'Task X is overdue',
        entityType: 'TASK',
        entityId: 'task-123',
      });

      expect(result).toBeNull();
      expect(notifCreateMock).not.toHaveBeenCalled();
      expect(outboxCreateMock).not.toHaveBeenCalled();
    });

    it('should prevent duplicate notifications within 15-minute window', async () => {
      prefFindUniqueMock.mockResolvedValue(null);

      const existingNotif = {
        id: 'existing-notif-id',
        tenantId: tenantAId,
        userId: userAId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'You were assigned',
        body: 'Details',
        entityType: 'TASK',
        entityId: 'task-456',
        readAt: null,
        createdAt: new Date(),
      };

      notifFindFirstMock.mockResolvedValue(existingNotif);

      const result = await notificationsService.createNotification({
        tenantId: tenantAId,
        userId: userAId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'You were assigned',
        body: 'Details',
        entityType: 'TASK',
        entityId: 'task-456',
      });

      expect(result).toEqual(existingNotif);
      expect(notifCreateMock).not.toHaveBeenCalled();
      expect(outboxCreateMock).not.toHaveBeenCalled();
    });

    it('should create in-app notification and emit asynchronous outbox/event bus message', async () => {
      prefFindUniqueMock.mockResolvedValue({
        tenantId: tenantAId,
        userId: userAId,
        emailEnabled: true,
        inAppEnabled: true,
        mutedTypes: [],
      });

      notifFindFirstMock.mockResolvedValue(null);

      const createdNotif = {
        id: randomUUID(),
        tenantId: tenantAId,
        userId: userAId,
        inApp: true,
        type: NotificationType.APPROVAL_REQUESTED,
        title: 'Action Approval Required',
        body: 'Please approve send_email',
        entityType: 'AGENT_APPROVAL',
        entityId: 'approval-999',
        readAt: null,
        createdAt: new Date(),
      };
      notifCreateMock.mockResolvedValue(createdNotif);

      const result = await notificationsService.createNotification({
        tenantId: tenantAId,
        userId: userAId,
        type: NotificationType.APPROVAL_REQUESTED,
        title: 'Action Approval Required',
        body: 'Please approve send_email',
        entityType: 'AGENT_APPROVAL',
        entityId: 'approval-999',
      });

      expect(result).toEqual(createdNotif);
      expect(notifCreateMock).toHaveBeenCalledTimes(1);

      // Verify asynchronous event dispatch (NO synchronous email sending)
      expect(outboxCreateMock).toHaveBeenCalledTimes(2);
      expect(outboxCreateMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          eventType: 'notification.delivery.requested',
          aggregateType: 'NOTIFICATION',
          aggregateId: createdNotif.id,
        }),
      );
    });

    it('should enforce strict tenant isolation when marking notification read', async () => {
      notifFindFirstMock.mockResolvedValue(null);

      await expect(
        notificationsService.markAsRead(tenantAId, userAId, 'other-tenant-notif'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // -------------------------------------------------------------
  // 4. DigestService Daily & Weekly Health Briefings
  // -------------------------------------------------------------
  describe('DigestService Daily & Weekly Project Health Compilation', () => {
    let notifFindManyMock: jest.Mock;
    let taskFindManyMock: jest.Mock;
    let approvalFindManyMock: jest.Mock;
    let projectFindFirstMock: jest.Mock;
    let meetingRiskFindManyMock: jest.Mock;
    let digestService: DigestService;

    beforeEach(() => {
      notifFindManyMock = jest.fn();
      taskFindManyMock = jest.fn();
      approvalFindManyMock = jest.fn();
      projectFindFirstMock = jest.fn();
      meetingRiskFindManyMock = jest.fn();

      const mockPrisma = {
        membership: { findUnique: jest.fn().mockResolvedValue({ role: 'OWNER' }) },
        $transaction: (handler: (tx: unknown) => unknown) => handler(mockPrisma),
        $queryRaw: jest.fn().mockResolvedValue([{ id: userAId }]),
        notification: {
          findMany: notifFindManyMock,
        },
        task: {
          findMany: taskFindManyMock,
        },
        agentApproval: {
          findMany: approvalFindManyMock,
        },
        project: {
          findFirst: projectFindFirstMock,
        },
        meetingRisk: {
          findMany: meetingRiskFindManyMock,
        },
      } as unknown as PrismaService;

      digestService = new DigestService(mockPrisma);
    });

    it('should compile an aggregated daily digest briefing', async () => {
      notifFindManyMock.mockResolvedValue([
        { id: 'n1', title: 'Task Assigned', type: 'TASK_ASSIGNED' },
        { id: 'n2', title: 'Meeting Scheduled', type: 'MEETING_ACTION_ITEM' },
      ]);

      taskFindManyMock.mockResolvedValue([
        { id: 't1', title: 'Overdue Fix', priority: 'URGENT', dueDate: new Date() },
      ]);

      approvalFindManyMock.mockResolvedValue([
        { id: 'a1', toolName: 'send_email', riskLevel: 'HIGH' },
      ]);

      const digest = await digestService.compileDailyDigest(tenantAId, userAId);

      expect(digest.hasContent).toBe(true);
      expect(digest.unreadNotificationsCount).toBe(2);
      expect(digest.overdueTasksCount).toBe(1);
      expect(digest.pendingApprovalsCount).toBe(1);
      expect(digest.html).toContain('Nexora Daily Digest');
      expect(digest.html).toContain('Task Assigned');
      expect(digest.html).toContain('Overdue Fix');
      expect(digest.text).toContain('Overdue Fix');
    });

    it('should compile a weekly project health executive summary', async () => {
      const projectId = randomUUID();
      projectFindFirstMock.mockResolvedValue({
        id: projectId,
        name: 'Alpha Platform',
        tenantId: tenantAId,
      });

      taskFindManyMock.mockResolvedValue([
        { id: 't1', status: 'DONE', dueDate: new Date() },
        { id: 't2', status: 'DONE', dueDate: new Date() },
        { id: 't3', status: 'IN_PROGRESS', dueDate: new Date(Date.now() - 86400000) }, // overdue
        { id: 't4', status: 'TODO', dueDate: new Date(Date.now() + 86400000) },
      ]);

      meetingRiskFindManyMock.mockResolvedValue([
        { id: 'r1', title: 'Vendor delay', severity: 'HIGH' },
      ]);

      const summary = await digestService.compileWeeklyProjectHealthSummary(tenantAId, projectId);

      expect(summary.projectId).toBe(projectId);
      expect(summary.projectName).toBe('Alpha Platform');
      expect(summary.totalTasks).toBe(4);
      expect(summary.completedTasks).toBe(2);
      expect(summary.overdueTasks).toBe(1);
      expect(summary.activeRisksCount).toBe(1);
      expect(summary.healthScore).toBeGreaterThanOrEqual(0);
      expect(summary.html).toContain('Weekly Project Health Summary: Alpha Platform');
    });
  });
});
