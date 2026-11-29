import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  JwtAuthGuard,
  RbacGuard,
  RequirePermissions,
  TenantScoped,
} from '@nexora/auth';
import type { TenantContext } from '@nexora/contracts';
import { ActivityService } from './activity.service';
import { ListActivitiesQueryDto } from './activity.dto';

@ApiTags('Activities')
@ApiBearerAuth()
@ApiHeader({ name: 'x-tenant-id', required: true, description: 'Active Tenant UUID' })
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
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: ListActivitiesQueryDto) {
    return this.activityService.list(tenant.tenantId, {
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      limit: query.limit,
      cursor: query.cursor,
    });
  }
}
