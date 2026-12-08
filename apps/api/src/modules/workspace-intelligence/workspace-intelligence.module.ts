import { Module } from '@nestjs/common';
import { SearchModule } from '@nexora/search';
import { AgentsModule } from '../agents/agents.module';
import { AiModule } from '../ai/ai.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectsModule } from '../projects/projects.module';
import { SearchApiModule } from '../search/search-api.module';
import { DuplicatesService } from './duplicates.service';
import { IntelligenceRecomputeService } from './recompute.service';
import { WorkspaceIntelligenceController } from './workspace-intelligence.controller';
import { WorkspaceIntelligenceService } from './workspace-intelligence.service';

@Module({
  imports: [
    SearchModule,
    AgentsModule,
    AiModule,
    AuditModule,
    NotificationsModule,
    ProjectsModule,
    SearchApiModule,
  ],
  providers: [DuplicatesService, IntelligenceRecomputeService, WorkspaceIntelligenceService],
  controllers: [WorkspaceIntelligenceController],
  exports: [IntelligenceRecomputeService],
})
export class WorkspaceIntelligenceModule {}
