import { ListCursorQuery } from '../../list-cursor.dto';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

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

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  mentionedUserIds?: string[];
}

export class UpdateCommentDto {
  @IsString()
  @IsNotEmpty()
  content!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class ListCommentsQueryDto extends ListCursorQuery {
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
}
