import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';

export enum CommentEntityTypeEnum {
  TASK = 'TASK',
  PROJECT = 'PROJECT',
  MEETING = 'MEETING',
  DOCUMENT = 'DOCUMENT',
}

export class CreateCommentDto {
  @IsEnum(CommentEntityTypeEnum)
  entityType!: CommentEntityTypeEnum;

  @IsString()
  @IsNotEmpty()
  entityId!: string;

  @IsString()
  @IsNotEmpty()
  content!: string;
}

export class UpdateCommentDto {
  @IsString()
  @IsNotEmpty()
  content!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class ListCommentsQueryDto {
  @IsEnum(CommentEntityTypeEnum)
  entityType!: CommentEntityTypeEnum;

  @IsString()
  @IsNotEmpty()
  entityId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsString()
  cursor?: string;
}
