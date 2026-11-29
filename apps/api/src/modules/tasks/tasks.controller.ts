import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import {
  AssignTaskDto,
  ChangeTaskStatusDto,
  CreateDependencyDto,
  CreateTaskDto,
  ListTasksQueryDto,
  TaskVersionDto,
  UpdateTaskDto,
} from './tasks.dto';
import { TasksService } from './tasks.service';

@ApiTags('Tasks & Dependencies')
@ApiBearerAuth()
@Controller({ path: 'tasks', version: '1' })
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @TenantScoped()
  @RequirePermissions('task.create')
  @ApiOperation({ summary: 'Create a new task or subtask' })
  async create(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateTaskDto,
  ) {
    return this.tasksService.create(actor, tenant, dto);
  }

  @Get()
  @TenantScoped()
  @RequirePermissions('task.read')
  @ApiOperation({ summary: 'List tasks with filtering and cursor pagination' })
  async list(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListTasksQueryDto,
  ) {
    return this.tasksService.list(actor, tenant, query);
  }

  @Get('project/:projectId/topological-order')
  @TenantScoped()
  @RequirePermissions('task.read')
  @ApiOperation({ summary: 'Compute deterministic topological execution order for a project' })
  async getProjectOrder(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
  ) {
    return this.tasksService.getProjectTopologicalOrder(actor, tenant, projectId);
  }

  @Get(':taskId')
  @TenantScoped()
  @RequirePermissions('task.read')
  @ApiOperation({ summary: 'Get task details and subtasks' })
  async getById(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
  ) {
    return this.tasksService.getById(actor, tenant, taskId);
  }

  @Patch(':taskId')
  @TenantScoped()
  @RequirePermissions('task.update')
  @ApiOperation({ summary: 'Update task fields with optimistic concurrency (version)' })
  async update(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasksService.update(actor, tenant, taskId, dto);
  }

  @Patch(':taskId/assign')
  @TenantScoped()
  @RequirePermissions('task.update')
  @ApiOperation({ summary: 'Assign or unassign a task with optimistic concurrency' })
  async assign(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
    @Body() dto: AssignTaskDto,
  ) {
    return this.tasksService.assign(actor, tenant, taskId, dto);
  }

  @Patch(':taskId/status')
  @TenantScoped()
  @RequirePermissions('task.update')
  @ApiOperation({ summary: 'Change task status with optimistic concurrency' })
  async changeStatus(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
    @Body() dto: ChangeTaskStatusDto,
  ) {
    return this.tasksService.changeStatus(actor, tenant, taskId, dto);
  }

  @Delete(':taskId')
  @TenantScoped()
  @RequirePermissions('task.delete')
  @ApiOperation({ summary: 'Archive (soft-delete) a task with optimistic concurrency' })
  async archive(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
    @Body() dto: TaskVersionDto,
  ) {
    return this.tasksService.archive(actor, tenant, taskId, dto.version);
  }

  @Post(':taskId/dependencies')
  @TenantScoped()
  @RequirePermissions('task.update')
  @ApiOperation({ summary: 'Create a task dependency with cycle detection' })
  async createDependency(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
    @Body() dto: CreateDependencyDto,
  ) {
    return this.tasksService.createDependency(actor, tenant, taskId, dto);
  }

  @Delete(':taskId/dependencies/:dependencyId')
  @TenantScoped()
  @RequirePermissions('task.update')
  @ApiOperation({ summary: 'Remove a task dependency' })
  async removeDependency(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
    @Param('dependencyId', new ParseUUIDPipe()) dependencyId: string,
  ) {
    return this.tasksService.removeDependency(actor, tenant, taskId, dependencyId);
  }

  @Get(':taskId/dependencies')
  @TenantScoped()
  @RequirePermissions('task.read')
  @ApiOperation({ summary: 'List direct dependencies and upstream traversal' })
  async listDependencies(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
  ) {
    return this.tasksService.listDependencies(actor, tenant, taskId);
  }

  @Get(':taskId/dependents')
  @TenantScoped()
  @RequirePermissions('task.read')
  @ApiOperation({ summary: 'List direct dependents and downstream traversal' })
  async listDependents(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
  ) {
    return this.tasksService.listDependents(actor, tenant, taskId);
  }

  @Get(':taskId/impact')
  @TenantScoped()
  @RequirePermissions('task.read')
  @ApiOperation({
    summary: 'Analyze downstream impact of a task using deterministic graph traversal',
  })
  async getImpact(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId', new ParseUUIDPipe()) taskId: string,
  ) {
    return this.tasksService.getImpact(actor, tenant, taskId);
  }
}
