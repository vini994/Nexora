import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { ObservabilityModule } from '@nexora/observability';
import { ProjectsModule } from '../projects/projects.module';
import { MeetingsController } from './meetings.controller';
import { MeetingsService } from './meetings.service';

@Module({
  imports: [DatabaseModule, ObservabilityModule, ProjectsModule],
  controllers: [MeetingsController],
  providers: [MeetingsService],
  exports: [MeetingsService],
})
export class MeetingsModule {}
