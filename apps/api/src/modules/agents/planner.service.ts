import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ActorContext, AgentPlan, AgentPlanStep, TenantContext } from '@nexora/contracts';
import { ContextService } from '../ai/context.service';
import { ToolRegistry } from './tool.registry';

export interface PlanOptions {
  projectId?: string;
}

@Injectable()
export class PlannerService {
  constructor(
    private readonly contextService: ContextService,
    private readonly toolRegistry: ToolRegistry,
  ) {}

  /**
   * Plans the sequence of tool execution steps to fulfill the user's goal.
   * Gathers authorized workspace context, decomposes goals, and applies deterministic
   * idempotency keys to every action step.
   */
  async createPlan(
    prompt: string,
    runId: string,
    actor: ActorContext,
    tenant: TenantContext,
    options: PlanOptions = {},
  ): Promise<AgentPlan> {
    // 1. Gather context from verified workspace records
    const context = await this.contextService.assembleContext(actor, tenant, {
      query: prompt,
      projectId: options.projectId,
      maxTokenBudget: 2000,
    });

    const lower = prompt.toLowerCase();
    const steps: AgentPlanStep[] = [];
    let stepIndex = 0;

    // 2. Deterministic step generation based on intent and requested actions
    // Step A: Search workspace if query or investigation is needed
    if (
      lower.includes('find') ||
      lower.includes('search') ||
      lower.includes('status') ||
      lower.includes('check')
    ) {
      const searchTool = this.toolRegistry.getTool('search_workspace');
      const searchInput = {
        query: prompt.slice(0, 100),
        ...(options.projectId ? { projectId: options.projectId } : {}),
        limit: 5,
      };

      steps.push({
        stepIndex: stepIndex++,
        toolName: searchTool.name,
        description: `Search workspace for records matching "${prompt.slice(0, 60)}"`,
        input: searchInput,
        riskLevel: searchTool.riskLevel,
        requiresApproval: searchTool.requiresApproval,
        idempotencyKey: this.generateIdempotencyKey(
          tenant.tenantId,
          runId,
          stepIndex,
          searchTool.name,
          searchInput,
        ),
      });
    }

    // Step B: Create Project if requested
    if (
      /\b(?:create|new|setup)\s+(?:a\s+|an\s+)?project\b/i.test(prompt) ||
      /\bproject\s+named\b/i.test(prompt) ||
      lower.includes('create project')
    ) {
      const projTool = this.toolRegistry.getTool('create_project');
      const projectName =
        this.extractProjectName(prompt) ?? `Project from Run ${runId.slice(0, 6)}`;
      const projInput = {
        name: projectName,
        description: `Automatically created by Agent for goal: ${prompt.slice(0, 120)}`,
      };

      steps.push({
        stepIndex: stepIndex++,
        toolName: projTool.name,
        description: `Create project workspace "${projectName}"`,
        input: projInput,
        riskLevel: projTool.riskLevel,
        requiresApproval: projTool.requiresApproval,
        idempotencyKey: this.generateIdempotencyKey(
          tenant.tenantId,
          runId,
          stepIndex,
          projTool.name,
          projInput,
        ),
      });
    }

    // Step C: Create Task if requested
    if (/\b(?:task|bug|feature|todo)\b/i.test(prompt)) {
      const taskTool = this.toolRegistry.getTool('create_task');
      const title = this.extractTaskTitle(prompt) ?? `Action item from: ${prompt.slice(0, 80)}`;
      const taskInput = {
        projectId:
          options.projectId ??
          context?.items?.[0]?.provenance?.projectId ??
          'a0000000-0000-4000-8000-000000000000',
        title,
        description: `Agent action plan execution: ${prompt}`,
        priority: lower.includes('urgent') ? 'URGENT' : lower.includes('high') ? 'HIGH' : 'MEDIUM',
      };

      steps.push({
        stepIndex: stepIndex++,
        toolName: taskTool.name,
        description: `Create task "${title}"`,
        input: taskInput,
        riskLevel: taskTool.riskLevel,
        requiresApproval: taskTool.requiresApproval,
        idempotencyKey: this.generateIdempotencyKey(
          tenant.tenantId,
          runId,
          stepIndex,
          taskTool.name,
          taskInput,
        ),
      });
    }

    // Step D: Send Email if requested (High Risk - Approval Required)
    if (lower.includes('email') || lower.includes('notify') || lower.includes('send alert')) {
      const emailTool = this.toolRegistry.getTool('send_email');
      const emailInput = {
        to: this.extractEmail(prompt) ?? actor.email,
        subject: `Update regarding: ${prompt.slice(0, 60)}`,
        body: `Automated agent execution update for user request: ${prompt}`,
      };

      steps.push({
        stepIndex: stepIndex++,
        toolName: emailTool.name,
        description: `Dispatch email notification to ${emailInput.to}`,
        input: emailInput,
        riskLevel: emailTool.riskLevel,
        requiresApproval: emailTool.requiresApproval, // TRUE
        idempotencyKey: this.generateIdempotencyKey(
          tenant.tenantId,
          runId,
          stepIndex,
          emailTool.name,
          emailInput,
        ),
      });
    }

    // Step E: GitHub Issue or PR comment if requested (High Risk - Approval Required)
    if (lower.includes('github issue') || lower.includes('create issue')) {
      const ghTool = this.toolRegistry.getTool('github_create_issue');
      const ghInput = {
        repository: 'nexora/core-platform',
        title: `Issue: ${prompt.slice(0, 80)}`,
        body: `Created via autonomous agent for: ${prompt}`,
      };

      steps.push({
        stepIndex: stepIndex++,
        toolName: ghTool.name,
        description: 'Create issue in GitHub repository',
        input: ghInput,
        riskLevel: ghTool.riskLevel,
        requiresApproval: ghTool.requiresApproval, // TRUE
        idempotencyKey: this.generateIdempotencyKey(
          tenant.tenantId,
          runId,
          stepIndex,
          ghTool.name,
          ghInput,
        ),
      });
    }

    // Fallback: If no specific mutation detected, default to workspace search
    if (steps.length === 0) {
      const searchTool = this.toolRegistry.getTool('search_workspace');
      const searchInput = { query: prompt.slice(0, 100), limit: 5 };
      steps.push({
        stepIndex: 0,
        toolName: searchTool.name,
        description: 'Search workspace records',
        input: searchInput,
        riskLevel: searchTool.riskLevel,
        requiresApproval: searchTool.requiresApproval,
        idempotencyKey: this.generateIdempotencyKey(
          tenant.tenantId,
          runId,
          0,
          searchTool.name,
          searchInput,
        ),
      });
    }

    return {
      goal: prompt,
      thought: `Decomposed goal into ${steps.length} sequential tool step(s) based on verified workspace context.`,
      steps,
    };
  }

  private generateIdempotencyKey(
    tenantId: string,
    runId: string,
    stepIndex: number,
    toolName: string,
    input: Record<string, unknown>,
  ): string {
    return createHash('sha256')
      .update(`${tenantId}:${runId}:${stepIndex}:${toolName}:${JSON.stringify(input)}`)
      .digest('hex');
  }

  private extractProjectName(prompt: string): string | null {
    const match = prompt.match(
      /project\s+(?:named\s+)?["']?([^"'\n,]+?)["']?(?:\s+and\b|\s+with\b|\s+for\b|$)/i,
    );
    return match && match[1] ? match[1].trim() : null;
  }

  private extractTaskTitle(prompt: string): string | null {
    const match = prompt.match(
      /task\s+(?:named\s+)?["']?([^"'\n,]+?)["']?(?:\s+and\b|\s+with\b|\s+for\b|$)/i,
    );
    return match && match[1] ? match[1].trim() : null;
  }

  private extractEmail(prompt: string): string | null {
    const match = prompt.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    return match ? match[0] : null;
  }
}
