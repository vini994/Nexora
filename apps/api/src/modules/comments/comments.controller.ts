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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentActor,
  CurrentTenant,
  JwtAuthGuard,
  RbacGuard,
  RequirePermissions,
  TenantScoped,
} from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { CreateCommentDto, ListCommentsQueryDto, UpdateCommentDto } from './comments.dto';
import { CommentsService } from './comments.service';

@ApiTags('Comments')
@ApiBearerAuth()
@ApiHeader({ name: 'x-tenant-id', required: true, description: 'Active Tenant UUID' })
@Controller({ path: 'comments', version: '1' })
@UseGuards(JwtAuthGuard, RbacGuard)
@TenantScoped()
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Post()
  @RequirePermissions('comment.create')
  @ApiOperation({
    summary: 'Create and sanitize a new comment on a task, project, meeting, or document',
  })
  async create(
    @CurrentActor() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateCommentDto,
  ) {
    return this.commentsService.create(actor, tenant, dto);
  }

  @Get()
  @RequirePermissions('comment.read')
  @ApiOperation({ summary: 'List comments on an entity with cursor pagination' })
  async list(
    @CurrentActor() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListCommentsQueryDto,
  ) {
    return this.commentsService.list(actor, tenant, query);
  }

  @Patch(':id')
  @RequirePermissions('comment.update')
  @ApiOperation({ summary: 'Update comment content with optimistic concurrency control' })
  async update(
    @CurrentActor() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.commentsService.update(actor, tenant, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('comment.delete')
  @ApiOperation({ summary: 'Soft-delete a comment' })
  async delete(
    @CurrentActor() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.commentsService.delete(actor, tenant, id);
  }
}
