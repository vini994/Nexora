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
  CreateProjectDto,
  ListProjectsQueryDto,
  ProjectVersionDto,
  UpdateProjectDto,
  UpsertProjectMemberDto,
} from './projects.dto';
import { ProjectsService } from './projects.service';

@ApiTags('Projects')
@ApiBearerAuth()
@Controller({ path: 'projects', version: '1' })
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  @TenantScoped()
  @RequirePermissions('project.create')
  @ApiOperation({ summary: 'Create a new project in the current tenant' })
  async create(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateProjectDto,
  ) {
    return this.projectsService.create(actor, tenant, dto);
  }

  @Get()
  @TenantScoped()
  @RequirePermissions('project.read')
  @ApiOperation({ summary: 'List projects in the current tenant with cursor pagination' })
  async list(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListProjectsQueryDto,
  ) {
    return this.projectsService.list(actor, tenant, query);
  }

  @Get(':projectId')
  @TenantScoped()
  @RequirePermissions('project.read')
  @ApiOperation({ summary: 'Get project details by ID' })
  async getById(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
  ) {
    return this.projectsService.getById(actor, tenant, projectId);
  }

  @Patch(':projectId')
  @TenantScoped()
  @RequirePermissions('project.update')
  @ApiOperation({ summary: 'Update project with optimistic concurrency (version check)' })
  async update(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(actor, tenant, projectId, dto);
  }

  @Post(':projectId/archive')
  @TenantScoped()
  @RequirePermissions('project.delete')
  @ApiOperation({ summary: 'Archive (soft-delete) a project with optimistic concurrency' })
  async archive(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Body() dto: ProjectVersionDto,
  ) {
    return this.projectsService.archive(actor, tenant, projectId, dto.version);
  }

  @Post(':projectId/restore')
  @TenantScoped()
  @RequirePermissions('project.update')
  @ApiOperation({ summary: 'Restore an archived project with optimistic concurrency' })
  async restore(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Body() dto: ProjectVersionDto,
  ) {
    return this.projectsService.restore(actor, tenant, projectId, dto.version);
  }

  @Get(':projectId/members')
  @TenantScoped()
  @RequirePermissions('project.read')
  @ApiOperation({ summary: 'List members of a project' })
  async listMembers(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
  ) {
    return this.projectsService.listMembers(actor, tenant, projectId);
  }

  @Post(':projectId/members')
  @TenantScoped()
  @RequirePermissions('project.update')
  @ApiOperation({ summary: 'Add or update a project member role' })
  async upsertMember(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Body() dto: UpsertProjectMemberDto,
  ) {
    return this.projectsService.upsertMember(actor, tenant, projectId, dto);
  }

  @Delete(':projectId/members/:userId')
  @TenantScoped()
  @RequirePermissions('project.update')
  @ApiOperation({ summary: 'Remove a member from a project' })
  async removeMember(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ) {
    return this.projectsService.removeMember(actor, tenant, projectId, userId);
  }
}
