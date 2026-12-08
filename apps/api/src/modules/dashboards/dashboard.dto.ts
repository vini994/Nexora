import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import {
  DashboardProjectStatuses,
  DashboardRunStatuses,
  DashboardSortOrders,
  DashboardTaskStatuses,
} from '@nexora/contracts';

export class DashboardPageQuery {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Continuation cursor from the previous page',
  })
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @ApiPropertyOptional({ enum: DashboardSortOrders, default: 'newest' })
  @IsOptional()
  @IsIn(DashboardSortOrders)
  sort: (typeof DashboardSortOrders)[number] = 'newest';
}

export class DashboardSearchQuery extends DashboardPageQuery {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class DashboardProjectQuery extends DashboardSearchQuery {
  @ApiPropertyOptional({ enum: DashboardProjectStatuses })
  @IsOptional()
  @IsIn(DashboardProjectStatuses)
  status?: (typeof DashboardProjectStatuses)[number];
}

export class DashboardTaskQuery extends DashboardSearchQuery {
  @ApiPropertyOptional({ enum: DashboardTaskStatuses })
  @IsOptional()
  @IsIn(DashboardTaskStatuses)
  status?: (typeof DashboardTaskStatuses)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  projectId?: string;
}

export class DashboardRunQuery extends DashboardSearchQuery {
  @ApiPropertyOptional({ enum: DashboardRunStatuses })
  @IsOptional()
  @IsIn(DashboardRunStatuses)
  status?: (typeof DashboardRunStatuses)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  projectId?: string;
}

export class DashboardApprovalQuery extends DashboardSearchQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  projectId?: string;
}

export class DashboardGraphQuery extends DashboardPageQuery {
  @ApiPropertyOptional({ enum: ['nodes', 'edges'], default: 'nodes' })
  @IsOptional()
  @IsIn(['nodes', 'edges'])
  kind: 'nodes' | 'edges' = 'nodes';
}
