import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type {
  ActorContext,
  ProjectRiskReport,
  RagResponseDto,
  TenantAiBudgetDto,
  TenantContext,
} from '@nexora/contracts';
import {
  AnalyzeProjectRiskRequestDto,
  ListAiUsageQueryDto,
  RagQueryRequestDto,
  UpdateTenantAiBudgetRequestDto,
} from './ai.dto';
import { AiUsageService } from './ai-usage.service';
import { ProjectRiskService } from './project-risk.service';
import { RagService } from './rag.service';

@ApiTags('AI & Intelligence')
@ApiBearerAuth()
@TenantScoped()
@Controller({ path: 'ai', version: '1' })
export class AiController {
  constructor(
    private readonly ragService: RagService,
    private readonly projectRiskService: ProjectRiskService,
    private readonly aiUsageService: AiUsageService,
  ) {}

  @Post('rag')
  @RequirePermissions('ai.query')
  @ApiOperation({
    summary: 'Perform grounded RAG query across authorized project workspace records',
  })
  async queryRag(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: RagQueryRequestDto,
  ): Promise<RagResponseDto> {
    return this.ragService.executeRag(actor, tenant, body);
  }

  @Post('risk-analysis/:projectId')
  @RequirePermissions('ai.risk_analysis')
  @ApiOperation({
    summary: 'Trigger combined deterministic and AI project risk analysis',
  })
  async triggerRiskAnalysis(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() body: AnalyzeProjectRiskRequestDto,
  ): Promise<ProjectRiskReport> {
    return this.projectRiskService.analyzeProjectRisk(actor, tenant, projectId, {
      includeAiSignals: body.includeAiSignals,
    });
  }

  @Get('risk-analysis/:projectId')
  @RequirePermissions('ai.risk_analysis')
  @ApiOperation({
    summary: 'Get latest project risk assessment report',
  })
  async getRiskAnalysis(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<ProjectRiskReport> {
    return this.projectRiskService.getLatestRiskAnalysis(actor, tenant, projectId);
  }

  @Get('budget')
  @RequirePermissions('ai.manage_budget')
  @ApiOperation({
    summary: 'Retrieve tenant AI budget, quotas, and current month usage',
  })
  async getTenantBudget(@CurrentTenant() tenant: TenantContext): Promise<TenantAiBudgetDto> {
    return this.aiUsageService.getBudgetDto(tenant.tenantId);
  }

  @Patch('budget')
  @RequirePermissions('ai.manage_budget')
  @ApiOperation({
    summary: 'Update tenant AI budget limit and hard stop settings',
  })
  async updateTenantBudget(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: UpdateTenantAiBudgetRequestDto,
  ): Promise<TenantAiBudgetDto> {
    return this.aiUsageService.updateBudget(tenant.tenantId, body);
  }

  @Get('usage')
  @RequirePermissions('ai.manage_budget')
  @ApiOperation({
    summary: 'List tenant AI usage audit records',
  })
  async listUsage(@CurrentTenant() tenant: TenantContext, @Query() query: ListAiUsageQueryDto) {
    return this.aiUsageService.getUsageRecords(tenant.tenantId, query);
  }
}
