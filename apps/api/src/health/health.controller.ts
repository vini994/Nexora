import { Controller, Get, ServiceUnavailableException, VERSION_NEUTRAL } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '@nexora/auth';
import type { DependencyCheck, LivenessResponse, ReadinessResponse } from '@nexora/contracts';
import { HealthService } from './health.service';

class LivenessDto implements LivenessResponse {
  @ApiProperty({ example: 'ok' })
  status!: 'ok';

  @ApiProperty({ example: 'nexora-api' })
  service!: string;

  @ApiProperty({ example: '2026-11-12T15:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ example: 42 })
  uptimeSeconds!: number;
}

class ReadinessDto implements ReadinessResponse {
  @ApiProperty({ enum: ['ready', 'not_ready'], example: 'ready' })
  status!: 'ready' | 'not_ready';

  @ApiProperty({ example: 'nexora-api' })
  service!: string;

  @ApiProperty({ example: '2026-11-12T15:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({
    example: {
      database: { status: 'up', latencyMs: 3 },
      redis: { status: 'up', latencyMs: 1 },
      kafka: { status: 'up', latencyMs: 12 },
    },
  })
  checks!: Record<string, DependencyCheck>;
}

@ApiTags('Health')
@SkipThrottle()
@Controller({ path: 'health', version: ['1', VERSION_NEUTRAL] })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get('live')
  @ApiOperation({ summary: 'Liveness probe (dependency-free)' })
  @ApiOkResponse({ type: LivenessDto })
  getLive(): LivenessResponse {
    return this.healthService.getLiveness();
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (checks PostgreSQL, Redis, Kafka)' })
  @ApiOkResponse({ type: ReadinessDto })
  @ApiServiceUnavailableResponse({
    description: 'One or more required dependencies are down',
    type: ReadinessDto,
  })
  async getReady(): Promise<ReadinessResponse> {
    const result = await this.healthService.getReadiness();
    if (!result.ready) {
      throw new ServiceUnavailableException(result.body);
    }
    return result.body;
  }
}
