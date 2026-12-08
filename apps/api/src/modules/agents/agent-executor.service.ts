import { readPage, sortDirection, type PageOptions } from '../../read-pagination';
import { agentRunVisibility } from './run-visibility';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  roleHasPermission,
  type ActorContext,
  type AgentActionDto,
  type AgentPlan,
  type AgentRunDto,
  type AgentRunStatus,
  type CreateAgentRunDto,
  type TenantContext,
} from '@nexora/contracts';
import { BackgroundJobsService, EntitlementService, PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import { AiUsageService } from '../ai/ai-usage.service';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import { ApprovalService } from './approval.service';
import { PlannerService } from './planner.service';
import { PolicyEngine } from './policy.engine';
import { ToolRegistry } from './tool.registry';

const maxSteps = 12;
const maxExecutionMs = 45_000;
const readableProjectRoles = ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const;

@Injectable()
export class AgentExecutorService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-agent-executor',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: BackgroundJobsService,
    private readonly planner: PlannerService,
    private readonly policyEngine: PolicyEngine,
    private readonly toolRegistry: ToolRegistry,
    private readonly auditService: AuditService,
    private readonly aiUsageService: AiUsageService,
    private readonly approvalService: ApprovalService,
    private readonly entitlements: EntitlementService,
    private readonly projectAuthorization: ProjectAuthorizationService,
  ) {}

  /**
   * Initializes and executes an agent run through the full lifecycle:
   * request
   * → planner
   * → context
   * → tool selection
   * → policy
   * → approval decision
   * → execution
   * → result
   * → audit
   */
  async startRun(
    actor: ActorContext,
    tenant: TenantContext,
    dto: CreateAgentRunDto,
  ): Promise<AgentRunDto> {
    // 1. Security Inspection: Block malicious SQL/Shell injection or prototype pollution upfront
    this.policyEngine.inspectMaliciousPatterns({
      prompt: dto.prompt,
      ...(dto.title ? { title: dto.title } : {}),
    });

    if (dto.projectId)
      await this.projectAuthorization.assertProjectAccess(
        actor,
        tenant,
        dto.projectId,
        readableProjectRoles,
      );

    await this.entitlements.requireFeature(tenant.tenantId, 'AGENTS');
    await this.aiUsageService.checkBudgetLimit(tenant.tenantId);

    const title = dto.title ?? `Agent: ${dto.prompt.slice(0, 50)}`;

    // 3. Create Run in QUEUED state
    const run = await this.prisma.$transaction(async (tx) => {
      const createdAt = await this.entitlements.reserveResource(
        tx,
        tenant.tenantId,
        'agentRuns',
        1n,
        'AGENTS',
      );
      const created = await tx.agentRun.create({
        data: {
          createdAt,
          tenantId: tenant.tenantId,
          userId: actor.userId,
          projectId: dto.projectId,
          title,
          prompt: dto.prompt,
          status: 'QUEUED',
        },
      });

      if (dto.defer)
        await this.jobs.enqueue(tx, {
          tenantId: tenant.tenantId,
          kind: 'AGENT_START',
          key: created.id,
          payload: { runId: created.id },
        });
      return created;
    });

    await this.auditService.record({
      action: 'agent.run_queued',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentRun',
      targetId: run.id,
      metadata: { prompt: dto.prompt, projectId: dto.projectId },
    });

    if (dto.defer) return this.getRun(run.id, tenant.tenantId);
    return this.planAndExecute(run.id, actor, tenant);
  }

  async planAndExecute(
    runId: string,
    actor: ActorContext,
    tenant: TenantContext,
    assertLease?: () => Promise<void>,
    beforeEffect?: () => Promise<void>,
  ) {
    const run = await this.prisma.agentRun.findUniqueOrThrow({
      where: { id: runId, tenantId: tenant.tenantId },
    });
    if (run.status === 'PLANNING' && run.plan && assertLease)
      return this.executeSteps(runId, actor, tenant, assertLease, beforeEffect);
    if (run.status !== 'QUEUED' && !(run.status === 'PLANNING' && assertLease))
      return this.getRun(run.id, tenant.tenantId);
    await this.entitlements.requireFeature(tenant.tenantId, 'AGENTS');
    await this.aiUsageService.checkBudgetLimit(tenant.tenantId);
    await assertLease?.();
    // 4. Transition to PLANNING
    const claimed = await this.prisma.agentRun.updateMany({
      where: { id: run.id, tenantId: tenant.tenantId, status: run.status },
      data: { status: 'PLANNING' },
    });
    if (!claimed.count) return this.getRun(run.id, tenant.tenantId);

    let plan: AgentPlan;
    try {
      await this.requireRunProject(actor, tenant, run.projectId);
      plan = await this.planner.createPlan(run.prompt, run.id, actor, tenant, {
        projectId: run.projectId ?? undefined,
      });
      if (plan.steps.length > maxSteps)
        throw new BadRequestException('Agent plan step limit exceeded');
    } catch (err: unknown) {
      if (err instanceof HttpException && [403, 404].includes(err.getStatus())) {
        await this.prisma.agentRun.update({
          where: { id: run.id },
          data: { status: 'FAILED', error: err.message },
        });
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      await this.prisma.agentRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', error: `Planning failed: ${msg}` },
      });
      throw new BadRequestException(`Agent planning failed: ${msg}`);
    }

    await assertLease?.();
    const persisted = await this.prisma.$transaction(async (tx) => {
      // The rule-based planner makes no model request.
      const updated = await tx.agentRun.updateMany({
        where: {
          id: run.id,
          tenantId: tenant.tenantId,
          status: 'PLANNING',
          plan: { equals: Prisma.DbNull },
        },
        data: {
          plan: plan as unknown as Prisma.InputJsonValue,
          totalSteps: plan.steps.length,
        },
      });

      if (!updated.count) return false;

      // 3. Create Agent Action records
      for (const step of plan.steps) {
        await tx.agentAction.create({
          data: {
            agentRunId: run.id,
            tenantId: tenant.tenantId,
            stepIndex: step.stepIndex,
            toolName: step.toolName,
            input: step.input as unknown as Prisma.InputJsonValue,
            riskLevel: step.riskLevel,
            requiresApproval: step.requiresApproval,
            idempotencyKey: step.idempotencyKey,
            status: 'PENDING',
          },
        });
      }
      return true;
    });
    if (!persisted) return this.getRun(run.id, tenant.tenantId);

    // 4. Execute the plan steps
    return this.executeSteps(run.id, actor, tenant, assertLease, beforeEffect);
  }

  /**
   * Resumes or steps through agent execution. Handles approval gates and idempotency.
   */
  async executeSteps(
    runId: string,
    caller: ActorContext,
    tenant: TenantContext,
    assertLease?: () => Promise<void>,
    beforeEffect?: () => Promise<void>,
  ): Promise<AgentRunDto> {
    const deadline = Date.now() + maxExecutionMs;
    const run = await this.prisma.agentRun.findUnique({
      where: { id: runId, tenantId: tenant.tenantId },
      include: {
        user: { select: { id: true, email: true, name: true } },
        actions: { orderBy: { stepIndex: 'asc' } },
      },
    });

    if (!run) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    if (
      run.status === 'COMPLETED' ||
      run.status === 'CANCELLED' ||
      run.status === 'FAILED' ||
      run.status === 'EXPIRED'
    ) {
      return this.formatRunDto(run);
    }

    await this.entitlements.requireFeature(tenant.tenantId, 'AGENTS');
    await this.aiUsageService.checkBudgetLimit(tenant.tenantId);

    const actor: ActorContext =
      run.userId === caller.userId
        ? caller
        : {
            userId: run.user.id,
            email: run.user.email,
            name: run.user.name,
            tenantId: run.tenantId,
          };
    const stepContext: Record<string, unknown> = {};
    for (const a of run.actions) {
      if (a.status === 'COMPLETED' && a.output && typeof a.output === 'object') {
        const out = a.output as Record<string, unknown>;
        if (out.projectId) stepContext.projectId = out.projectId;
        if (out.taskId) stepContext.taskId = out.taskId;
      }
    }

    const accumulatedTokens = run.totalTokens;
    const accumulatedCost = run.estimatedCost;

    for (const action of run.actions) {
      await assertLease?.();
      if (action.status === 'COMPLETED' || action.status === 'SKIPPED') {
        continue;
      }

      if (!['PENDING', 'APPROVED'].includes(action.status))
        return this.getRun(run.id, tenant.tenantId);

      // Context chaining from preceding steps
      const actionInput = { ...(action.input as Record<string, unknown>) };
      if (
        stepContext.projectId &&
        (!actionInput.projectId || actionInput.projectId === 'a0000000-0000-4000-8000-000000000000')
      ) {
        actionInput.projectId = stepContext.projectId;
      }
      if (stepContext.taskId && !actionInput.taskId) {
        actionInput.taskId = stepContext.taskId;
      }

      // Policy Evaluation & Security Sandbox
      let policyResult;
      try {
        await this.requireRunProject(actor, tenant, run.projectId);
        policyResult = await this.policyEngine.evaluateAction(
          action.toolName,
          actionInput,
          actor,
          tenant,
        );
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        await this.prisma.agentAction.update({
          where: { id: action.id },
          data: { status: 'FAILED', error: errorMsg },
        });
        await this.prisma.agentRun.updateMany({
          where: { id: run.id, tenantId: tenant.tenantId, status: 'EXECUTING' },
          data: {
            status: 'FAILED',
            error: `Step ${action.stepIndex} (${action.toolName}) failed: ${errorMsg}`,
          },
        });
        return this.getRun(run.id, tenant.tenantId);
      }

      // Check Idempotency: verify if same action was already completed
      const existingAction = await this.prisma.agentAction.findFirst({
        where: {
          tenantId: tenant.tenantId,
          idempotencyKey: action.idempotencyKey,
          toolName: action.toolName,
          agentRun: { userId: run.userId, tenantId: tenant.tenantId },
          status: 'COMPLETED',
        },
      });

      if (!policyResult.requiresApproval && existingAction && existingAction.id !== action.id) {
        this.logger.log(
          `Idempotency hit for action ${action.id}: Reusing cached result from ${existingAction.id}`,
          AgentExecutorService.name,
        );
        await this.prisma.agentAction.update({
          where: { id: action.id },
          data: {
            status: 'COMPLETED',
            output: existingAction.output as Prisma.InputJsonValue,
          },
        });
        continue;
      }

      // Approval Gate: High-risk or policy-flagged actions require human approval
      if (policyResult.requiresApproval && action.status !== 'APPROVED') {
        const approval = await this.prisma.agentApproval.findFirst({
          where: {
            tenantId: tenant.tenantId,
            agentRunId: run.id,
            actionId: action.id,
          },
        });
        if (!approval) {
          await this.approvalService.createApproval({
            tenantId: tenant.tenantId,
            agentRunId: run.id,
            actionId: action.id,
            toolName: action.toolName,
            input: policyResult.validatedInput,
            riskLevel: policyResult.riskLevel,
            projectRestricted: Boolean(run.projectId || run.projectRestricted),
            actor,
          });
        }

        await this.prisma.agentAction.update({
          where: { id: action.id },
          data: { status: 'WAITING_APPROVAL' },
        });

        const waitingRun = await this.prisma.agentRun.update({
          where: { id: run.id },
          data: { status: 'WAITING_FOR_APPROVAL' },
          include: { actions: { orderBy: { stepIndex: 'asc' } } },
        });

        await this.auditService.record({
          action: 'agent.action_waiting_approval',
          tenantId: tenant.tenantId,
          actorUserId: actor.userId,
          targetType: 'AgentAction',
          targetId: action.id,
          metadata: {
            toolName: action.toolName,
            riskLevel: action.riskLevel,
            stepIndex: action.stepIndex,
          },
        });

        return this.formatRunDto(waitingRun);
      }

      if (policyResult.requiredPermission === 'integration.manage')
        await this.entitlements.requireFeature(tenant.tenantId, 'INTEGRATIONS');
      await beforeEffect?.();

      // If action requires approval and is APPROVED, verify & consume approval record
      if (policyResult.requiresApproval) {
        const approval = await this.prisma.agentApproval.findFirst({
          where: {
            tenantId: tenant.tenantId,
            agentRunId: run.id,
            actionId: action.id,
          },
        });

        if (!approval) {
          throw new ForbiddenException(
            `Approval bypass attempt: No approval record found for action '${action.toolName}'`,
          );
        }

        await this.approvalService.verifyAndConsumeApproval({
          approvalId: approval.id,
          toolName: action.toolName,
          input: policyResult.validatedInput,
          actor,
          tenant,
        });
      }

      const claim = await this.prisma.agentAction.updateMany({
        where: {
          id: action.id,
          tenantId: tenant.tenantId,
          agentRunId: run.id,
          status: { in: ['PENDING', 'APPROVED'] },
          agentRun: { status: { in: ['PLANNING', 'EXECUTING', 'WAITING_FOR_APPROVAL', 'QUEUED'] } },
        },
        data: { status: 'EXECUTING' },
      });
      if (!claim.count) return this.getRun(run.id, tenant.tenantId);
      await this.prisma.agentRun.updateMany({
        where: { id: run.id, status: { notIn: ['CANCELLED', 'FAILED', 'COMPLETED', 'EXPIRED'] } },
        data: { status: 'EXECUTING', currentStep: action.stepIndex },
      });

      const startTime = Date.now();
      try {
        await assertLease?.();
        if (Date.now() >= deadline)
          throw new BadRequestException('Agent execution time limit exceeded');
        await this.policyEngine.evaluateAction(
          action.toolName,
          policyResult.validatedInput,
          actor,
          tenant,
        );
        const stillRunning = await this.prisma.agentRun.findFirst({
          where: { id: run.id, tenantId: tenant.tenantId, status: 'EXECUTING' },
          select: { id: true },
        });
        if (!stillRunning) throw new ForbiddenException('Agent run is no longer executable');
        const output = await this.toolRegistry.execute(
          action.toolName,
          policyResult.validatedInput,
          {
            actor: { ...actor, role: policyResult.actorRole },
            tenant: { ...tenant, role: policyResult.actorRole },
            runId: run.id,
            stepIndex: action.stepIndex,
            idempotencyKey: action.idempotencyKey,
          },
        );

        const latencyMs = Date.now() - startTime;

        await this.prisma.agentAction.update({
          where: { id: action.id },
          data: {
            status: 'COMPLETED',
            output: output as Prisma.InputJsonValue,
            latencyMs,
          },
        });

        // Propagate output context to subsequent steps
        if (output && typeof output === 'object') {
          const out = output as Record<string, unknown>;
          if (out.projectId) stepContext.projectId = out.projectId;
          if (out.taskId) stepContext.taskId = out.taskId;
        }

        // Audit execution
        await this.auditService.record({
          action: `agent.tool_executed:${action.toolName}`,
          tenantId: tenant.tenantId,
          actorUserId: actor.userId,
          targetType: 'AgentAction',
          targetId: action.id,
          metadata: { agentRunId: run.id, latencyMs, toolName: action.toolName },
        });

        // Sensitive Mutation Audit Log
        if (action.toolName === 'delete_project') {
          await this.auditService.record({
            action: 'project.deleted',
            tenantId: tenant.tenantId,
            actorUserId: actor.userId,
            targetType: 'Project',
            targetId: String(policyResult.validatedInput.projectId),
            metadata: { toolName: 'delete_project', actionId: action.id },
          });
        }

        // Record AI Usage

        await this.aiUsageService.recordUsage({
          tenantId: tenant.tenantId,
          userId: actor.userId,
          requestId: run.id,
          provider: 'agent-orchestrator',
          model: 'tool-executor-v1',
          operation: `TOOL:${action.toolName}`,
          inputTokens: 0,
          outputTokens: 0,
          latencyMs,
          metadata: { runId: run.id, toolName: action.toolName },
        });
      } catch (err: unknown) {
        const latencyMs = Date.now() - startTime;
        const errorMsg = err instanceof Error ? err.message : String(err);

        await this.prisma.agentAction.update({
          where: { id: action.id },
          data: {
            status: 'FAILED',
            error: errorMsg,
            latencyMs,
          },
        });

        const failedRun = await this.prisma.agentRun.update({
          where: { id: run.id },
          data: {
            status: 'FAILED',
            error: `Step ${action.stepIndex} (${action.toolName}) failed: ${errorMsg}`,
          },
          include: { actions: { orderBy: { stepIndex: 'asc' } } },
        });

        return this.formatRunDto(failedRun);
      }
    }

    // All steps completed successfully
    const completed = await this.prisma.agentRun.updateMany({
      where: {
        id: run.id,
        tenantId: tenant.tenantId,
        status: { in: ['QUEUED', 'PLANNING', 'EXECUTING', 'WAITING_FOR_APPROVAL'] },
      },
      data: {
        status: 'COMPLETED',
        currentStep: run.actions.length,
        totalTokens: accumulatedTokens,
        estimatedCost: accumulatedCost,
      },
    });

    if (!completed.count) return this.getRun(run.id, tenant.tenantId);

    await this.auditService.record({
      action: 'agent.run_completed',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentRun',
      targetId: run.id,
      metadata: { totalSteps: run.actions.length },
    });

    return this.getRun(run.id, tenant.tenantId);
  }

  /**
   * Approves or rejects an action waiting for human authorization.
   */
  async approveAction(
    runId: string,
    actionId: string,
    approved: boolean,
    rejectionReason: string | undefined,
    actor: ActorContext,
    tenant: TenantContext,
  ): Promise<AgentRunDto> {
    // 1. Authorization: verify approver has 'agent.approve' permission
    const hasApprovePermission = roleHasPermission(actor.role ?? tenant.role, 'agent.approve');
    if (!hasApprovePermission) {
      throw new ForbiddenException(
        `User ${actor.userId} does not have 'agent.approve' permission required to authorize actions`,
      );
    }

    // 2. Fetch action and verify tenant and status
    const action = await this.prisma.agentAction.findFirst({
      where: {
        id: actionId,
        agentRunId: runId,
        agentRun: { projectRestricted: false, ...agentRunVisibility(tenant.tenantId, actor) },
        tenantId: tenant.tenantId,
      },
    });

    if (!action) {
      throw new NotFoundException(`Action ${actionId} not found in agent run ${runId}`);
    }

    if (action.status !== 'WAITING_APPROVAL') {
      throw new BadRequestException(
        `Action ${actionId} is currently in '${action.status}' state and cannot be approved/rejected`,
      );
    }

    // 3. Find linked AgentApproval record
    const approval = await this.prisma.agentApproval.findFirst({
      where: {
        tenantId: tenant.tenantId,
        agentRunId: runId,
        actionId,
      },
    });

    if (!approval) throw new ForbiddenException('Missing linked approval record');
    if (approved) {
      await this.approvalService.approve(approval.id, actor, tenant);

      await this.auditService.record({
        action: 'agent.action_approved',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'AgentAction',
        targetId: actionId,
      });

      // Resume execution
      const deferred = await this.prisma.backgroundJob.findUnique({
        where: {
          tenantId_kind_key: {
            tenantId: tenant.tenantId,
            kind: 'AGENT_START',
            key: runId,
          },
        },
      });
      if (deferred) return this.getRun(runId, tenant.tenantId);
      return this.executeSteps(runId, actor, tenant);
    } else {
      await this.approvalService.reject(approval.id, rejectionReason, actor, tenant);

      await this.auditService.record({
        action: 'agent.action_rejected',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'AgentAction',
        targetId: actionId,
        metadata: { rejectionReason },
      });

      return this.getRun(runId, tenant.tenantId);
    }
  }

  /**
   * Cancels an in-progress or queued agent run.
   */
  async cancelRun(runId: string, actor: ActorContext, tenant: TenantContext): Promise<AgentRunDto> {
    const run = await this.prisma.agentRun.findFirst({
      where: {
        id: runId,
        tenantId: tenant.tenantId,
        ...agentRunVisibility(tenant.tenantId, actor),
      },
      include: { actions: { orderBy: { stepIndex: 'asc' } } },
    });

    if (!run) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    if (run.status === 'COMPLETED' || run.status === 'FAILED' || run.status === 'CANCELLED') {
      return this.formatRunDto(run);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const cancelled = await tx.agentRun.updateMany({
        where: {
          id: runId,
          tenantId: tenant.tenantId,
          status: { notIn: ['COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED'] },
        },
        data: { status: 'CANCELLED' },
      });
      if (!cancelled.count) return false;

      await tx.agentApproval.updateMany({
        where: {
          agentRunId: runId,
          tenantId: tenant.tenantId,
          status: { in: ['PENDING', 'APPROVED'] },
        },
        data: { status: 'CANCELLED' },
      });

      return true;
    });

    if (updated)
      await this.auditService.record({
        action: 'agent.run_cancelled',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'AgentRun',
        targetId: runId,
      });

    return this.getRun(runId, tenant.tenantId, actor);
  }

  /**
   * Executes an action directly via its verified AgentApproval.
   * Server-side enforcement guarantees:
   * - Validated against policy engine
   * - Verified against approval status, expiration, tampering, and replay
   * - Produces full append-only audit trail
   */
  async executeApprovedAction(
    approvalId: string,
    customInput: Record<string, unknown> | undefined,
    actor: ActorContext,
    tenant: TenantContext,
  ): Promise<{ approvalId: string; toolName: string; status: string; output: unknown }> {
    const approval = await this.approvalService.getApproval(approvalId, tenant.tenantId, actor);

    if (
      approval.actionId &&
      (await this.prisma.backgroundJob.findUnique({
        where: {
          tenantId_kind_key: {
            tenantId: tenant.tenantId,
            kind: 'AGENT_START',
            key: approval.agentRunId,
          },
        },
      }))
    )
      throw new BadRequestException('Deferred runs resume through their approval job');

    await this.entitlements.requireFeature(tenant.tenantId, 'AGENTS');
    await this.aiUsageService.checkBudgetLimit(tenant.tenantId);

    const inputToExecute = customInput ?? approval.input;

    // 1. Policy Engine Evaluation
    const policyResult = await this.policyEngine.evaluateAction(
      approval.toolName,
      inputToExecute,
      actor,
      tenant,
    );

    const origin = await this.prisma.agentRun.findUniqueOrThrow({
      where: { id: approval.agentRunId, tenantId: tenant.tenantId },
      select: { projectId: true, user: { select: { id: true, email: true, name: true } } },
    });
    const requester: ActorContext = {
      userId: origin.user.id,
      name: origin.user.name,
      email: origin.user.email,
      tenantId: tenant.tenantId,
    };
    await this.requireRunProject(requester, tenant, origin.projectId);
    if (origin.user.id !== actor.userId) {
      await this.policyEngine.evaluateAction(approval.toolName, inputToExecute, requester, tenant);
    }

    if (policyResult.requiredPermission === 'integration.manage')
      await this.entitlements.requireFeature(tenant.tenantId, 'INTEGRATIONS');

    // 2. Server-Side Approval Verification & Consumption (anti-tamper, anti-replay, anti-bypass)
    await this.approvalService.verifyAndConsumeApproval({
      approvalId,
      toolName: approval.toolName,
      input: inputToExecute,
      actor,
      tenant,
    });

    // Revalidate permission after approval consumption and immediately before tool execution.
    await this.policyEngine.evaluateAction(
      approval.toolName,
      policyResult.validatedInput,
      actor,
      tenant,
    );
    if (origin.user.id !== actor.userId)
      await this.policyEngine.evaluateAction(
        approval.toolName,
        policyResult.validatedInput,
        requester,
        tenant,
      );
    await this.requireRunProject(requester, tenant, origin.projectId);
    // 3. Execution
    const output = await this.toolRegistry.execute(approval.toolName, policyResult.validatedInput, {
      actor: { ...actor, role: policyResult.actorRole },
      tenant: { ...tenant, role: policyResult.actorRole },
      runId: approval.agentRunId,
      stepIndex: 0,
      idempotencyKey: `exec-approval-${approval.id}`,
    });

    const auditMetadata = {
      agentRunId: approval.agentRunId,
      actionId: approval.actionId ?? null,
      approvalId,
      toolName: approval.toolName,
    };
    await this.auditService.record({
      action: `agent.tool_executed:${approval.toolName}`,
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: approval.actionId ? 'AgentAction' : 'AgentApproval',
      targetId: approval.actionId ?? approvalId,
      metadata: auditMetadata,
    });

    // 4. Sensitive Mutation Audit
    if (approval.toolName === 'delete_project') {
      await this.auditService.record({
        action: 'project.deleted',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'Project',
        targetId: String(policyResult.validatedInput.projectId),
        metadata: auditMetadata,
      });
    }

    // 5. Synchronize with linked AgentAction and AgentRun if applicable
    if (approval.actionId) {
      await this.prisma.agentAction.updateMany({
        where: {
          id: approval.actionId,
          tenantId: tenant.tenantId,
          agentRunId: approval.agentRunId,
          status: 'APPROVED',
        },
        data: {
          status: 'COMPLETED',
          output: output as Prisma.InputJsonValue,
        },
      });

      const run = await this.prisma.agentRun.findUnique({
        where: { id: approval.agentRunId, tenantId: tenant.tenantId },
        include: { actions: true },
      });
      if (run) {
        const remainingActions = run.actions.filter(
          (a) => a.status !== 'COMPLETED' && a.status !== 'SKIPPED',
        );
        if (remainingActions.length === 0) {
          await this.prisma.agentRun.update({
            where: { id: run.id },
            data: { status: 'COMPLETED' },
          });
        }
      }
    }

    return {
      approvalId,
      toolName: approval.toolName,
      status: 'EXECUTED',
      output,
    };
  }

  private async requireRunProject(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string | null,
  ) {
    if (!projectId) return;
    const membership = await this.prisma.membership.findFirst({
      where: {
        tenantId: tenant.tenantId,
        userId: actor.userId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        tenant: { status: 'ACTIVE' },
      },
      select: { role: true },
    });
    if (!membership)
      throw new ForbiddenException('Active workspace membership is required for the run');
    await this.projectAuthorization.assertProjectAccess(
      actor,
      { ...tenant, role: membership.role },
      projectId,
      readableProjectRoles,
    );
  }

  /**
   * Retrieves an agent run by ID.
   */
  async getRun(runId: string, tenantId: string, actor?: ActorContext): Promise<AgentRunDto> {
    const run = await this.prisma.agentRun.findFirst({
      where: { id: runId, tenantId, ...agentRunVisibility(tenantId, actor) },
      include: { actions: { orderBy: { stepIndex: 'asc' } } },
    });

    if (!run) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    return this.formatRunDto(run);
  }

  /**
   * Lists agent runs for tenant.
   */
  async listRuns(
    tenantId: string,
    options: Partial<PageOptions> & { status?: string; q?: string } = {},
    actor?: ActorContext,
  ): Promise<{ runs: AgentRunDto[]; total: number; nextCursor: string | null }> {
    const limit = Math.min(options.limit ?? 20, 100);
    const offset = options.offset ?? 0;
    const where: Prisma.AgentRunWhereInput = {
      tenantId,
      ...agentRunVisibility(tenantId, actor),
      ...(options.q?.trim() ? { title: { contains: options.q.trim(), mode: 'insensitive' } } : {}),
      ...(options.status ? { status: options.status as AgentRunStatus } : {}),
    };

    return this.prisma.$transaction(
      async (tx) => {
        const direction = sortDirection(options);
        const [page, total] = await Promise.all([
          readPage(
            { ...options, limit, offset },
            (id) => tx.agentRun.findFirst({ where: { ...where, id }, select: { id: true } }),
            (paging) =>
              tx.agentRun.findMany({
                where,
                ...paging,
                orderBy: [{ createdAt: direction }, { id: direction }],
                include: { actions: { orderBy: { stepIndex: 'asc' } } },
              }),
          ),
          tx.agentRun.count({ where }),
        ]);
        return {
          runs: page.items.map((run) => this.formatRunDto(run)),
          total,
          nextCursor: page.nextCursor,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  private formatRunDto(
    run: Prisma.AgentRunGetPayload<{ include: { actions: true } }>,
  ): AgentRunDto {
    return {
      id: run.id,
      tenantId: run.tenantId,
      userId: run.userId,
      projectId: run.projectId,
      title: run.title,
      prompt: run.prompt,
      status: run.status,
      plan: run.plan as unknown as AgentPlan,
      currentStep: run.currentStep,
      totalSteps: run.totalSteps,
      totalTokens: run.totalTokens,
      estimatedCost: Number(run.estimatedCost),
      error: run.error,
      actions: run.actions.map((a) => this.formatActionDto(a)),
      createdAt: run.createdAt.toISOString(),
      updatedAt: run.updatedAt.toISOString(),
    };
  }

  private formatActionDto(action: Prisma.AgentActionGetPayload<object>): AgentActionDto {
    return {
      id: action.id,
      agentRunId: action.agentRunId,
      stepIndex: action.stepIndex,
      toolName: action.toolName,
      input: action.input as Record<string, unknown>,
      output: action.output,
      status: action.status,
      riskLevel: action.riskLevel,
      requiresApproval: action.requiresApproval,
      idempotencyKey: action.idempotencyKey,
      approvedBy: action.approvedBy,
      approvedAt: action.approvedAt?.toISOString() ?? null,
      rejectionReason: action.rejectionReason,
      error: action.error,
      latencyMs: action.latencyMs,
      createdAt: action.createdAt.toISOString(),
      updatedAt: action.updatedAt.toISOString(),
    };
  }
}
