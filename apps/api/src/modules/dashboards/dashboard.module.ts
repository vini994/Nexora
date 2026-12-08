import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module';
import { ProjectsModule } from '../projects/projects.module';
import { DashboardController } from './dashboard.controller';
import { DashboardAgentService } from './dashboard-agent.service';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [ActivityModule, ProjectsModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardAgentService],
})
export class DashboardModule {}
