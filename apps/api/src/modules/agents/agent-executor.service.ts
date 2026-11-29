import {
  BadRequestException,
  ForbiddenException,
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
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import { AiUsageService } from '../ai/ai-usage.service';
import { AuditService } from '../audit/audit.service';
import { ApprovalService } from './approval.service';
import { PlannerService } from './planner.service';
import { PolicyEngine } from './policy.engine';
import { ToolRegistry } from './tool.registry';

@Injectable()
export class AgentExecutorService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-agent-executor',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly planner: PlannerService,
    private readonly policyEngine: PolicyEngine,
    private readonly toolRegistry: ToolRegistry,
    private readonly auditService: AuditService,
    private readonly aiUsageService: AiUsageService,
    private readonly approvalService: ApprovalService,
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

    // 2. Strict Tenant Isolation on target project
    if (dto.projectId) {
      const project = await this.prisma.project.findFirst({
        where: { id: dto.projectId, tenantId: tenant.tenantId, deletedAt: null },
      });
      if (!project) {
        throw new ForbiddenException(
          `Cross-tenant access violation: Project ${dto.projectId} does not exist in tenant ${tenant.tenantId}`,
        );
      }
    }

    const title = dto.title ?? `Agent: ${dto.prompt.slice(0, 50)}`;

    // 3. Create Run in QUEUED state
    const run = await this.prisma.agentRun.create({
      data: {
        tenantId: tenant.tenantId,
        userId: actor.userId,
        projectId: dto.projectId,
        title,
        prompt: dto.prompt,
        status: 'QUEUED',
      },
    });

    await this.auditService.record({
      action: 'agent.run_queued',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentRun',
      targetId: run.id,
      metadata: { prompt: dto.prompt, projectId: dto.projectId },
    });

    // 4. Transition to PLANNING
    await this.prisma.agentRun.update({
      where: { id: run.id },
      data: { status: 'PLANNING' },
    });

    let plan: AgentPlan;
    try {
      plan = await this.planner.createPlan(dto.prompt, run.id, actor, tenant, {
        projectId: dto.projectId,
      });
    } catch (err: unknown) {
      if (err instanceof ForbiddenException) {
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

    // Persist generated plan with baseline planning tokens
    const planningTokens = 250;
    const planningCost = 0.0025;
    await this.prisma.agentRun.update({
      where: { id: run.id },
      data: {
        plan: plan as unknown as Prisma.InputJsonValue,
        totalSteps: plan.steps.length,
        totalTokens: planningTokens,
        estimatedCost: planningCost,
      },
    });

    // 3. Create Agent Action records
    for (const step of plan.steps) {
      await this.prisma.agentAction.create({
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

    // 4. Execute the plan steps
    return this.executeSteps(run.id, actor, tenant);
  }

  /**
   * Resumes or steps through agent execution. Handles approval gates and idempotency.
   */
  async executeSteps(
    runId: string,
    actor: ActorContext,
    tenant: TenantContext,
  ): Promise<AgentRunDto> {
    const run = await this.prisma.agentRun.findUnique({
      where: { id: runId },
      include: { actions: { orderBy: { stepIndex: 'asc' } } },
    });

    if (!run) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    if (run.status === 'COMPLETED' || run.status === 'CANCELLED' || run.status === 'FAILED') {
      return this.formatRunDto(run);
    }

    const stepContext: Record<string, unknown> = {};
    for (const a of run.actions) {
      if (a.status === 'COMPLETED' && a.output && typeof a.output === 'object') {
        const out = a.output as Record<string, unknown>;
        if (out.projectId) stepContext.projectId = out.projectId;
        if (out.taskId) stepContext.taskId = out.taskId;
      }
    }

    let accumulatedTokens = run.totalTokens > 0 ? run.totalTokens : 250;
    let accumulatedCost = Number(run.estimatedCost) > 0 ? Number(run.estimatedCost) : 0.0025;

    for (const action of run.actions) {
      if (action.status === 'COMPLETED' || action.status === 'SKIPPED') {
        continue;
      }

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

      // Check Idempotency: verify if same action was already completed
      const existingAction = await this.prisma.agentAction.findFirst({
        where: {
          tenantId: tenant.tenantId,
          idempotencyKey: action.idempotencyKey,
          status: 'COMPLETED',
        },
      });

      if (existingAction && existingAction.id !== action.id) {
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

      // Policy Evaluation & Security Sandbox
      let policyResult;
      try {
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
        const failedRun = await this.prisma.agentRun.update({
          where: { id: run.id },
          data: { status: 'FAILED', error: errorMsg },
          include: { actions: { orderBy: { stepIndex: 'asc' } } },
        });
        return this.formatRunDto(failedRun);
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

      // Execute Action
      await this.prisma.agentRun.update({
        where: { id: run.id },
        data: { status: 'EXECUTING', currentStep: action.stepIndex },
      });
      await this.prisma.agentAction.update({
        where: { id: action.id },
        data: { status: 'EXECUTING' },
      });

      const startTime = Date.now();
      try {
        const output = await this.toolRegistry.execute(
          action.toolName,
          policyResult.validatedInput,
          {
            actor,
            tenant,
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
          metadata: { latencyMs, toolName: action.toolName },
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
        accumulatedTokens += 150;
        accumulatedCost += 0.0015;
        await this.aiUsageService.recordUsage({
          tenantId: tenant.tenantId,
          userId: actor.userId,
          requestId: run.id,
          provider: 'agent-orchestrator',
          model: 'tool-executor-v1',
          operation: `TOOL:${action.toolName}`,
          inputTokens: 100,
          outputTokens: 50,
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
    const completedRun = await this.prisma.agentRun.update({
      where: { id: run.id },
      data: {
        status: 'COMPLETED',
        currentStep: run.actions.length,
        totalTokens: accumulatedTokens,
        estimatedCost: accumulatedCost,
      },
      include: { actions: { orderBy: { stepIndex: 'asc' } } },
    });

    await this.auditService.record({
      action: 'agent.run_completed',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentRun',
      targetId: run.id,
      metadata: { totalSteps: run.actions.length },
    });

    return this.formatRunDto(completedRun);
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

    if (approved) {
      if (approval) {
        await this.approvalService.approve(approval.id, actor, tenant);
      }

      await this.prisma.agentAction.update({
        where: { id: actionId },
        data: {
          status: 'APPROVED',
          approvedBy: actor.userId,
          approvedAt: new Date(),
        },
      });

      await this.auditService.record({
        action: 'agent.action_approved',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'AgentAction',
        targetId: actionId,
      });

      // Resume execution
      return this.executeSteps(runId, actor, tenant);
    } else {
      if (approval) {
        await this.approvalService.reject(approval.id, rejectionReason, actor, tenant);
      }

      await this.prisma.agentAction.update({
        where: { id: actionId },
        data: {
          status: 'REJECTED',
          rejectionReason: rejectionReason ?? 'Action rejected by human approver',
        },
      });

      const cancelledRun = await this.prisma.agentRun.update({
        where: { id: runId },
        data: {
          status: 'CANCELLED',
          error: `Action ${actionId} rejected: ${rejectionReason ?? 'No reason provided'}`,
        },
        include: { actions: { orderBy: { stepIndex: 'asc' } } },
      });

      await this.auditService.record({
        action: 'agent.action_rejected',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'AgentAction',
        targetId: actionId,
        metadata: { rejectionReason },
      });

      return this.formatRunDto(cancelledRun);
    }
  }

  /**
   * Cancels an in-progress or queued agent run.
   */
  async cancelRun(runId: string, actor: ActorContext, tenant: TenantContext): Promise<AgentRunDto> {
    const run = await this.prisma.agentRun.findFirst({
      where: { id: runId, tenantId: tenant.tenantId },
      include: { actions: { orderBy: { stepIndex: 'asc' } } },
    });

    if (!run) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    if (run.status === 'COMPLETED' || run.status === 'FAILED' || run.status === 'CANCELLED') {
      return this.formatRunDto(run);
    }

    const updated = await this.prisma.agentRun.update({
      where: { id: runId },
      data: { status: 'CANCELLED' },
      include: { actions: { orderBy: { stepIndex: 'asc' } } },
    });

    await this.prisma.agentApproval.updateMany({
      where: {
        agentRunId: runId,
        tenantId: tenant.tenantId,
        status: { in: ['PENDING', 'APPROVED'] },
      },
      data: { status: 'CANCELLED' },
    });

    await this.auditService.record({
      action: 'agent.run_cancelled',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentRun',
      targetId: runId,
    });

    return this.formatRunDto(updated);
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
    const approval = await this.approvalService.getApproval(approvalId, tenant.tenantId);

    const inputToExecute = customInput ?? approval.input;

    // 1. Policy Engine Evaluation
    const policyResult = await this.policyEngine.evaluateAction(
      approval.toolName,
      inputToExecute,
      actor,
      tenant,
    );

    // 2. Server-Side Approval Verification & Consumption (anti-tamper, anti-replay, anti-bypass)
    await this.approvalService.verifyAndConsumeApproval({
      approvalId,
      toolName: approval.toolName,
      input: inputToExecute,
      actor,
      tenant,
    });

    // 3. Execution
    const output = await this.toolRegistry.execute(approval.toolName, policyResult.validatedInput, {
      actor,
      tenant,
      runId: approval.agentRunId,
      stepIndex: 0,
      idempotencyKey: `exec-approval-${approval.id}`,
    });

    // 4. Sensitive Mutation Audit
    if (approval.toolName === 'delete_project') {
      await this.auditService.record({
        action: 'project.deleted',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'Project',
        targetId: String(policyResult.validatedInput.projectId),
        metadata: { toolName: 'delete_project', approvalId },
      });
    }

    // 5. Synchronize with linked AgentAction and AgentRun if applicable
    if (approval.actionId) {
      await this.prisma.agentAction.updateMany({
        where: { id: approval.actionId },
        data: {
          status: 'COMPLETED',
          output: output as Prisma.InputJsonValue,
        },
      });

      const run = await this.prisma.agentRun.findUnique({
        where: { id: approval.agentRunId },
        include: { actions: true },
      });
      if (run) {
        const remainingActions = run.actions.filter(
          (a) => a.status === 'PENDING' || a.status === 'WAITING_APPROVAL',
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

  /**
   * Retrieves an agent run by ID.
   */
  async getRun(runId: string, tenantId: string): Promise<AgentRunDto> {
    const run = await this.prisma.agentRun.findFirst({
      where: { id: runId, tenantId },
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
    options: { limit?: number; offset?: number; status?: string } = {},
  ): Promise<{ runs: AgentRunDto[]; total: number }> {
    const limit = Math.min(options.limit ?? 20, 100);
    const offset = options.offset ?? 0;
    const where: Prisma.AgentRunWhereInput = {
      tenantId,
      ...(options.status ? { status: options.status as AgentRunStatus } : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.agentRun.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: { actions: { orderBy: { stepIndex: 'asc' } } },
      }),
      this.prisma.agentRun.count({ where }),
    ]);

    return {
      runs: records.map((r) => this.formatRunDto(r)),
      total,
    };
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
