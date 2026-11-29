import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { AddMemberDto, UpdateMemberRoleDto } from './memberships.dto';
import { MembershipsService } from './memberships.service';

@ApiTags('Memberships')
@ApiBearerAuth()
@Controller({ path: 'memberships', version: '1' })
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get()
  @TenantScoped()
  @RequirePermissions('membership.read')
  @ApiOperation({ summary: 'List memberships for the current authenticated tenant' })
  async list(@CurrentTenant() tenant: TenantContext) {
    return this.membershipsService.listForTenant(tenant.tenantId);
  }

  @Post()
  @TenantScoped()
  @RequirePermissions('membership.manage')
  @ApiOperation({ summary: 'Add a user to the current tenant with a specified role' })
  async addMember(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: AddMemberDto,
  ) {
    return this.membershipsService.addMember(actor, tenant, dto);
  }

  @Patch(':membershipId/role')
  @TenantScoped()
  @RequirePermissions('membership.manage')
  @ApiOperation({ summary: 'Change a member role within the current tenant' })
  async updateRole(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('membershipId', new ParseUUIDPipe()) membershipId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.membershipsService.updateRole(actor, tenant, membershipId, dto);
  }

  @Delete(':membershipId')
  @TenantScoped()
  @RequirePermissions('membership.manage')
  @ApiOperation({ summary: 'Remove a membership from the current tenant' })
  async removeMember(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('membershipId', new ParseUUIDPipe()) membershipId: string,
  ) {
    return this.membershipsService.removeMember(actor, tenant, membershipId);
  }
}
