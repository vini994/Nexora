import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { TenantContext } from '@nexora/contracts';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { AuditService } from './audit.service';

export class ListAuditLogsQueryDto {
  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

@ApiTags('Audit')
@ApiBearerAuth()
@Controller({ path: 'audit-logs', version: '1' })
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @TenantScoped()
  @RequirePermissions('audit.read')
  @ApiOperation({ summary: 'List audit logs for the current tenant' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: ListAuditLogsQueryDto) {
    return this.auditService.listForTenant(tenant.tenantId, query.limit ?? 50);
  }
}
