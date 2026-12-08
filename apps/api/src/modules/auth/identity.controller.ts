import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, Public, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { Throttle } from '@nestjs/throttler';
import {
  AccountEmailDto,
  CompletePasswordResetDto,
  IdentityTokenDto,
  InviteMemberDto,
} from './auth.dto';
import { IdentityService } from './identity.service';

@ApiTags('Identity security')
@Controller({ path: 'auth', version: '1' })
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Public()
  @Post('password-reset/request')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(202)
  @ApiOperation({ summary: 'Request a password reset email' })
  async requestReset(@Body() body: AccountEmailDto) {
    await this.identity.requestReset(body.email);
    return { accepted: true };
  }

  @Public()
  @Post('password-reset/complete')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(204)
  @ApiOperation({ summary: 'Consume a password reset code and revoke all sessions' })
  reset(@Body() body: CompletePasswordResetDto) {
    return this.identity.completeReset(body.token, body.password);
  }

  @ApiBearerAuth()
  @Post('email-verification/request')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(204)
  sendVerification(@CurrentUser() actor: ActorContext) {
    return this.identity.requestVerification(actor);
  }

  @ApiBearerAuth()
  @Post('email-verification/complete')
  @HttpCode(204)
  verify(@CurrentUser() actor: ActorContext, @Body() body: IdentityTokenDto) {
    return this.identity.verifyEmail(actor, body.token);
  }

  @ApiBearerAuth()
  @TenantScoped()
  @RequirePermissions('membership.manage')
  @Post('invitations')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(204)
  invite(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() body: InviteMemberDto,
  ) {
    return this.identity.sendInvitation(actor, tenant, body);
  }

  @ApiBearerAuth()
  @Post('invitations/accept')
  accept(@CurrentUser() actor: ActorContext, @Body() body: IdentityTokenDto) {
    return this.identity.accept(actor, body.token);
  }
}
