import { ListCursorQuery } from '../../list-cursor.dto';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const PROJECT_STATUSES = ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED'] as const;
export type ProjectStatusType = (typeof PROJECT_STATUSES)[number];

export const PROJECT_ROLES = ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const;
export type ProjectRoleType = (typeof PROJECT_ROLES)[number];

export class CreateProjectDto {
  @ApiProperty({ example: 'Core Platform Launch' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional({ example: 'core-platform-launch' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric with hyphens',
  })
  @MaxLength(100)
  slug?: string;

  @ApiPropertyOptional({ example: 'Q4 engineering delivery roadmap' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: PROJECT_STATUSES, default: 'PLANNING' })
  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatusType;
}

export class UpdateProjectDto {
  @ApiProperty({ example: 1, description: 'Expected current version for optimistic concurrency' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({ example: 'Core Platform Launch v2' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional({ example: 'Updated description' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: PROJECT_STATUSES })
  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatusType;
}

export class ProjectVersionDto {
  @ApiProperty({ example: 1, description: 'Expected current version for optimistic concurrency' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class ListProjectsQueryDto extends ListCursorQuery {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ enum: PROJECT_STATUSES })
  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatusType;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = (obj as Record<string, unknown>)[key];
    return raw === 'true' ? true : raw === 'false' ? false : raw;
  })
  @IsBoolean()
  includeArchived?: boolean;
}

export class UpsertProjectMemberDto {
  @ApiProperty({ description: 'User UUID (must hold active membership in the tenant)' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: PROJECT_ROLES, example: 'EDITOR' })
  @IsIn(PROJECT_ROLES)
  role!: ProjectRoleType;
}
