import { ListCursorQuery } from '../../list-cursor.dto';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type {
  CreateMeetingInput,
  UpdateMeetingInput,
  AttachRecordingInput,
  ConvertActionItemInput,
  MeetingStatus,
} from '@nexora/contracts';

export const VALID_MEETING_STATUSES: MeetingStatus[] = [
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'CANCELLED',
];

export class CreateMeetingDto implements CreateMeetingInput {
  @ApiProperty({ example: 'Sprint Architecture Review' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ example: 'Discussion of database and async queue architecture' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 'a0000000-0000-0000-0000-000000000001' })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ example: '2026-11-20T10:00:00Z' })
  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;

  @ApiPropertyOptional({ example: 3600 })
  @IsOptional()
  @IsInt()
  @Min(0)
  durationSeconds?: number;
}

export class UpdateMeetingDto implements UpdateMeetingInput {
  @ApiPropertyOptional({ example: 'Updated Review Title' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: '2026-11-20T10:00:00Z' })
  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;

  @ApiPropertyOptional({ example: 1800 })
  @IsOptional()
  @IsInt()
  @Min(0)
  durationSeconds?: number;

  @ApiPropertyOptional({ enum: VALID_MEETING_STATUSES })
  @IsOptional()
  @IsEnum(VALID_MEETING_STATUSES)
  status?: MeetingStatus;
}

export class AttachRecordingDto implements AttachRecordingInput {
  @ApiProperty({
    example: 'https://s3.amazonaws.com/nexora-dev/recordings/meeting-1.mp4',
    description: 'S3 or object storage URL for the audio/video recording',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  recordingUrl!: string;
}

export const RECORDING_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
] as const;
export const MAX_RECORDING_BYTES = 25 * 1024 * 1024;

export class ReserveRecordingDto {
  @ApiProperty({ enum: RECORDING_MIME_TYPES })
  @IsIn(RECORDING_MIME_TYPES)
  mimeType!: (typeof RECORDING_MIME_TYPES)[number];

  @IsInt()
  @Min(1)
  @Max(MAX_RECORDING_BYTES)
  sizeBytes!: number;
}

export class ConfirmRecordingDto {
  @IsUUID('4')
  uploadId!: string;
}

export class ConvertActionItemDto implements ConvertActionItemInput {
  @ApiPropertyOptional({
    description: 'Target project ID for task creation. Defaults to the meeting project if unset.',
  })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'], default: 'MEDIUM' })
  @IsOptional()
  @IsEnum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'])
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
}

export class ListMeetingsQueryDto extends ListCursorQuery {
  @ApiPropertyOptional({ description: 'Filter meetings by project ID' })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ enum: VALID_MEETING_STATUSES, description: 'Filter meetings by status' })
  @IsOptional()
  @IsEnum(VALID_MEETING_STATUSES)
  status?: MeetingStatus;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset = 0;
}
