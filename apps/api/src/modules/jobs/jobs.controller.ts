import {
  ConflictException,
  Controller,
  DefaultValuePipe,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, RequireRoles, TenantScoped } from '@nexora/auth';
import type { TenantContext } from '@nexora/contracts';
import { BackgroundJobsService, PrismaService, type Prisma } from '@nexora/database';

const jobFields = {
  id: true,
  kind: true,
  status: true,
  scheduledAt: true,
  attempts: true,
  maxAttempts: true,
  timeoutMs: true,
  leaseExpiresAt: true,
  lastStartedAt: true,
  finishedAt: true,
  failureCode: true,
  failureMessage: true,
  result: true,
  createdAt: true,
  manualRetries: true,
} satisfies Prisma.BackgroundJobSelect;

@ApiTags('Background jobs')
@ApiBearerAuth()
@TenantScoped()
@RequireRoles('OWNER', 'ADMIN')
@Controller({ path: 'jobs', version: '1' })
export class JobsController {
  constructor(
    private readonly db: PrismaService,
    private readonly jobs: BackgroundJobsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List background jobs for the active tenant' })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    return this.db.backgroundJob.findMany({
      where: { tenantId: tenant.tenantId },
      select: jobFields,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.max(1, Math.min(100, limit)),
      skip: Math.max(0, Math.min(10000, offset)),
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read tenant job status and sanitized result' })
  async get(@CurrentTenant() tenant: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    const job = await this.db.backgroundJob.findFirst({
      where: { id, tenantId: tenant.tenantId },
      select: jobFields,
    });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  @Post(':id/retry')
  @ApiOperation({ summary: 'Retry an exhausted replay-safe job once' })
  async retry(@CurrentTenant() tenant: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.get(tenant, id);
    if (!(await this.jobs.retry(tenant.tenantId, id)).count)
      throw new ConflictException('Job is not eligible for retry');
    return this.get(tenant, id);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancel a pending job' })
  async cancel(@CurrentTenant() tenant: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.get(tenant, id);
    if (!(await this.jobs.cancel(tenant.tenantId, id)).count)
      throw new ConflictException('Job is not eligible for cancellation');
    return this.get(tenant, id);
  }
}
