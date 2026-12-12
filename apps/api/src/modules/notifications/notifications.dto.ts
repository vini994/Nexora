import { ListCursorQuery } from '../../list-cursor.dto';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DigestFrequency, NotificationType } from '@nexora/contracts';

export class ListNotificationsQueryDto extends ListCursorQuery {
  @ApiPropertyOptional({
    description: 'Whether to return unread notifications only',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  @Transform(({ obj, key }) => {
    const raw = (obj as Record<string, unknown>)[key];
    return raw === 'true' ? true : raw === 'false' ? false : raw;
  })
  unreadOnly?: boolean = false;

  @ApiPropertyOptional({
    description: 'Number of notifications to return',
    default: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;

  @ApiPropertyOptional({
    description: 'Pagination offset',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;
}

export class UpdateNotificationPreferencesDto {
  @ApiPropertyOptional({
    description: 'Whether email notifications are enabled',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Whether in-app notifications are enabled',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  inAppEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Frequency of compiled digest notifications',
    enum: DigestFrequency,
    example: DigestFrequency.DAILY,
  })
  @IsOptional()
  @IsEnum(DigestFrequency)
  digestFrequency?: DigestFrequency;

  @ApiPropertyOptional({
    example: 'Asia/Kolkata',
    description: 'IANA time zone used for scheduled digests',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  timeZone?: string;

  @ApiPropertyOptional({
    description: 'Array of notification types to mute / suppress',
    enum: NotificationType,
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @IsEnum(NotificationType, { each: true })
  mutedTypes?: NotificationType[];
}

const triggers = [
  'TASK_OVERDUE',
  'PROJECT_RISK_HIGH',
  'APPROVAL_REQUESTED',
  'TASK_BLOCKED',
  'TASK_ASSIGNED',
] as const;
const actions = ['NOTIFY_OWNER', 'NOTIFY_MANAGER', 'NOTIFY_APPROVER', 'NOTIFY_ASSIGNEE'] as const;

export class CreateAutomationRuleRequestDto {
  @ApiProperty({
    description: 'Human-readable name for the automation rule',
    example: 'Notify Owner on Overdue Tasks',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  name!: string;

  @ApiProperty({
    description: 'Event trigger code that activates the rule',
    example: 'TASK_OVERDUE',
    enum: triggers,
  })
  @IsIn(triggers)
  trigger!: string;

  @ApiPropertyOptional({
    description: 'Declarative, deterministic condition criteria',
    example: { priority: 'URGENT' },
  })
  @IsOptional()
  @IsObject()
  conditions?: Record<string, unknown>;

  @ApiProperty({
    description: 'Target action to execute',
    example: 'NOTIFY_OWNER',
    enum: actions,
  })
  @IsIn(actions)
  action!: string;

  @ApiPropertyOptional({
    description: 'Configuration options for the action',
    example: {},
  })
  @IsOptional()
  @IsObject()
  actionConfig?: Record<string, unknown>;

  @ApiPropertyOptional({
    description: 'Whether this automation rule is active',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean = true;
}

export class CreateNotificationInternalDto {
  tenantId!: string;
  userId!: string;
  type!: NotificationType;
  title!: string;
  body!: string;
  entityType!: string;
  entityId!: string;
  idempotencyKey?: string;
  projectId?: string;
  sendEmail?: boolean;
}
