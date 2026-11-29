import { Global, Module } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { StructuredLoggerService } from './logger.service';
import { TelemetryService } from './telemetry.service';

@Global()
@Module({
  providers: [
    {
      provide: StructuredLoggerService,
      inject: [APP_ENV_TOKEN],
      useFactory: (env: AppEnv) =>
        new StructuredLoggerService({
          serviceName: env.SERVICE_NAME,
          level: env.LOG_LEVEL,
        }),
    },
    TelemetryService,
  ],
  exports: [StructuredLoggerService, TelemetryService],
})
export class ObservabilityModule {}
