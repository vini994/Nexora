import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisModule } from '@nexora/redis';
import { ActivityModule } from '../activity/activity.module';
import { AuditModule } from '../audit/audit.module';
import { ProjectsModule } from '../projects/projects.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    EventsModule,
    ObservabilityModule,
    AuditModule,
    ActivityModule,
    ProjectsModule,
    NotificationsModule,
  ],
  controllers: [CommentsController],
  providers: [CommentsService],
  exports: [CommentsService],
})
export class CommentsModule {}
