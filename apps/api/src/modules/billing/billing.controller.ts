import { Body, Controller, Get, Header, Headers, HttpCode, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, Public, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import type { Request } from 'express';
import {
  BillingPlanDto,
  BillingSessionDto,
  BillingUsageDto,
  CheckoutDto,
  InvoiceMetadataDto,
  SimulateBillingDto,
  SubscriptionDto,
} from './billing.dto';
import { BillingService } from './billing.service';
import { StripeBillingProvider } from './stripe-billing.provider';

@ApiTags('Billing')
@ApiBearerAuth()
@TenantScoped()
@RequirePermissions('tenant.manage')
@Controller({ path: 'billing', version: '1' })
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('plans')
  @ApiOkResponse({ type: [BillingPlanDto] })
  @ApiOperation({ summary: 'Compare plan limits and feature entitlements' })
  plans() {
    return this.billing.plans();
  }

  @Get('subscription')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: SubscriptionDto })
  @ApiOperation({ summary: 'Retrieve the current workspace subscription and effective plan' })
  subscription(@CurrentTenant() tenant: TenantContext) {
    return this.billing.subscription(tenant.tenantId);
  }

  @Get('usage')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BillingUsageDto })
  @ApiOperation({ summary: 'Retrieve current usage, account limits and UTC usage period' })
  usage(@CurrentTenant() tenant: TenantContext) {
    return this.billing.usage(tenant.tenantId);
  }

  @Get('invoices')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [InvoiceMetadataDto] })
  @ApiOperation({ summary: 'List up to 25 invoices for the workspace customer' })
  invoices(@CurrentTenant() tenant: TenantContext) {
    return this.billing.invoices(tenant.tenantId);
  }

  @Post('checkout')
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: BillingSessionDto })
  @ApiOperation({ summary: 'Create or reuse an authenticated checkout intent' })
  checkout(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Body() input: CheckoutDto,
  ) {
    return this.billing.checkout(tenant.tenantId, actor.userId, input.plan);
  }

  @Post('portal')
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: BillingSessionDto })
  @ApiOperation({ summary: 'Create a billing portal session for the workspace customer' })
  portal(@CurrentTenant() tenant: TenantContext, @CurrentUser() actor: ActorContext) {
    return this.billing.portal(tenant.tenantId, actor.userId);
  }

  @Post('simulate')
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: SubscriptionDto })
  @ApiOperation({ summary: 'Apply a local-only billing simulation action' })
  simulate(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Body() input: SimulateBillingDto,
  ) {
    return this.billing.simulate(tenant.tenantId, actor.userId, input);
  }
}

@ApiTags('Billing')
@Controller({ path: 'billing/webhooks', version: '1' })
export class BillingWebhookController {
  constructor(
    private readonly stripe: StripeBillingProvider,
    private readonly billing: BillingService,
  ) {}

  @Public()
  @Post('stripe')
  @HttpCode(200)
  @ApiHeader({ name: 'Stripe-Signature', required: true })
  @ApiOperation({ summary: 'Verify and durably enqueue a Stripe test-mode event' })
  async stripeWebhook(
    @Req() request: Request & { rawBody?: Buffer },
    @Headers('stripe-signature') signature?: string,
  ) {
    await this.billing.receive(this.stripe.verify(request.rawBody, signature));
    return { received: true };
  }
}
