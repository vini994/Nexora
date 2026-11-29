import { Controller, Get, Inject } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { LivenessResponse } from '@nexora/contracts';

@Controller('health')
export class RealtimeHealthController {
  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {}

  @Get('live')
  getLive(): LivenessResponse {
    return {
      status: 'ok',
      service: this.env.SERVICE_NAME,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
