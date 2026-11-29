import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthModule } from '@nexora/auth';
import { AllExceptionsFilter, RequestIdMiddleware } from '@nexora/common';
import { NexoraConfigModule } from '@nexora/config';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisModule } from '@nexora/redis';
import { PresenceService } from './presence.service';
import { RealtimeAuthService } from './realtime-auth.service';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeHealthController } from './realtime-health.controller';

@Module({
  imports: [
    NexoraConfigModule.forRoot({ serviceName: 'nexora-realtime' }),
    ObservabilityModule,
    DatabaseModule,
    RedisModule,
    EventsModule,
    AuthModule,
  ],
  controllers: [RealtimeHealthController],
  providers: [
    RealtimeGateway,
    RealtimeAuthService,
    PresenceService,
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class RealtimeModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
