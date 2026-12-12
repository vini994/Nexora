import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequireRoles, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import {
  CreateAutomationRuleRequestDto,
  ListNotificationsQueryDto,
  UpdateNotificationPreferencesDto,
} from './notifications.dto';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import { NotificationsService } from './notifications.service';

class SetAutomationEnabledDto {
  @Transform(({ obj, key }) => (obj as Record<string, unknown>)[key])
  @IsBoolean()
  enabled!: boolean;
}

@ApiTags('Notifications & Automations')
@ApiBearerAuth()
@TenantScoped()
@Controller({ path: 'notifications', version: '1' })
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly projectAuth: ProjectAuthorizationService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List notifications for the authenticated user' })
  async listNotifications(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notificationsService.listForUser(tenant.tenantId, actor.userId, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Get unread notifications count for the authenticated user' })
  async getUnreadCount(@CurrentUser() actor: ActorContext, @CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.getUnreadCount(tenant.tenantId, actor.userId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark a specific notification as read' })
  async markAsRead(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.markAsRead(tenant.tenantId, actor.userId, id);
  }

  @Post('mark-all-read')
  @ApiOperation({ summary: 'Mark all unread notifications as read for current user' })
  async markAllAsRead(@CurrentUser() actor: ActorContext, @CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.markAllAsRead(tenant.tenantId, actor.userId);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get notification delivery preferences for the current user' })
  async getPreferences(@CurrentUser() actor: ActorContext, @CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.getPreferences(tenant.tenantId, actor.userId);
  }

  @Put('preferences')
  @ApiOperation({ summary: 'Update notification delivery preferences for the current user' })
  async updatePreferences(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notificationsService.updatePreferences(tenant.tenantId, actor.userId, dto);
  }

  @Get('automation-rules')
  @ApiOperation({ summary: 'List automation rules configured for the tenant' })
  async listAutomationRules(@CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.listAutomationRules(tenant.tenantId);
  }

  @RequireRoles('OWNER', 'ADMIN')
  @Post('automation-rules')
  @ApiOperation({ summary: 'Create a new declarative automation rule' })
  async createAutomationRule(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateAutomationRuleRequestDto,
  ) {
    return this.notificationsService.createAutomationRule(tenant.tenantId, actor.userId, dto);
  }

  @RequireRoles('OWNER', 'ADMIN')
  @Patch('automation-rules/:id')
  @ApiOperation({ summary: 'Enable or pause a workspace automation' })
  setAutomationEnabled(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetAutomationEnabledDto,
  ) {
    return this.notificationsService.setAutomationEnabled(tenant.tenantId, id, dto.enabled);
  }

  @RequireRoles('OWNER', 'ADMIN')
  @Delete('automation-rules/:id')
  @ApiOperation({ summary: 'Delete an automation rule' })
  async deleteAutomationRule(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.deleteAutomationRule(tenant.tenantId, id);
  }

  @Post('digests/daily')
  @ApiOperation({ summary: 'Compile an on-demand daily digest briefing' })
  async getDailyDigest(@CurrentUser() actor: ActorContext, @CurrentTenant() tenant: TenantContext) {
    return this.notificationsService.getDailyDigest(tenant.tenantId, actor.userId);
  }

  @Post('digests/weekly-health/:projectId')
  @ApiOperation({ summary: 'Compile an on-demand weekly project health executive summary' })
  async getWeeklyProjectHealth(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    await this.projectAuth.assertProjectAccess(actor, tenant, projectId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);
    return this.notificationsService.getWeeklyProjectHealth(tenant.tenantId, projectId);
  }
}
