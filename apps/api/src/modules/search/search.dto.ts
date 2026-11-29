import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SEARCH_ENTITY_TYPES, type SearchEntityType, type SearchMode } from '@nexora/contracts';

const VALID_SEARCH_TYPES = [...SEARCH_ENTITY_TYPES, 'ALL'];
const VALID_MODES: SearchMode[] = ['hybrid', 'keyword', 'vector'];

export class SearchQueryDto {
  @ApiPropertyOptional({
    description: 'Free-form search query string',
    example: 'distributed outbox architecture',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  query?: string;

  @ApiPropertyOptional({
    description: 'Filter by entity type (or ALL)',
    enum: VALID_SEARCH_TYPES,
    example: 'ALL',
  })
  @IsOptional()
  @IsIn(VALID_SEARCH_TYPES, {
    message: `entityType must be one of: ${VALID_SEARCH_TYPES.join(', ')}`,
  })
  entityType?: SearchEntityType | 'ALL';

  @ApiPropertyOptional({
    description: 'Scope search to a specific project',
    example: 'd3b07384-d113-4638-b611-30d07521e847',
  })
  @IsOptional()
  @IsUUID('4')
  projectId?: string;

  @ApiPropertyOptional({
    description: 'Filter items created after this ISO date',
    example: '2026-01-01T00:00:00Z',
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({
    description: 'Filter items created before this ISO date',
    example: '2026-12-31T23:59:59Z',
  })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    description: 'Filter items by creator/author user ID',
    example: '3a5b81a7-024f-4d69-8260-6a978f85f319',
  })
  @IsOptional()
  @IsUUID('4')
  authorId?: string;

  @ApiPropertyOptional({
    description: 'Filter by entity status (e.g. ACTIVE, COMPLETED, TODO)',
    example: 'ACTIVE',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  status?: string;

  @ApiPropertyOptional({
    description: 'Retrieval mode: hybrid (default), keyword, or vector',
    enum: VALID_MODES,
    default: 'hybrid',
  })
  @IsOptional()
  @IsIn(VALID_MODES)
  mode: SearchMode = 'hybrid';

  @ApiPropertyOptional({
    description: 'Page limit (1 to 100)',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({
    description: 'Zero-based offset for pagination',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset = 0;
}
