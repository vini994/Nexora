import type { ProjectsService } from '../../apps/api/src/modules/projects/projects.service';
import type { TasksService } from '../../apps/api/src/modules/tasks/tasks.service';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import type { PrismaService } from '@nexora/database';
import type { AuditService } from '../../apps/api/src/modules/audit/audit.service';
import {
  ApprovalService,
  computeInputHash,
} from '../../apps/api/src/modules/agents/approval.service';
import { PolicyEngine } from '../../apps/api/src/modules/agents/policy.engine';
import { ToolRegistry } from '../../apps/api/src/modules/agents/tool.registry';
import { WorkspaceSearchTool } from '../../apps/api/src/modules/agents/tools/workspace-search.tool';
import { CreateTaskTool, UpdateTaskTool } from '../../apps/api/src/modules/agents/tools/task-tools';
import {
  CreateCommentTool,
  CreateProjectTool,
  DeleteProjectTool,
  ScheduleMeetingTool,
} from '../../apps/api/src/modules/agents/tools/workspace-mutation-tools';
import {
  GitHubCommentPrTool,
  GitHubCreateIssueTool,
  SendEmailTool,
} from '../../apps/api/src/modules/agents/tools/external-action-tools';

describe('Phase 12 Unit: PolicyEngine & ApprovalService Security Guardrails', () => {
  let policyEngine: PolicyEngine;
  let toolRegistry: ToolRegistry;
  let approvalService: ApprovalService;

  const validTenantId = randomUUID();
  const validProjectId = randomUUID();
  const validTaskId = randomUUID();

  const tenantContext: TenantContext = {
    tenantId: validTenantId,
    name: 'Acme Corp',
    slug: 'acme-corp',
    role: 'ADMIN',
  };

  const actorAdmin: ActorContext = {
    userId: randomUUID(),
    name: 'Admin User',
    email: 'admin@acme.dev',
    role: 'ADMIN',
    permissions: ['agent.execute', 'agent.approve', 'project.delete', 'task.create'],
  };

  const actorManager: ActorContext = {
    userId: randomUUID(),
    name: 'Manager User',
    email: 'manager@acme.dev',
    role: 'MANAGER',
    permissions: ['agent.execute', 'agent.approve', 'task.create'],
  };

  const actorMember: ActorContext = {
    userId: randomUUID(),
    name: 'Member User',
    email: 'member@acme.dev',
    role: 'MEMBER',
    permissions: ['agent.execute', 'task.create'],
  };

  const mockRecord = jest.fn();
  const mockApprovalUpdateMany = jest.fn();

  const membershipLookup = jest.fn();
  const mockPrisma = {
    $transaction: (fn: (tx: unknown) => unknown) => fn(mockPrisma),
    $queryRaw: jest.fn().mockResolvedValue([{ id: validTaskId }]),
    agentRun: { findFirst: jest.fn().mockResolvedValue({ id: validTaskId }) },
    outboxEvent: { create: jest.fn() },
    membership: { findFirst: membershipLookup },
    project: { findFirst: jest.fn() },
    task: { findFirst: jest.fn() },
    agentApproval: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: mockApprovalUpdateMany,
    },
  } as unknown as PrismaService & {
    project: { findFirst: jest.Mock };
    task: { findFirst: jest.Mock };
    agentApproval: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
  };

  const mockAuditService = {
    record: mockRecord,
  } as unknown as AuditService;

  beforeEach(() => {
    jest.clearAllMocks();
    membershipLookup.mockImplementation(({ where }: { where: { userId: string } }) =>
      Promise.resolve({ role: where.userId === actorMember.userId ? 'MEMBER' : 'ADMIN' }),
    );

    mockPrisma.project.findFirst.mockResolvedValue({
      id: validProjectId,
      tenantId: validTenantId,
    });
    mockPrisma.task.findFirst.mockResolvedValue({
      id: validTaskId,
      tenantId: validTenantId,
    });

    const searchTool = new WorkspaceSearchTool(mockPrisma);
    const createTaskTool = new CreateTaskTool(mockPrisma);
    const updateTaskTool = new UpdateTaskTool(mockPrisma, {
      update: jest.fn(),
    } as unknown as TasksService);
    const createCommentTool = new CreateCommentTool(mockPrisma);
    const createProjectTool = new CreateProjectTool({
      create: jest.fn(),
    } as unknown as ProjectsService);
    const scheduleMeetingTool = new ScheduleMeetingTool(mockPrisma);
    const sendEmailTool = new SendEmailTool();
    const githubCreateIssueTool = new GitHubCreateIssueTool(mockPrisma);
    const githubCommentPrTool = new GitHubCommentPrTool(mockPrisma);
    const deleteProjectTool = new DeleteProjectTool(mockPrisma);

    toolRegistry = new ToolRegistry(
      searchTool,
      createTaskTool,
      updateTaskTool,
      createCommentTool,
      createProjectTool,
      scheduleMeetingTool,
      sendEmailTool,
      githubCreateIssueTool,
      githubCommentPrTool,
      deleteProjectTool,
    );

    policyEngine = new PolicyEngine(toolRegistry, mockPrisma);
    approvalService = new ApprovalService(mockPrisma, mockAuditService);
  });

  describe('1. Canonical JSON Hashing & Tamper-Proofing', () => {
    it('computes identical SHA-256 hash regardless of object key order', () => {
      const payload1 = {
        recipient: 'alice@nexora.dev',
        subject: 'Weekly Review',
        body: 'Here is the report',
        tags: ['report', 'weekly'],
      };
      const payload2 = {
        tags: ['report', 'weekly'],
        body: 'Here is the report',
        recipient: 'alice@nexora.dev',
        subject: 'Weekly Review',
      };

      const hash1 = computeInputHash(payload1);
      const hash2 = computeInputHash(payload2);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });

    it('computes different SHA-256 hash when payload is modified', () => {
      const original = { recipient: 'alice@nexora.dev', amount: 100 };
      const tampered = { recipient: 'evil@attacker.dev', amount: 100 };

      const originalHash = computeInputHash(original);
      const tamperedHash = computeInputHash(tampered);

      expect(originalHash).not.toBe(tamperedHash);
    });
  });

  describe('2. PolicyEngine Risk Levels & Approval Requirements', () => {
    it('evaluates create_task as LOW risk with no approval required', async () => {
      const result = await policyEngine.evaluateAction(
        'create_task',
        { title: 'Write documentation', projectId: validProjectId },
        actorAdmin,
        tenantContext,
      );

      expect(result.allowed).toBe(true);
      expect(result.riskLevel).toBe('LOW');
      expect(result.requiresApproval).toBe(false);
    });

    it('evaluates create_project as MEDIUM risk with no approval required', async () => {
      const result = await policyEngine.evaluateAction(
        'create_project',
        { name: 'New Project Alpha' },
        actorAdmin,
        tenantContext,
      );

      expect(result.allowed).toBe(true);
      expect(result.riskLevel).toBe('MEDIUM');
      expect(result.requiresApproval).toBe(false);
    });

    it('evaluates send_email as HIGH risk with mandatory approval required', async () => {
      const result = await policyEngine.evaluateAction(
        'send_email',
        {
          to: 'executive@nexora.dev',
          subject: 'Confidential Strategy',
          body: 'Quarterly review notes',
        },
        actorAdmin,
        tenantContext,
      );

      expect(result.allowed).toBe(true);
      expect(result.riskLevel).toBe('HIGH');
      expect(result.requiresApproval).toBe(true);
    });

    it('evaluates delete_project as CRITICAL risk requiring ADMIN or OWNER approval', async () => {
      const result = await policyEngine.evaluateAction(
        'delete_project',
        { projectId: validProjectId },
        actorAdmin,
        tenantContext,
      );

      expect(result.allowed).toBe(true);
      expect(result.riskLevel).toBe('CRITICAL');
      expect(result.requiresApproval).toBe(true);
      expect(result.approverMinRole).toBe('ADMIN');
    });
  });

  describe('3. ApprovalService: Create & Approve Lifecycle', () => {
    const approvalId = randomUUID();
    const runId = randomUUID();
    const testInput = {
      to: 'target@example.com',
      subject: 'Notice',
      body: 'Message content',
    };

    it('creates an approval in PENDING status with inputHash and expiration', async () => {
      const expectedHash = computeInputHash(testInput);
      const mockCreated = {
        id: approvalId,
        tenantId: validTenantId,
        agentRunId: runId,
        actionId: null,
        toolName: 'send_email',
        input: testInput,
        inputHash: expectedHash,
        riskLevel: 'HIGH',
        status: 'PENDING',
        requestedAt: new Date(),
        approvedBy: null,
        approvedAt: null,
        expiresAt: new Date(Date.now() + 3600 * 1000),
        rejectionReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockPrisma.agentApproval.create.mockResolvedValue(mockCreated);

      const approval = await approvalService.createApproval({
        tenantId: validTenantId,
        agentRunId: runId,
        toolName: 'send_email',
        input: testInput,
        riskLevel: 'HIGH',
        actor: actorAdmin,
      });

      expect(approval.id).toBe(approvalId);
      expect(approval.status).toBe('PENDING');
      expect(approval.inputHash).toBe(expectedHash);
      expect(mockRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'agent.approval_requested',
          targetId: approvalId,
        }),
        undefined,
      );
    });

    it('allows an ADMIN to approve a HIGH risk approval', async () => {
      const mockPending = {
        id: approvalId,
        tenantId: validTenantId,
        agentRunId: runId,
        toolName: 'send_email',
        input: testInput,
        inputHash: computeInputHash(testInput),
        riskLevel: 'HIGH',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600 * 1000),
      };
      mockPrisma.agentApproval.findFirst.mockResolvedValue(mockPending);
      mockPrisma.agentApproval.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.agentApproval.findUniqueOrThrow.mockResolvedValue({
        ...mockPending,
        status: 'APPROVED',
        approvedBy: actorAdmin.userId,
        approvedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        requestedAt: new Date(),
      });

      const approved = await approvalService.approve(approvalId, actorAdmin, tenantContext);

      expect(approved.status).toBe('APPROVED');
      expect(mockRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'agent.approval_granted',
          targetId: approvalId,
        }),
      );
    });

    it('blocks a MEMBER from approving an action (insufficient permissions)', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        riskLevel: 'HIGH',
        status: 'PENDING',
      });

      await expect(
        approvalService.approve(approvalId, actorMember, {
          ...tenantContext,
          role: 'MEMBER',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks a MANAGER from approving a CRITICAL risk action (requires ADMIN or OWNER)', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        riskLevel: 'CRITICAL',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });

      await expect(
        approvalService.approve(approvalId, actorManager, {
          ...tenantContext,
          role: 'MANAGER',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows an ADMIN or OWNER to approve a CRITICAL risk action', async () => {
      const mockCritical = {
        id: approvalId,
        tenantId: validTenantId,
        agentRunId: runId,
        toolName: 'delete_project',
        input: { projectId: validProjectId },
        inputHash: computeInputHash({ projectId: validProjectId }),
        riskLevel: 'CRITICAL',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600 * 1000),
      };
      mockPrisma.agentApproval.findFirst.mockResolvedValue(mockCritical);
      mockPrisma.agentApproval.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.agentApproval.findUniqueOrThrow.mockResolvedValue({
        ...mockCritical,
        status: 'APPROVED',
        approvedBy: actorAdmin.userId,
        approvedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        requestedAt: new Date(),
      });

      const approved = await approvalService.approve(approvalId, actorAdmin, tenantContext);
      expect(approved.status).toBe('APPROVED');
    });

    it('blocks approving an already EXPIRED approval request', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        riskLevel: 'HIGH',
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 60 * 1000), // Expired 1 minute ago
      });
      mockPrisma.agentApproval.update.mockResolvedValue({ status: 'EXPIRED' });

      await expect(approvalService.approve(approvalId, actorAdmin, tenantContext)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('4. ApprovalService: verifyAndConsumeApproval Security Enforcement', () => {
    const approvalId = randomUUID();
    const approvedInput = {
      to: 'trusted@nexora.dev',
      subject: 'Security Alert',
      body: 'All checks passed',
    };
    const inputHash = computeInputHash(approvedInput);

    it('fails when approval is still PENDING (approval bypass attempt)', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        toolName: 'send_email',
        input: approvedInput,
        inputHash,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });

      await expect(
        approvalService.verifyAndConsumeApproval({
          approvalId,
          toolName: 'send_email',
          input: approvedInput,
          actor: actorAdmin,
          tenant: tenantContext,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('fails when execution input is modified after approval (tampered payload)', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        toolName: 'send_email',
        input: approvedInput,
        inputHash,
        status: 'APPROVED',
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });

      const tamperedInput = {
        to: 'attacker@evil.com', // Modified recipient!
        subject: 'Security Alert',
        body: 'All checks passed',
      };

      await expect(
        approvalService.verifyAndConsumeApproval({
          approvalId,
          toolName: 'send_email',
          input: tamperedInput,
          actor: actorAdmin,
          tenant: tenantContext,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(mockRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'agent.approval_tamper_detected',
          targetId: approvalId,
        }),
      );
    });

    it('fails when approval has expired before execution (expired approval)', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        toolName: 'send_email',
        input: approvedInput,
        inputHash,
        status: 'APPROVED',
        expiresAt: new Date(Date.now() - 1000), // Expired 1 second ago
      });
      mockPrisma.agentApproval.update.mockResolvedValue({ status: 'EXPIRED' });

      await expect(
        approvalService.verifyAndConsumeApproval({
          approvalId,
          toolName: 'send_email',
          input: approvedInput,
          actor: actorAdmin,
          tenant: tenantContext,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('fails when an already EXECUTED approval is replayed (anti-replay)', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        toolName: 'send_email',
        input: approvedInput,
        inputHash,
        status: 'EXECUTED', // Already consumed
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });

      await expect(
        approvalService.verifyAndConsumeApproval({
          approvalId,
          toolName: 'send_email',
          input: approvedInput,
          actor: actorAdmin,
          tenant: tenantContext,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('fails when approval belongs to another tenant (cross-tenant attack)', async () => {
      const foreignTenantContext: TenantContext = {
        tenantId: randomUUID(),
        name: 'Foreign Tenant',
        slug: 'foreign',
        role: 'ADMIN',
      };

      // Query scoped to foreign tenant returns null
      mockPrisma.agentApproval.findFirst.mockResolvedValue(null);

      await expect(
        approvalService.verifyAndConsumeApproval({
          approvalId,
          toolName: 'send_email',
          input: approvedInput,
          actor: actorAdmin,
          tenant: foreignTenantContext,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('successfully consumes a valid approval and atomically transitions to EXECUTED', async () => {
      mockPrisma.agentApproval.findFirst.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        agentRunId: randomUUID(),
        actionId: null,
        toolName: 'send_email',
        input: approvedInput,
        inputHash,
        riskLevel: 'HIGH',
        status: 'APPROVED',
        requestedAt: new Date(),
        approvedBy: actorAdmin.userId,
        approvedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600 * 1000),
        rejectionReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockPrisma.agentApproval.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.agentApproval.findUniqueOrThrow.mockResolvedValue({
        id: approvalId,
        tenantId: validTenantId,
        agentRunId: randomUUID(),
        actionId: null,
        toolName: 'send_email',
        input: approvedInput,
        inputHash,
        riskLevel: 'HIGH',
        status: 'EXECUTED',
        requestedAt: new Date(),
        approvedBy: actorAdmin.userId,
        approvedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600 * 1000),
        rejectionReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await approvalService.verifyAndConsumeApproval({
        approvalId,
        toolName: 'send_email',
        input: approvedInput,
        actor: actorAdmin,
        tenant: tenantContext,
      });

      expect(result.status).toBe('EXECUTED');
      expect(mockApprovalUpdateMany).toHaveBeenCalledWith({
        where: {
          id: approvalId,
          tenantId: validTenantId,
          expiresAt: { gt: expect.any(Date) },
          agentRun: expect.objectContaining({ tenantId: validTenantId }),
          approver: expect.objectContaining({ status: 'ACTIVE' }),
          status: 'APPROVED',
        },
        data: { status: 'EXECUTED' },
      });
      expect(mockRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'agent.approval_executed',
          targetId: approvalId,
        }),
      );
    });
  });
});
