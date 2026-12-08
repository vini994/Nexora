import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { ObservabilityModule } from '@nexora/observability';
import { ProjectsModule } from '../projects/projects.module';
import { TasksModule } from '../tasks/tasks.module';
import { AiModule } from '../ai/ai.module';
import { AgentExecutorService } from './agent-executor.service';
import { AgentsController } from './agents.controller';
import { ApprovalService } from './approval.service';
import { PlannerService } from './planner.service';
import { PolicyEngine } from './policy.engine';
import { ToolRegistry } from './tool.registry';
import {
  GitHubCommentPrTool,
  GitHubCreateIssueTool,
  SendEmailTool,
} from './tools/external-action-tools';
import { CreateTaskTool, UpdateTaskTool } from './tools/task-tools';
import {
  CreateCommentTool,
  CreateProjectTool,
  DeleteProjectTool,
  ScheduleMeetingTool,
} from './tools/workspace-mutation-tools';
import { WorkspaceSearchTool } from './tools/workspace-search.tool';

@Module({
  imports: [DatabaseModule, ObservabilityModule, AiModule, TasksModule, ProjectsModule],
  controllers: [AgentsController],
  providers: [
    // Tools
    WorkspaceSearchTool,
    CreateTaskTool,
    UpdateTaskTool,
    CreateCommentTool,
    CreateProjectTool,
    ScheduleMeetingTool,
    DeleteProjectTool,
    SendEmailTool,
    GitHubCreateIssueTool,
    GitHubCommentPrTool,

    // Core Agent Architecture Components
    ToolRegistry,
    PolicyEngine,
    PlannerService,
    ApprovalService,
    AgentExecutorService,
  ],
  exports: [AgentExecutorService, ApprovalService, ToolRegistry, PolicyEngine, PlannerService],
})
export class AgentsModule {}
