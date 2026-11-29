import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PermissionCode, ToolRiskLevel } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { z } from 'zod';
import type { AgentTool, ToolContext } from './tool.interface';

// ---------------------------------------------------------------------------
// 1. Create Comment Tool
// ---------------------------------------------------------------------------
export const CreateCommentInputSchema = z.object({
  entityType: z.enum(['TASK', 'PROJECT', 'MEETING', 'DOCUMENT']),
  entityId: z.string().uuid(),
  content: z.string().trim().min(1).max(5000),
});
export type CreateCommentInput = z.infer<typeof CreateCommentInputSchema>;

export const CreateCommentOutputSchema = z.object({
  commentId: z.string().uuid(),
  entityType: z.string(),
  entityId: z.string().uuid(),
  content: z.string(),
  createdAt: z.string(),
});
export type CreateCommentOutput = z.infer<typeof CreateCommentOutputSchema>;

@Injectable()
export class CreateCommentTool implements AgentTool<CreateCommentInput, CreateCommentOutput> {
  readonly name = 'create_comment';
  readonly description = 'Adds an engineering discussion comment or update to a task or project';
  readonly inputSchema = CreateCommentInputSchema;
  readonly outputSchema = CreateCommentOutputSchema;
  readonly requiredPermission: PermissionCode = 'comment.create';
  readonly riskLevel: ToolRiskLevel = 'LOW';
  readonly requiresApproval = false;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: CreateCommentInput, ctx: ToolContext): Promise<CreateCommentOutput> {
    // Verify target entity exists in tenant
    if (input.entityType === 'TASK') {
      const task = await this.prisma.task.findFirst({
        where: { id: input.entityId, tenantId: ctx.tenant.tenantId, deletedAt: null },
      });
      if (!task) {
        throw new NotFoundException(`Task ${input.entityId} not found in tenant`);
      }
    } else if (input.entityType === 'PROJECT') {
      const project = await this.prisma.project.findFirst({
        where: { id: input.entityId, tenantId: ctx.tenant.tenantId, deletedAt: null },
      });
      if (!project) {
        throw new NotFoundException(`Project ${input.entityId} not found in tenant`);
      }
    }

    const comment = await this.prisma.comment.create({
      data: {
        tenantId: ctx.tenant.tenantId,
        authorId: ctx.actor.userId,
        entityType: input.entityType,
        entityId: input.entityId,
        content: input.content,
      },
    });

    return {
      commentId: comment.id,
      entityType: comment.entityType,
      entityId: comment.entityId,
      content: comment.content,
      createdAt: comment.createdAt.toISOString(),
    };
  }
}

// ---------------------------------------------------------------------------
// 2. Create Project Tool
// ---------------------------------------------------------------------------
export const CreateProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const CreateProjectOutputSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.string(),
  createdAt: z.string(),
});
export type CreateProjectOutput = z.infer<typeof CreateProjectOutputSchema>;

@Injectable()
export class CreateProjectTool implements AgentTool<CreateProjectInput, CreateProjectOutput> {
  readonly name = 'create_project';
  readonly description = 'Creates a new engineering project workspace';
  readonly inputSchema = CreateProjectInputSchema;
  readonly outputSchema = CreateProjectOutputSchema;
  readonly requiredPermission: PermissionCode = 'project.create';
  readonly riskLevel: ToolRiskLevel = 'MEDIUM';
  readonly requiresApproval = false;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: CreateProjectInput, ctx: ToolContext): Promise<CreateProjectOutput> {
    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50);
    const slug = `${slugBase}-${ctx.runId.slice(0, 6)}`;

    const project = await this.prisma.project.create({
      data: {
        tenantId: ctx.tenant.tenantId,
        name: input.name,
        slug,
        description: input.description,
        status: 'ACTIVE',
        ownerId: ctx.actor.userId,
        createdBy: ctx.actor.userId,
        members: {
          create: {
            userId: ctx.actor.userId,
            role: 'OWNER',
          },
        },
      },
    });

    return {
      projectId: project.id,
      name: project.name,
      slug: project.slug,
      status: project.status,
      createdAt: project.createdAt.toISOString(),
    };
  }
}

// ---------------------------------------------------------------------------
// 3. Schedule Meeting Tool
// ---------------------------------------------------------------------------
export const ScheduleMeetingInputSchema = z.object({
  title: z.string().trim().min(1).max(255),
  scheduledAt: z.string().datetime(),
  projectId: z.string().uuid().optional(),
  description: z.string().max(2000).optional(),
  durationSeconds: z.number().int().min(60).max(86400).optional().default(1800),
});
export type ScheduleMeetingInput = z.infer<typeof ScheduleMeetingInputSchema>;

export const ScheduleMeetingOutputSchema = z.object({
  meetingId: z.string().uuid(),
  title: z.string(),
  scheduledAt: z.string(),
  status: z.string(),
  projectId: z.string().uuid().nullable(),
});
export type ScheduleMeetingOutput = z.infer<typeof ScheduleMeetingOutputSchema>;

@Injectable()
export class ScheduleMeetingTool implements AgentTool<ScheduleMeetingInput, ScheduleMeetingOutput> {
  readonly name = 'schedule_meeting';
  readonly description = 'Schedules a team meeting or sync for a project';
  readonly inputSchema = ScheduleMeetingInputSchema;
  readonly outputSchema = ScheduleMeetingOutputSchema;
  readonly requiredPermission: PermissionCode = 'meeting.create';
  readonly riskLevel: ToolRiskLevel = 'MEDIUM';
  readonly requiresApproval = false;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: ScheduleMeetingInput, ctx: ToolContext): Promise<ScheduleMeetingOutput> {
    if (input.projectId) {
      const project = await this.prisma.project.findFirst({
        where: { id: input.projectId, tenantId: ctx.tenant.tenantId, deletedAt: null },
      });
      if (!project) {
        throw new ForbiddenException(`Project ${input.projectId} not found in tenant`);
      }
    }

    const meeting = await this.prisma.meeting.create({
      data: {
        tenantId: ctx.tenant.tenantId,
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        scheduledAt: new Date(input.scheduledAt),
        durationSeconds: input.durationSeconds,
        status: 'SCHEDULED',
        createdBy: ctx.actor.userId,
      },
    });

    return {
      meetingId: meeting.id,
      title: meeting.title,
      scheduledAt: meeting.scheduledAt
        ? meeting.scheduledAt.toISOString()
        : new Date().toISOString(),
      status: meeting.status,
      projectId: meeting.projectId,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Delete Project Tool (CRITICAL Risk - Requires Server-Side Human Approval)
// ---------------------------------------------------------------------------
export const DeleteProjectInputSchema = z.object({
  projectId: z.string().uuid(),
});
export type DeleteProjectInput = z.infer<typeof DeleteProjectInputSchema>;

export const DeleteProjectOutputSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string(),
  deleted: z.boolean(),
  deletedAt: z.string(),
});
export type DeleteProjectOutput = z.infer<typeof DeleteProjectOutputSchema>;

@Injectable()
export class DeleteProjectTool implements AgentTool<DeleteProjectInput, DeleteProjectOutput> {
  readonly name = 'delete_project';
  readonly description =
    'Permanently soft-deletes an engineering project workspace and archives associated resources';
  readonly inputSchema = DeleteProjectInputSchema;
  readonly outputSchema = DeleteProjectOutputSchema;
  readonly requiredPermission: PermissionCode = 'project.delete';
  readonly riskLevel: ToolRiskLevel = 'CRITICAL';
  readonly requiresApproval = true;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: DeleteProjectInput, ctx: ToolContext): Promise<DeleteProjectOutput> {
    const project = await this.prisma.project.findFirst({
      where: {
        id: input.projectId,
        tenantId: ctx.tenant.tenantId,
        deletedAt: null,
      },
    });

    if (!project) {
      throw new NotFoundException(`Project ${input.projectId} not found in tenant`);
    }

    const now = new Date();
    await this.prisma.project.update({
      where: { id: input.projectId },
      data: { deletedAt: now, status: 'ARCHIVED' },
    });

    return {
      projectId: project.id,
      name: project.name,
      deleted: true,
      deletedAt: now.toISOString(),
    };
  }
}
