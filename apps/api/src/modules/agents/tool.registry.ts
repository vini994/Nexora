import { Injectable, NotFoundException } from '@nestjs/common';
import type { AgentTool, ToolContext } from './tools/tool.interface';
import { WorkspaceSearchTool } from './tools/workspace-search.tool';
import { CreateTaskTool, UpdateTaskTool } from './tools/task-tools';
import {
  CreateCommentTool,
  CreateProjectTool,
  DeleteProjectTool,
  ScheduleMeetingTool,
} from './tools/workspace-mutation-tools';
import {
  GitHubCommentPrTool,
  GitHubCreateIssueTool,
  SendEmailTool,
} from './tools/external-action-tools';

export interface ToolMetadata {
  name: string;
  description: string;
  requiredPermission: string;
  riskLevel: string;
  requiresApproval: boolean;
}

@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  constructor(
    searchWorkspace: WorkspaceSearchTool,
    createTask: CreateTaskTool,
    updateTask: UpdateTaskTool,
    createComment: CreateCommentTool,
    createProject: CreateProjectTool,
    scheduleMeeting: ScheduleMeetingTool,
    sendEmail: SendEmailTool,
    githubCreateIssue: GitHubCreateIssueTool,
    githubCommentPr: GitHubCommentPrTool,
    deleteProject: DeleteProjectTool,
  ) {
    this.register(searchWorkspace);
    this.register(createTask);
    this.register(updateTask);
    this.register(createComment);
    this.register(createProject);
    this.register(scheduleMeeting);
    this.register(sendEmail);
    this.register(githubCreateIssue);
    this.register(githubCommentPr);
    this.register(deleteProject);
  }

  register(tool: AgentTool): void {
    this.tools.set(tool.name, tool);
  }

  getTool(name: string): AgentTool {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new NotFoundException(`Tool '${name}' is not registered in ToolRegistry`);
    }
    return tool;
  }

  hasTool(name: string): boolean {
    return this.tools.has(name);
  }

  listTools(): ToolMetadata[] {
    return Array.from(this.tools.values()).map((tool) => ({
      name: tool.name,
      description: tool.description,
      requiredPermission: tool.requiredPermission,
      riskLevel: tool.riskLevel,
      requiresApproval: tool.requiresApproval,
    }));
  }

  /**
   * Executes a tool via the registry after passing all policy checks.
   * INVARIANT: The LLM must NEVER execute SQL, shell, or raw database mutations directly.
   * All actions must flow through this controlled registry.
   */
  async execute(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<unknown> {
    const tool = this.getTool(name);
    const validated = tool.inputSchema.parse(input);
    return tool.execute(validated, ctx);
  }
}
