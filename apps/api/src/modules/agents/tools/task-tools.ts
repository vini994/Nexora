import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PermissionCode, ToolRiskLevel } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { z } from 'zod';
import type { AgentTool, ToolContext } from './tool.interface';

export const CreateTaskInputSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1).max(255),
  description: z.string().max(5000).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional().default('MEDIUM'),
  dueDate: z.string().datetime().optional(),
  assigneeId: z.string().uuid().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

export const CreateTaskOutputSchema = z.object({
  taskId: z.string().uuid(),
  projectId: z.string().uuid(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  createdAt: z.string(),
});
export type CreateTaskOutput = z.infer<typeof CreateTaskOutputSchema>;

@Injectable()
export class CreateTaskTool implements AgentTool<CreateTaskInput, CreateTaskOutput> {
  readonly name = 'create_task';
  readonly description = 'Creates a new engineering task within a project';
  readonly inputSchema = CreateTaskInputSchema;
  readonly outputSchema = CreateTaskOutputSchema;
  readonly requiredPermission: PermissionCode = 'task.create';
  readonly riskLevel: ToolRiskLevel = 'LOW';
  readonly requiresApproval = false;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: CreateTaskInput, ctx: ToolContext): Promise<CreateTaskOutput> {
    // 1. Strict Tenant Isolation & Project Check
    const project = await this.prisma.project.findFirst({
      where: {
        id: input.projectId,
        tenantId: ctx.tenant.tenantId,
        deletedAt: null,
      },
    });

    if (!project) {
      throw new ForbiddenException(
        `Project ${input.projectId} does not exist or does not belong to tenant ${ctx.tenant.tenantId}`,
      );
    }

    // 2. Create Task strictly scoped to tenant and project
    const task = await this.prisma.task.create({
      data: {
        tenantId: ctx.tenant.tenantId,
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        priority: input.priority,
        dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
        assigneeId: input.assigneeId,
        createdBy: ctx.actor.userId,
      },
    });

    return {
      taskId: task.id,
      projectId: task.projectId,
      title: task.title,
      status: task.status,
      priority: task.priority,
      createdAt: task.createdAt.toISOString(),
    };
  }
}

export const UpdateTaskInputSchema = z.object({
  taskId: z.string().uuid(),
  status: z.enum(['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  title: z.string().trim().min(1).max(255).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
});
export type UpdateTaskInput = z.infer<typeof UpdateTaskInputSchema>;

export const UpdateTaskOutputSchema = z.object({
  taskId: z.string().uuid(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  updatedAt: z.string(),
});
export type UpdateTaskOutput = z.infer<typeof UpdateTaskOutputSchema>;

@Injectable()
export class UpdateTaskTool implements AgentTool<UpdateTaskInput, UpdateTaskOutput> {
  readonly name = 'update_task';
  readonly description = 'Updates the status, priority, or details of an existing task';
  readonly inputSchema = UpdateTaskInputSchema;
  readonly outputSchema = UpdateTaskOutputSchema;
  readonly requiredPermission: PermissionCode = 'task.update';
  readonly riskLevel: ToolRiskLevel = 'LOW';
  readonly requiresApproval = false;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: UpdateTaskInput, ctx: ToolContext): Promise<UpdateTaskOutput> {
    const existing = await this.prisma.task.findFirst({
      where: {
        id: input.taskId,
        tenantId: ctx.tenant.tenantId,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new NotFoundException(
        `Task ${input.taskId} not found or does not belong to tenant ${ctx.tenant.tenantId}`,
      );
    }

    const updated = await this.prisma.task.update({
      where: { id: input.taskId },
      data: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
      },
    });

    return {
      taskId: updated.id,
      title: updated.title,
      status: updated.status,
      priority: updated.priority,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }
}
