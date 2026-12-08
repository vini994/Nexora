import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, AgentApprovalDto, AgentRunDto, TenantContext } from '@nexora/contracts';
import { AgentExecutorService } from './agent-executor.service';
import { ApprovalService } from './approval.service';
import {
  ApproveActionRequestDto,
  CreateAgentRunRequestDto,
  ExecuteApprovedActionRequestDto,
  ListAgentApprovalsQueryDto,
  ListAgentRunsQueryDto,
  RejectApprovalRequestDto,
} from './agents.dto';
import { ToolMetadata, ToolRegistry } from './tool.registry';

@ApiTags('Autonomous Agents')
@ApiBearerAuth()
@TenantScoped()
@Controller({ path: 'agents', version: '1' })
export class AgentsController {
  constructor(
    private readonly agentExecutor: AgentExecutorService,
    private readonly toolRegistry: ToolRegistry,
    private readonly approvalService: ApprovalService,
  ) {}

  @Post('runs')
  @RequirePermissions('agent.execute')
  @ApiOperation({
    summary: 'Plan and initiate an autonomous agent run',
  })
  async createRun(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateAgentRunRequestDto,
  ): Promise<AgentRunDto> {
    return this.agentExecutor.startRun(actor, tenant, { ...body, defer: body.defer ?? true });
  }

  @Get('runs')
  @RequirePermissions('agent.execute')
  @ApiOperation({
    summary: 'List agent execution runs for the tenant',
  })
  async listRuns(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListAgentRunsQueryDto,
  ): Promise<{ runs: AgentRunDto[]; total: number; nextCursor: string | null }> {
    return this.agentExecutor.listRuns(tenant.tenantId, query, actor);
  }

  @Get('runs/:id')
  @RequirePermissions('agent.execute')
  @ApiOperation({
    summary: 'Retrieve detailed state and action history of an agent run',
  })
  async getRun(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AgentRunDto> {
    return this.agentExecutor.getRun(id, tenant.tenantId, actor);
  }

  @Post('runs/:id/actions/:actionId/approve')
  @RequirePermissions('agent.approve')
  @ApiOperation({
    summary: 'Approve or reject a gated high-risk agent action',
  })
  async approveAction(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) runId: string,
    @Param('actionId', ParseUUIDPipe) actionId: string,
    @Body() body: ApproveActionRequestDto,
  ): Promise<AgentRunDto> {
    return this.agentExecutor.approveAction(
      runId,
      actionId,
      body.approved,
      body.rejectionReason,
      actor,
      tenant,
    );
  }

  @Post('runs/:id/cancel')
  @RequirePermissions('agent.execute')
  @ApiOperation({
    summary: 'Cancel an active or queued agent run',
  })
  async cancelRun(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) runId: string,
  ): Promise<AgentRunDto> {
    return this.agentExecutor.cancelRun(runId, actor, tenant);
  }

  @Get('approvals')
  @RequirePermissions('agent.approve')
  @ApiOperation({
    summary: 'List approval requests requiring human authorization',
  })
  async listApprovals(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListAgentApprovalsQueryDto,
  ): Promise<{ approvals: AgentApprovalDto[]; total: number; nextCursor: string | null }> {
    return this.approvalService.listApprovals(tenant.tenantId, query, actor);
  }

  @Get('approvals/:id')
  @RequirePermissions('agent.approve')
  @ApiOperation({
    summary: 'Retrieve approval request details by ID',
  })
  async getApproval(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AgentApprovalDto> {
    return this.approvalService.getApproval(id, tenant.tenantId, actor);
  }

  @Post('approvals/:id/approve')
  @RequirePermissions('agent.approve')
  @ApiOperation({
    summary: 'Authorize a pending action (server-side enforced human approval)',
  })
  async approve(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AgentApprovalDto> {
    return this.approvalService.approve(id, actor, tenant);
  }

  @Post('approvals/:id/reject')
  @RequirePermissions('agent.approve')
  @ApiOperation({
    summary: 'Reject a pending action request',
  })
  async reject(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectApprovalRequestDto,
  ): Promise<AgentApprovalDto> {
    return this.approvalService.reject(id, body.reason, actor, tenant);
  }

  @Post('approvals/:id/execute')
  @RequirePermissions('agent.execute')
  @ApiOperation({
    summary:
      'Execute an authorized action with strict server-side anti-tamper and anti-replay verification',
  })
  async executeApproval(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExecuteApprovedActionRequestDto,
  ): Promise<{ approvalId: string; toolName: string; status: string; output: unknown }> {
    return this.agentExecutor.executeApprovedAction(id, body.input, actor, tenant);
  }

  @Get('tools')
  @RequirePermissions('agent.execute')
  @ApiOperation({
    summary: 'List all registered agent tools with schema and risk metadata',
  })
  async listTools(): Promise<{ tools: ToolMetadata[] }> {
    return { tools: this.toolRegistry.listTools() };
  }
}
