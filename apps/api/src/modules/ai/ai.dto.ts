import { ListCursorQuery } from '../../list-cursor.dto';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class RagQueryRequestDto {
  @ApiProperty({
    description: 'Natural language query or question about the project or workspace',
    example: 'What are the top risks and blocked items for Sprint 3?',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  query!: string;

  @ApiPropertyOptional({ type: [String], maxItems: 3 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  previousQuestions?: string[];

  @ApiPropertyOptional({
    description: 'Optional project ID to scope the RAG retrieval',
    example: 'c6e34b6f-dbb6-4710-abbc-38beac8cba03',
  })
  @IsOptional()
  @IsUUID('4')
  projectId?: string;

  @ApiPropertyOptional({
    description: 'Max token budget for retrieved context',
    default: 1500,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(8000)
  maxTokens?: number;

  @ApiPropertyOptional({
    description: 'Generation temperature',
    default: 0.2,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  temperature?: number;
}

export class AnalyzeProjectRiskRequestDto {
  @ApiPropertyOptional({
    description: 'Whether to include unstructured AI signals from meetings and discussions',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  includeAiSignals?: boolean;
}

export class UpdateTenantAiBudgetRequestDto {
  @ApiPropertyOptional({
    description: 'Monthly token limit',
    example: 2000000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  monthlyTokenBudget?: number;

  @ApiPropertyOptional({
    description: 'Monthly cost limit in USD',
    example: 100.0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  monthlyCostBudget?: number;

  @ApiPropertyOptional({
    description: 'Whether to strictly block requests when limit is reached',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  hardLimitEnabled?: boolean;
}

export class ListAiUsageQueryDto extends ListCursorQuery {
  @ApiPropertyOptional({
    description: 'Max records to return',
    default: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Records offset',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  @ApiPropertyOptional({
    description: 'Filter by provider name',
    example: 'openai',
  })
  @IsOptional()
  @IsString()
  provider?: string;
}
