import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisModule } from '@nexora/redis';
import { ActivityModule } from '../activity/activity.module';
import { AuditModule } from '../audit/audit.module';
import { ProjectsModule } from '../projects/projects.module';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    EventsModule,
    ObservabilityModule,
    AuditModule,
    ActivityModule,
    ProjectsModule,
  ],
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
