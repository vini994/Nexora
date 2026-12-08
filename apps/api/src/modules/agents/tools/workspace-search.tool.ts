import { Injectable } from '@nestjs/common';
import type { PermissionCode, ToolRiskLevel } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { z } from 'zod';
import type { AgentTool, ToolContext } from './tool.interface';

export const SearchWorkspaceInputSchema = z.object({
  query: z.string().trim().min(1).max(500),
  projectId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(50).optional().default(10),
});
export type SearchWorkspaceInput = z.infer<typeof SearchWorkspaceInputSchema>;

export const SearchWorkspaceOutputSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      title: z.string(),
      snippet: z.string(),
      projectId: z.string().optional(),
    }),
  ),
  totalFound: z.number().int(),
});
export type SearchWorkspaceOutput = z.infer<typeof SearchWorkspaceOutputSchema>;

@Injectable()
export class WorkspaceSearchTool implements AgentTool<SearchWorkspaceInput, SearchWorkspaceOutput> {
  readonly name = 'search_workspace';
  readonly description =
    'Searches verified tasks, projects, meetings, and documents within the tenant workspace';
  readonly inputSchema = SearchWorkspaceInputSchema;
  readonly outputSchema = SearchWorkspaceOutputSchema;
  readonly requiredPermission: PermissionCode = 'project.read';
  readonly riskLevel: ToolRiskLevel = 'LOW';
  readonly requiresApproval = false;

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: SearchWorkspaceInput, ctx: ToolContext): Promise<SearchWorkspaceOutput> {
    const q = input.query.toLowerCase();
    const tenantId = ctx.tenant.tenantId;

    const project = {
      tenantId,
      deletedAt: null,
      ...(ctx.tenant.role === 'OWNER' || ctx.tenant.role === 'ADMIN'
        ? {}
        : { members: { some: { userId: ctx.actor.userId } } }),
    };

    const [tasks, projects, meetings] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          tenantId,
          deletedAt: null,
          project,
          ...(input.projectId ? { projectId: input.projectId } : {}),
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: input.limit,
        select: { id: true, title: true, description: true, projectId: true },
      }),
      !input.projectId
        ? this.prisma.project.findMany({
            where: {
              ...project,
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { description: { contains: q, mode: 'insensitive' } },
              ],
            },
            take: input.limit,
            select: { id: true, name: true, description: true },
          })
        : Promise.resolve([]),
      this.prisma.meeting.findMany({
        where: {
          tenantId,
          deletedAt: null,
          AND: [{ OR: [{ projectId: null }, { project }] }],
          ...(input.projectId ? { projectId: input.projectId } : {}),
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: input.limit,
        select: { id: true, title: true, description: true, projectId: true },
      }),
    ]);

    const items = [
      ...tasks.map((t) => ({
        id: t.id,
        type: 'task',
        title: t.title,
        snippet: t.description?.slice(0, 200) ?? '',
        projectId: t.projectId,
      })),
      ...projects.map((p) => ({
        id: p.id,
        type: 'project',
        title: p.name,
        snippet: p.description?.slice(0, 200) ?? '',
        projectId: p.id,
      })),
      ...meetings.map((m) => ({
        id: m.id,
        type: 'meeting',
        title: m.title,
        snippet: m.description?.slice(0, 200) ?? '',
        projectId: m.projectId ?? undefined,
      })),
    ].slice(0, input.limit);

    return {
      items,
      totalFound: items.length,
    };
  }
}
