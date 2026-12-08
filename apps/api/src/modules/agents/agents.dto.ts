import { ListCursorQuery } from '../../list-cursor.dto';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AgentRunStatus } from '@nexora/contracts';

export class AgentRunOptionsDto {
  @ApiPropertyOptional({
    description: 'Whether to automatically approve low risk actions',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  autoApproveLowRisk?: boolean;

  @ApiPropertyOptional({
    description: 'Maximum plan steps to execute in this run',
    default: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(25)
  maxSteps?: number;
}

export class CreateAgentRunRequestDto {
  @ApiPropertyOptional({ description: 'Persist and execute in the background', default: true })
  @IsOptional()
  @IsBoolean()
  defer?: boolean;

  @ApiProperty({
    description: 'Natural language goal or request for the agent to plan and execute',
    example: 'Create a sprint review project and prepare kickoff tasks for the backend team',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  prompt!: string;

  @ApiPropertyOptional({
    description: 'Optional descriptive title for this agent execution run',
    example: 'Sprint Review Setup',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    description: 'Target project ID if the agent should operate within an existing project',
    example: 'd9b2d63d-a233-4123-847e-ef851a1d568c',
  })
  @IsOptional()
  @IsUUID('4')
  projectId?: string;

  @ApiPropertyOptional({
    description: 'Agent execution configuration options',
    type: AgentRunOptionsDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AgentRunOptionsDto)
  options?: AgentRunOptionsDto;
}

export class ApproveActionRequestDto {
  @ApiProperty({
    description: 'Approval decision: true to authorize execution, false to reject and cancel run',
    example: true,
  })
  @IsBoolean()
  approved!: boolean;

  @ApiPropertyOptional({
    description: 'Optional human reason if rejecting or overriding the action',
    example: 'Target email recipient is not part of this client engagement',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  rejectionReason?: string;
}

export class ListAgentRunsQueryDto extends ListCursorQuery {
  @ApiPropertyOptional({
    description: 'Number of runs to return (1-100)',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    description: 'Pagination offset',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;

  @ApiPropertyOptional({
    description: 'Filter by agent run status',
    enum: AgentRunStatus,
  })
  @IsOptional()
  @IsEnum(AgentRunStatus)
  status?: AgentRunStatus;
}

export class RejectApprovalRequestDto {
  @ApiPropertyOptional({
    description: 'Reason for rejecting the approval request',
    example: 'Action parameters are incorrect or unverified',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class ExecuteApprovedActionRequestDto {
  @ApiPropertyOptional({
    description:
      'Optional payload parameters to execute. Server-side verification enforces that it must match approved input hash.',
  })
  @IsOptional()
  input?: Record<string, unknown>;
}

export class ListAgentApprovalsQueryDto extends ListCursorQuery {
  @ApiPropertyOptional({
    description: 'Number of approvals to return (1-100)',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    description: 'Pagination offset',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;

  @ApiPropertyOptional({
    description: 'Filter by approval status',
    enum: ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'EXECUTED'],
  })
  @IsOptional()
  @IsString()
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED' | 'EXECUTED';

  @ApiPropertyOptional({
    description: 'Filter by agent run ID',
  })
  @IsOptional()
  @IsUUID('4')
  agentRunId?: string;
}
