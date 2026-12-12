import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
@Controller({ path: 'comments', version: '1' })
@UseGuards(JwtAuthGuard, RbacGuard)
@TenantScoped()
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Put(':id/reactions/:emoji')
  @RequirePermissions('comment.create')
  @ApiOperation({ summary: 'Add the caller’s reaction to a visible comment' })
  addReaction(
    @CurrentActor() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('emoji') emoji: string,
  ) {
    return this.commentsService.react(actor, tenant, id, emoji, true);
  }

  @Delete(':id/reactions/:emoji')
  @RequirePermissions('comment.create')
  @ApiOperation({ summary: 'Remove the caller’s reaction from a visible comment' })
  removeReaction(
    @CurrentActor() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('emoji') emoji: string,
  ) {
    return this.commentsService.react(actor, tenant, id, emoji, false);
  }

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
