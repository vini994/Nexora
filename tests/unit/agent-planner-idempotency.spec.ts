import type { ProjectsService } from '../../apps/api/src/modules/projects/projects.service';
import type { TasksService } from '../../apps/api/src/modules/tasks/tasks.service';
import { randomUUID } from 'node:crypto';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import type { PrismaService } from '@nexora/database';
import type { ContextService } from '../../apps/api/src/modules/ai/context.service';
import { PlannerService } from '../../apps/api/src/modules/agents/planner.service';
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

describe('Phase 11 Unit: Agent Planner & Idempotency Generation', () => {
  let plannerService: PlannerService;
  let toolRegistry: ToolRegistry;

  const mockPrisma = {} as unknown as PrismaService;
  const mockContextService = {
    assembleContext: jest.fn(),
  } as unknown as ContextService & { assembleContext: jest.Mock };

  const tenantA: TenantContext = {
    tenantId: randomUUID(),
    name: 'Tenant Alpha',
    slug: 'tenant-a',
    role: 'ADMIN',
  };

  const actorAdmin: ActorContext = {
    userId: 'user-admin-1',
    name: 'Admin User',
    email: 'admin@nexora.dev',
    role: 'ADMIN',
    permissions: ['agent.execute', 'agent.approve'],
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockContextService.assembleContext.mockResolvedValue({
      items: [],
      totalTokens: 100,
      truncated: false,
      droppedItemCount: 0,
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

    plannerService = new PlannerService(mockContextService, toolRegistry);
  });

  describe('Plan Decomposition & Step Generation', () => {
    it('should generate steps for search and creation based on goal prompt', async () => {
      const plan = await plannerService.createPlan(
        'Search the workspace and create a task for quarterly sprint planning',
        'run-uuid-1',
        actorAdmin,
        tenantA,
      );

      expect(plan.steps.length).toBeGreaterThanOrEqual(2);
      expect(plan.steps[0]!.toolName).toBe('search_workspace');
      expect(plan.steps[1]!.toolName).toBe('create_task');
      expect(plan.steps[0]!.riskLevel).toBe('LOW');
      expect(plan.steps[0]!.requiresApproval).toBe(false);
    });

    it('should correctly flag high-risk external tools with requiresApproval', async () => {
      const plan = await plannerService.createPlan(
        'Send an email to stakeholders and create a GitHub issue for the migration',
        'run-uuid-2',
        actorAdmin,
        tenantA,
      );

      const emailStep = plan.steps.find((s) => s.toolName === 'send_email');
      expect(emailStep).toBeDefined();
      expect(emailStep?.riskLevel).toBe('HIGH');
      expect(emailStep?.requiresApproval).toBe(true);

      const githubStep = plan.steps.find((s) => s.toolName === 'github_create_issue');
      expect(githubStep).toBeDefined();
      expect(githubStep?.riskLevel).toBe('HIGH');
      expect(githubStep?.requiresApproval).toBe(true);
    });
  });

  describe('Idempotency Key Determinism', () => {
    it('should generate reproducible idempotency keys for identical runs, steps and inputs', async () => {
      const plan1 = await plannerService.createPlan(
        'Create a project named Alpha and create task Setup CI',
        'run-uuid-fixed',
        actorAdmin,
        tenantA,
      );

      const plan2 = await plannerService.createPlan(
        'Create a project named Alpha and create task Setup CI',
        'run-uuid-fixed',
        actorAdmin,
        tenantA,
      );

      expect(plan1.steps.length).toBe(plan2.steps.length);
      for (let i = 0; i < plan1.steps.length; i++) {
        expect(plan1.steps[i]!.idempotencyKey).toBe(plan2.steps[i]!.idempotencyKey);
        expect(plan1.steps[i]!.idempotencyKey.length).toBe(64); // SHA-256 hex string
      }
    });

    it('should generate distinct idempotency keys across different runs or different tenants', async () => {
      const tenantB: TenantContext = {
        tenantId: randomUUID(),
        name: 'Tenant Beta',
        slug: 'tenant-b',
        role: 'ADMIN',
      };

      const planA = await plannerService.createPlan(
        'Create a project named Beta',
        'run-uuid-3',
        actorAdmin,
        tenantA,
      );

      const planB = await plannerService.createPlan(
        'Create a project named Beta',
        'run-uuid-3',
        actorAdmin,
        tenantB,
      );

      expect(planA.steps[0]!.idempotencyKey).not.toBe(planB.steps[0]!.idempotencyKey);
    });
  });
});
