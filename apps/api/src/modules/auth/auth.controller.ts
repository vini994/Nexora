import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public } from '@nexora/auth';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { ActorContext } from '@nexora/contracts';
import type { Response } from 'express';
import { LoginDto, RegisterDto, SwitchTenantDto } from './auth.dto';
import { AuthService } from './auth.service';
import { SessionsService } from './sessions.service';

@ApiTags('Auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionsService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Register a user and issue a browser refresh cookie' })
  async register(
    @Body() dto: RegisterDto,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertOrigin(origin, false);
    return this.cookie(res, await this.authService.register(dto));
  }

  @Public()
  @Post('login')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Authenticate and issue a bearer JWT and browser refresh cookie' })
  async login(
    @Body() dto: LoginDto,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertOrigin(origin, false);
    return this.cookie(res, await this.authService.login(dto));
  }

  @Public()
  @Post('refresh')
  @Throttle({ default: { limit: 40, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Rotate the browser refresh credential from an allowed Origin' })
  async refresh(
    @Headers('cookie') header: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertOrigin(origin, true);
    const matches = (header ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${this.cookieName()}=`));
    const raw = matches.length === 1 ? matches[0]?.slice(this.cookieName().length + 1) : undefined;
    return this.cookie(res, await this.sessions.rotate(raw));
  }

  @ApiBearerAuth()
  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() actor: ActorContext) {
    return this.sessions.list(actor);
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(@CurrentUser() actor: ActorContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.sessions.revoke(actor, id);
  }

  @Post('switch-tenant')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Switch the active tenant of the current session' })
  switchTenant(@CurrentUser() actor: ActorContext, @Body() dto: SwitchTenantDto) {
    return this.authService.switchTenant(actor, dto);
  }

  private cookieName() {
    return this.env.NODE_ENV === 'production' || this.env.NODE_ENV === 'staging'
      ? '__Secure-nexora_refresh'
      : 'nexora_refresh';
  }

  private assertOrigin(origin: string | undefined, required: boolean) {
    if (!origin && !required) return;
    if (
      !origin ||
      !this.env.CORS_ORIGIN.split(',')
        .map((entry) => entry.trim())
        .includes(origin)
    )
      throw new ForbiddenException('Origin is not allowed');
  }

  private cookie<T extends { refresh: string; expiresAt: Date }>(res: Response, payload: T) {
    const { refresh, expiresAt, ...body } = payload;
    res.cookie(this.cookieName(), refresh, {
      httpOnly: true,
      secure: this.cookieName().startsWith('__Secure-'),
      sameSite: 'strict',
      path: '/v1/auth/refresh',
      expires: expiresAt,
    });
    return { ...body, sessionExpiresAt: expiresAt.toISOString() };
  }
}
