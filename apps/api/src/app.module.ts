import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule, JwtAuthGuard, RbacGuard } from '@nexora/auth';
import { AllExceptionsFilter, RequestIdMiddleware } from '@nexora/common';
import { APP_ENV_TOKEN, type AppEnv, NexoraConfigModule } from '@nexora/config';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisModule, RedisService } from '@nexora/redis';
import { DistributedThrottleStorage } from './security/distributed-throttle';
import { DashboardModule } from './modules/dashboards/dashboard.module';
import { HealthModule } from './health/health.module';
import { ActivityModule } from './modules/activity/activity.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthApiModule } from './modules/auth/auth-api.module';
import { CommentsModule } from './modules/comments/comments.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { MeetingsModule } from './modules/meetings/meetings.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { MembershipsModule } from './modules/memberships/memberships.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { SearchApiModule } from './modules/search/search-api.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { AiModule } from './modules/ai/ai.module';
import { AgentsModule } from './modules/agents/agents.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    NexoraConfigModule.forRoot({ serviceName: 'nexora-api' }),
    ObservabilityModule,
    DatabaseModule,
    RedisModule,
    EventsModule,
    AuthModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_ENV_TOKEN, RedisService],
      useFactory: (env: AppEnv, redis: RedisService) => ({
        storage: new DistributedThrottleStorage(redis, env),
        throttlers: [
          {
            ttl: env.RATE_LIMIT_TTL_MS,
            limit: env.RATE_LIMIT_MAX,
          },
        ],
      }),
    }),
    HealthModule,
    DashboardModule,
    AuditModule,
    ActivityModule,
    AuthApiModule,
    UsersModule,
    TenantsModule,
    MembershipsModule,
    ProjectsModule,
    TasksModule,
    CommentsModule,
    DocumentsModule,
    MeetingsModule,
    IntegrationsModule,
    SearchApiModule,
    AiModule,
    AgentsModule,
    NotificationsModule,
    JobsModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RbacGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
