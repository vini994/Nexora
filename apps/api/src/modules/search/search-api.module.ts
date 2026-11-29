import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { ObservabilityModule } from '@nexora/observability';
import { SearchModule } from '@nexora/search';
import { ProjectsModule } from '../projects/projects.module';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';

@Module({
  imports: [DatabaseModule, ObservabilityModule, SearchModule, ProjectsModule],
  controllers: [SearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchApiModule {}
