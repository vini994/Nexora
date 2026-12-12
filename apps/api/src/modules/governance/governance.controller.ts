import { Body, Controller, Get, Header, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentTenant, CurrentUser, RequireRoles, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { GovernanceService, exportCollections, type ExportCollection } from './governance.service';

class RetentionDto {
  @ApiProperty({ nullable: true, type: Number, minimum: 7, maximum: 3650 })
  @ValidateIf((_body, value) => value !== null)
  @IsInt()
  @Min(7)
  @Max(3650)
  deletedDocumentRetentionDays!: number | null;
}

class ExportQuery {
  @IsOptional()
  @IsUUID()
  after?: string;
}

class DeletionDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  slug!: string;

  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

class ExportParams {
  @IsIn(exportCollections)
  collection!: ExportCollection;
}

@ApiTags('Workspace governance')
@ApiBearerAuth()
@TenantScoped()
@RequireRoles('OWNER')
@Controller({ path: 'governance', version: '1' })
export class GovernanceController {
  constructor(private readonly governance: GovernanceService) {}

  @Get('retention')
  @ApiOperation({ summary: 'Read the workspace deleted-document retention policy' })
  retention(@CurrentTenant() tenant: TenantContext) {
    return this.governance.settings(tenant.tenantId);
  }

  @Patch('retention')
  @ApiOperation({ summary: 'Configure cleanup of soft-deleted workspace documents' })
  update(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: RetentionDto,
  ) {
    return this.governance.updateRetention(
      actor,
      tenant.tenantId,
      body.deletedDocumentRetentionDays,
    );
  }

  @Get('export/:collection')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Export one bounded page of an authorized workspace collection' })
  export(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param() params: ExportParams,
    @Query() query: ExportQuery,
  ) {
    return this.governance.export(actor, tenant.tenantId, params.collection, query.after);
  }

  @Post('deletion')
  @Throttle({ default: { limit: 4, ttl: 60000 } })
  @ApiOperation({ summary: 'Confirm and schedule deletion of the current workspace' })
  deleteWorkspace(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: DeletionDto,
  ) {
    return this.governance.requestDeletion(actor, tenant, body.slug, body.password);
  }
}
