import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { CreateTenantDto, UpdateTenantDto } from './tenants.dto';
import { TenantsService } from './tenants.service';

@ApiTags('Tenants')
@ApiBearerAuth()
@Controller({ path: 'tenants', version: '1' })
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new tenant and assign creator as OWNER' })
  async create(@CurrentUser() actor: ActorContext, @Body() dto: CreateTenantDto) {
    return this.tenantsService.createTenant(actor, dto);
  }

  @Get('current')
  @TenantScoped()
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Get the current authenticated tenant' })
  async getCurrent(@CurrentTenant() tenant: TenantContext) {
    return this.tenantsService.getTenant(tenant);
  }

  @Patch('current')
  @TenantScoped()
  @RequirePermissions('tenant.manage')
  @ApiOperation({ summary: 'Rename the active workspace' })
  updateCurrent(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: UpdateTenantDto,
  ) {
    return this.tenantsService.rename(actor, tenant, body.name);
  }

  @Get(':tenantId')
  @TenantScoped()
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Get tenant by ID (enforces strict tenant isolation)' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
  ) {
    return this.tenantsService.getTenant(tenant, tenantId);
  }
}
