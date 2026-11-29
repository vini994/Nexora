import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { IntelligenceModule } from '@nexora/intelligence';
import { ObservabilityModule } from '@nexora/observability';
import { AiController } from './ai.controller';
import { AiUsageService } from './ai-usage.service';
import { ContextService } from './context.service';
import { ProjectRiskService } from './project-risk.service';
import { RagService } from './rag.service';

@Module({
  imports: [DatabaseModule, IntelligenceModule, ObservabilityModule],
  controllers: [AiController],
  providers: [ContextService, AiUsageService, ProjectRiskService, RagService],
  exports: [ContextService, AiUsageService, ProjectRiskService, RagService],
})
export class AiModule {}
