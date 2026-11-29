import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  type AllowedMimeType,
  DocumentStatusEnum,
  type DocumentStatus,
} from '@nexora/contracts';

export class CreateUploadUrlDto {
  @ApiProperty({
    description: 'Target project ID',
    example: 'd3b07384-d113-4638-b611-30d07521e847',
  })
  @IsUUID('4', { message: 'projectId must be a valid UUID' })
  @IsNotEmpty()
  projectId!: string;

  @ApiProperty({ description: 'Original file name', example: 'system_architecture.pdf' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @ApiProperty({
    description: 'Document MIME type',
    enum: ALLOWED_DOCUMENT_MIME_TYPES,
    example: 'application/pdf',
  })
  @IsString()
  @IsIn(ALLOWED_DOCUMENT_MIME_TYPES, {
    message: `mimeType must be one of: ${ALLOWED_DOCUMENT_MIME_TYPES.join(', ')}`,
  })
  mimeType!: AllowedMimeType;

  @ApiProperty({ description: 'File size in bytes (max 50MB)', example: 1048576 })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Max(52_428_800, { message: 'File size must not exceed 50MB (52,428,800 bytes)' })
  sizeBytes!: number;
}

export class ListDocumentsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by project ID' })
  @IsOptional()
  @IsUUID('4')
  projectId?: string;

  @ApiPropertyOptional({ description: 'Filter by document status', enum: DocumentStatusEnum })
  @IsOptional()
  @IsEnum(DocumentStatusEnum)
  status?: DocumentStatus;

  @ApiPropertyOptional({ description: 'Cursor for pagination' })
  @IsOptional()
  @IsUUID('4')
  cursor?: string;

  @ApiPropertyOptional({ description: 'Number of items to return', default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
