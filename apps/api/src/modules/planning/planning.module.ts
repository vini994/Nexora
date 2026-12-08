import { Module } from '@nestjs/common';
import { IntelligenceModule } from '@nexora/intelligence';
import { AgentsModule } from '../agents/agents.module';
import { AiModule } from '../ai/ai.module';
import { AuditModule } from '../audit/audit.module';
import { ProjectsModule } from '../projects/projects.module';
import { TasksModule } from '../tasks/tasks.module';
import { SearchApiModule } from '../search/search-api.module';
import { PlanningController } from './planning.controller';
import { PlanningService } from './planning.service';
import { PlanningSourceService } from './planning-source.service';
import { PlanGenerationService } from './plan-generation.service';

@Module({
  imports: [
    IntelligenceModule,
    AgentsModule,
    AiModule,
    AuditModule,
    ProjectsModule,
    TasksModule,
    SearchApiModule,
  ],
  controllers: [PlanningController],
  providers: [PlanningService, PlanningSourceService, PlanGenerationService],
  exports: [PlanGenerationService],
})
export class PlanningModule {}
