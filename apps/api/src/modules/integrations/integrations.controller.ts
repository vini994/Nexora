import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, Public, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, IntegrationProviderType, TenantContext } from '@nexora/contracts';
import { Request } from 'express';
import {
  AuthorizeQueryDto,
  IntegrationResponseDto,
  OAuthCallbackBodyDto,
  SyncIntegrationBodyDto,
} from './integrations.dto';
import { IntegrationsService } from './integrations.service';

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

@ApiTags('Integrations')
@Controller({ path: 'integrations', version: '1' })
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.read')
  @ApiOperation({ summary: 'List all active integrations for the tenant' })
  @ApiResponse({ status: 200, type: [IntegrationResponseDto] })
  async list(@CurrentTenant() tenant: TenantContext): Promise<IntegrationResponseDto[]> {
    return this.integrationsService.list(tenant);
  }

  @Get(':id')
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.read')
  @ApiOperation({ summary: 'Get details of an integration by ID' })
  @ApiResponse({ status: 200, type: IntegrationResponseDto })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<IntegrationResponseDto> {
    return this.integrationsService.getById(tenant, id);
  }

  @Get(':provider/authorize')
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.manage')
  @ApiOperation({ summary: 'Generate OAuth authorization URL and cryptographically signed state' })
  @ApiResponse({ status: 200, description: 'Authorization URL generated' })
  async authorize(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('provider') provider: IntegrationProviderType,
    @Query() query: AuthorizeQueryDto,
  ): Promise<{ authorizationUrl: string; state: string }> {
    return this.integrationsService.getAuthorizationUrl(actor, tenant, provider, query);
  }

  @Post(':provider/callback')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.manage')
  @ApiOperation({
    summary: 'Complete OAuth exchange, validate state, and persist encrypted credentials',
  })
  @ApiResponse({ status: 200, type: IntegrationResponseDto })
  async callback(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('provider') provider: IntegrationProviderType,
    @Body() body: OAuthCallbackBodyDto,
  ): Promise<IntegrationResponseDto> {
    return this.integrationsService.handleOAuthCallback(actor, tenant, provider, body);
  }

  @Post(':id/sync')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.manage')
  @ApiOperation({ summary: 'Trigger incremental or full resource synchronization' })
  @ApiResponse({ status: 200, description: 'Sync completed' })
  async sync(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SyncIntegrationBodyDto,
  ): Promise<{ syncedCount: number; nextCursor?: string; hasMore: boolean }> {
    return this.integrationsService.sync(actor, tenant, id, body);
  }

  @Post(':id/rotate-encryption')
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.manage')
  @ApiOperation({ summary: 'Re-encrypt an integration using the current operator key version' })
  rotateEncryption(@CurrentTenant() tenant: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.integrationsService.rotateEncryption(tenant, id);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('integration.manage')
  @ApiOperation({ summary: 'Disconnect an integration' })
  @ApiResponse({ status: 200, description: 'Integration disconnected' })
  async disconnect(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean }> {
    return this.integrationsService.disconnect(tenant, id);
  }

  @Public()
  @Post(':provider/webhooks')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Public webhook receiver endpoint for GitHub and Google Calendar' })
  @ApiResponse({ status: 200, description: 'Webhook received and processed' })
  async receiveWebhook(
    @Param('provider') provider: IntegrationProviderType,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<{ status: string; deliveryId?: string; eventsProcessed?: number }> {
    const rawBody = (req as RequestWithRawBody).rawBody;
    if (!rawBody) throw new BadRequestException('Raw webhook body is required');
    return this.integrationsService.handleWebhook(provider, headers, rawBody, body);
  }
}
