import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisModule } from '@nexora/redis';
import { ActivityModule } from '../activity/activity.module';
import { AuditModule } from '../audit/audit.module';
import { ProjectAuthorizationService } from './project-authorization.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    EventsModule,
    ObservabilityModule,
    AuditModule,
    ActivityModule,
  ],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectAuthorizationService],
  exports: [ProjectsService, ProjectAuthorizationService],
})
export class ProjectsModule {}
