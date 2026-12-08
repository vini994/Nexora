import {
  HttpStatus,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { AppException } from '@nexora/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import {
  EditProjectPlanSchema,
  PlanVersionRequestSchema,
  SubmitProductBriefSchema,
  type ActorContext,
  type TenantContext,
} from '@nexora/contracts';
import { z } from 'zod';
import { PlanningService } from './planning.service';

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new AppException(
      'Invalid planning request',
      'VALIDATION_ERROR',
      HttpStatus.BAD_REQUEST,
      result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        constraints: [issue.message],
      })),
    );

  return result.data;
}

@ApiTags('Project planning')
@ApiBearerAuth()
@TenantScoped()
@Controller({ path: 'project-plans', version: '1' })
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}

  @Post()
  @HttpCode(202)
  @RequirePermissions('project.create', 'task.create', 'task.update')
  @ApiOperation({ summary: 'Queue project planning from a product brief or authorized documents' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        brief: { type: 'string' },
        documentIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
        contextProjectId: { type: 'string', format: 'uuid' },
        deadline: { type: 'string', format: 'date-time' },
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              userId: { type: 'string', format: 'uuid' },
              skills: { type: 'array', items: { type: 'string' } },
              capacityHours: { type: 'number' },
            },
          },
        },
      },
    },
  })
  submit(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Body() body: unknown,
  ) {
    return this.planning.submit(
      tenant.tenantId,
      actor.userId,
      parse(SubmitProductBriefSchema, body),
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read current status, evidence and mutation preview' })
  get(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.planning.get(tenant.tenantId, actor.userId, id);
  }

  @Get(':id/versions/:version')
  @ApiOperation({ summary: 'Inspect a historical plan version' })
  getVersion(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.planning.get(tenant.tenantId, actor.userId, id, version);
  }

  @Get(':id/compare')
  @ApiOperation({ summary: 'Compare two ready versions' })
  compare(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from', ParseIntPipe) from: number,
    @Query('to', ParseIntPipe) to: number,
  ) {
    return this.planning.compare(tenant.tenantId, actor.userId, id, from, to);
  }

  @Put(':id')
  @RequirePermissions('project.create', 'task.create', 'task.update')
  @ApiOperation({ summary: 'Create a new version from edited content' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['version', 'content'],
      properties: { version: { type: 'integer' }, content: { type: 'object' } },
    },
  })
  edit(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { version, content } = parse(EditProjectPlanSchema, body);
    return this.planning.revise(tenant.tenantId, actor.userId, id, version, content);
  }

  @Post(':id/regenerate')
  @HttpCode(202)
  @RequirePermissions('project.create', 'task.create', 'task.update')
  @ApiOperation({ summary: 'Queue a new version from the original sources' })
  @ApiBody({
    schema: { type: 'object', required: ['version'], properties: { version: { type: 'integer' } } },
  })
  regenerate(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.planning.revise(
      tenant.tenantId,
      actor.userId,
      id,
      parse(PlanVersionRequestSchema, body).version,
    );
  }

  @Post(':id/approve')
  @RequirePermissions('agent.approve')
  @ApiOperation({ summary: 'Approve the exact current plan version for one hour' })
  @ApiBody({
    schema: { type: 'object', required: ['version'], properties: { version: { type: 'integer' } } },
  })
  approve(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.planning.approve(
      tenant.tenantId,
      actor.userId,
      id,
      parse(PlanVersionRequestSchema, body).version,
    );
  }

  @Post(':id/apply')
  @RequirePermissions('project.create', 'task.create', 'task.update')
  @ApiOperation({ summary: 'Apply the exact approved version transactionally' })
  @ApiBody({
    schema: { type: 'object', required: ['version'], properties: { version: { type: 'integer' } } },
  })
  apply(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() actor: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.planning.apply(
      tenant.tenantId,
      actor.userId,
      id,
      parse(PlanVersionRequestSchema, body).version,
    );
  }
}
