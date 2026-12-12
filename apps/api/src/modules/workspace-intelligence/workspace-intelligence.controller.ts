import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import { WorkspaceInsightStatuses, type ActorContext, type TenantContext } from '@nexora/contracts';
import { IsEnum, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BadRequestException } from '@nestjs/common';
import { WorkspaceIntelligenceService } from './workspace-intelligence.service';

const review = Object.fromEntries(WorkspaceInsightStatuses.map((value) => [value, value]));
class ReviewInsightDto {
  @ApiProperty({ enum: WorkspaceInsightStatuses })
  @IsEnum(review)
  status!: (typeof WorkspaceInsightStatuses)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  feedback?: string;
}

const priorities = { LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH', URGENT: 'URGENT' } as const;
class ProposeMitigationDto {
  @ApiPropertyOptional({ enum: priorities })
  @IsOptional()
  @IsEnum(priorities)
  priority?: keyof typeof priorities;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601({ strict: true })
  dueDate?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsUUID()
  assigneeId?: string | null;
}

@ApiTags('Workspace intelligence')
@ApiBearerAuth()
@TenantScoped()
@Controller({ path: 'projects/:projectId/intelligence', version: '1' })
export class WorkspaceIntelligenceController {
  constructor(private readonly service: WorkspaceIntelligenceService) {}

  @Get()
  @RequirePermissions('project.read', 'task.read', 'comment.read', 'meeting.read', 'document.read')
  @ApiOperation({ summary: 'Read evidence-backed project intelligence, impact and insights' })
  get(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.service.read(actor, tenant, projectId);
  }

  @Get('impact/:taskId')
  @RequirePermissions('project.read', 'task.read', 'comment.read', 'meeting.read', 'document.read')
  @ApiOperation({ summary: 'Get downstream impact of a reported task blocker or delay' })
  impact(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
  ) {
    return this.service.impact(actor, tenant, projectId, taskId);
  }

  @Get('duplicates')
  @RequirePermissions('project.read', 'task.read', 'comment.read', 'meeting.read', 'document.read')
  @ApiOperation({ summary: 'List duplicate work suggestions and review status' })
  async duplicates(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    const result = await this.service.read(actor, tenant, projectId);
    return {
      stale: result.stale,
      items: result.insights.filter((item) => item.kind === 'DUPLICATE_WORK'),
    };
  }

  @Patch('insights/:id')
  @RequirePermissions(
    'project.read',
    'task.read',
    'comment.read',
    'meeting.read',
    'document.read',
    'task.update',
  )
  @ApiOperation({
    summary: 'Acknowledge, dismiss, confirm or resolve an insight and record feedback',
  })
  review(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviewInsightDto,
  ) {
    return this.service.review(actor, tenant, projectId, id, body.status, body.feedback);
  }

  @Post('insights/:id/mitigation')
  @RequirePermissions(
    'project.read',
    'task.read',
    'comment.read',
    'meeting.read',
    'document.read',
    'task.update',
    'agent.execute',
  )
  @ApiOperation({ summary: 'Create an approval request for a proposed task change' })
  propose(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ProposeMitigationDto,
  ) {
    if (body.priority === undefined && body.dueDate === undefined && body.assigneeId === undefined)
      throw new BadRequestException('Supply at least one task change');
    return this.service.mitigation(actor, tenant, projectId, id, body);
  }

  @Post('integrations/:integrationId')
  @RequirePermissions('integration.manage')
  @ApiOperation({
    summary: 'Associate future verified GitHub or Calendar events with this project',
  })
  bind(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('integrationId', ParseUUIDPipe) integrationId: string,
  ) {
    return this.service.bind(actor, tenant, projectId, integrationId);
  }
}
