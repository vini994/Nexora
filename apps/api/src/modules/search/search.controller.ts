import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, TenantScoped } from '@nexora/auth';
import type { ActorContext, SearchResponse, TenantContext } from '@nexora/contracts';
import { SearchQueryDto } from './search.dto';
import { SearchService } from './search.service';

@ApiTags('Search')
@ApiBearerAuth()
@Controller({ path: 'search', version: '1' })
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @TenantScoped()
  @ApiOperation({
    summary:
      'Unified search across projects, tasks, comments, meetings, documents, decisions, action items, integration activity',
  })
  async search(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: SearchQueryDto,
  ): Promise<SearchResponse> {
    return this.searchService.search(actor, tenant, query);
  }
}
