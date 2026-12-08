import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { DashboardAgentService } from './dashboard-agent.service';
import {
  DashboardApprovalQuery,
  DashboardGraphQuery,
  DashboardProjectQuery,
  DashboardRunQuery,
  DashboardTaskQuery,
} from './dashboard.dto';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboards')
@ApiBearerAuth()
@TenantScoped()
@Controller({ path: 'dashboards', version: '1' })
export class DashboardController {
  constructor(
    private readonly reads: DashboardService,
    private readonly agents: DashboardAgentService,
  ) {}

  @Get('tenant')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('project.read', 'task.read')
  @ApiOperation({
    summary:
      'Read workspace totals and accessible project, deadline, meeting and activity previews',
  })
  tenant(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: DashboardProjectQuery,
  ) {
    return this.reads.tenant(actor, tenant, query);
  }

  @Get('projects')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('project.read', 'task.read')
  @ApiOperation({ summary: 'Page through accessible project summaries' })
  projects(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: DashboardProjectQuery,
  ) {
    return this.reads.projects(actor, tenant, query);
  }

  @Get('projects/:projectId')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('project.read', 'task.read')
  @ApiOperation({
    summary: 'Read a project overview with milestones, workload, health and a dependency preview',
  })
  project(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) id: string,
  ) {
    return this.reads.project(actor, tenant, id);
  }

  @Get('projects/:projectId/graph')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('project.read', 'task.read')
  @ApiOperation({ summary: 'Page through project dependency nodes or edges' })
  graph(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) id: string,
    @Query() query: DashboardGraphQuery,
  ) {
    return this.reads.graph(actor, tenant, id, query);
  }

  @Get('work')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('task.read')
  @ApiOperation({
    summary: 'Read assigned work, deadlines, available mentions and relevant meetings',
  })
  work(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: DashboardTaskQuery,
  ) {
    return this.reads.work(actor, tenant, query);
  }

  @Get('work/tasks')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('task.read')
  @ApiOperation({ summary: 'Page through the caller’s assigned tasks' })
  tasks(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: DashboardTaskQuery,
  ) {
    return this.reads.assigned(actor, tenant, query);
  }

  @Get('agents/runs')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('agent.execute')
  @ApiOperation({ summary: 'Page through authorized agent run summaries' })
  runs(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: DashboardRunQuery,
  ) {
    return this.agents.history(actor, tenant, query);
  }

  @Get('agents/approvals')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('agent.approve')
  @ApiOperation({ summary: 'Page through pending unexpired approvals eligible for the caller' })
  approvals(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: DashboardApprovalQuery,
  ) {
    return this.agents.inbox(actor, tenant, query);
  }

  @Get('ai/usage')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('ai.query')
  @ApiOperation({
    summary: 'Read current UTC-month AI usage for the caller or billing administrator',
  })
  usage(@CurrentUser() actor: ActorContext, @CurrentTenant() tenant: TenantContext) {
    return this.agents.usage(actor, tenant);
  }
}
