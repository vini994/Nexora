import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  CurrentUser,
  JwtAuthGuard,
  RbacGuard,
  RequirePermissions,
  TenantScoped,
} from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { ActivityService } from './activity.service';
import { ListActivitiesQueryDto } from './activity.dto';

@ApiTags('Activities')
@ApiBearerAuth()
@Controller({ path: 'activities', version: '1' })
@UseGuards(JwtAuthGuard, RbacGuard)
@TenantScoped()
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  @RequirePermissions('activity.read')
  @ApiOperation({
    summary: 'List audit trail of activities in the tenant with filtering and cursor pagination',
  })
  async list(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListActivitiesQueryDto,
  ) {
    return this.activityService.list(actor, tenant, {
      projectId: query.projectId,
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      limit: query.limit,
      cursor: query.cursor,
    });
  }
}
