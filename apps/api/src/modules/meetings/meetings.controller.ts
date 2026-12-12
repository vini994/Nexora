import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser, RequirePermissions, TenantScoped } from '@nexora/auth';
import type { ActorContext, MeetingResponse, TenantContext } from '@nexora/contracts';
import {
  AttachRecordingDto,
  ConfirmRecordingDto,
  ReserveRecordingDto,
  ConvertActionItemDto,
  CreateMeetingDto,
  ListMeetingsQueryDto,
  UpdateMeetingDto,
} from './meetings.dto';
import { MeetingsService } from './meetings.service';

@ApiTags('Meetings & Intelligence')
@ApiBearerAuth()
@Controller({ path: 'meetings', version: '1' })
export class MeetingsController {
  constructor(private readonly meetingsService: MeetingsService) {}

  @Post()
  @TenantScoped()
  @RequirePermissions('meeting.create')
  @ApiOperation({ summary: 'Create a new meeting record' })
  @ApiResponse({ status: 201, description: 'Meeting created successfully' })
  async create(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateMeetingDto,
  ): Promise<MeetingResponse> {
    return this.meetingsService.create(actor, tenant, dto);
  }

  @Get()
  @TenantScoped()
  @RequirePermissions('meeting.read')
  @ApiOperation({ summary: 'List meetings with project filtering and pagination' })
  @ApiResponse({ status: 200, description: 'Meetings retrieved successfully' })
  async list(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListMeetingsQueryDto,
  ) {
    return this.meetingsService.list(actor, tenant, query);
  }

  @Get(':id')
  @TenantScoped()
  @RequirePermissions('meeting.read')
  @ApiOperation({
    summary: 'Get meeting by ID including transcript, decisions, action items, and risks',
  })
  @ApiResponse({ status: 200, description: 'Meeting details' })
  async findById(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MeetingResponse> {
    return this.meetingsService.findById(actor, tenant, id);
  }

  @Patch(':id')
  @TenantScoped()
  @RequirePermissions('meeting.update')
  @ApiOperation({ summary: 'Update meeting metadata or status' })
  @ApiResponse({ status: 200, description: 'Meeting updated successfully' })
  async update(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMeetingDto,
  ): Promise<MeetingResponse> {
    return this.meetingsService.update(actor, tenant, id, dto);
  }

  @Delete(':id')
  @TenantScoped()
  @RequirePermissions('meeting.delete')
  @ApiOperation({ summary: 'Soft delete a meeting' })
  @ApiResponse({ status: 200, description: 'Meeting soft deleted' })
  async delete(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ deleted: boolean }> {
    return this.meetingsService.delete(actor, tenant, id);
  }

  @Post(':id/recording')
  @TenantScoped()
  @RequirePermissions('meeting.process')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary:
      'Attach recording URL and enqueue asynchronous transcription and intelligence pipeline',
    description:
      'Never blocks HTTP request waiting for transcription. Writes to transactional outbox.',
  })
  @ApiResponse({ status: 202, description: 'Recording accepted; async processing enqueued' })
  async attachRecording(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachRecordingDto,
  ): Promise<MeetingResponse> {
    return this.meetingsService.attachRecording(actor, tenant, id, dto);
  }

  @Post(':id/recording/upload-url')
  @Header('Cache-Control', 'private, no-store')
  @TenantScoped()
  @RequirePermissions('meeting.process')
  @ApiOperation({ summary: 'Reserve a scoped direct upload for an audio recording' })
  reserveRecording(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReserveRecordingDto,
  ) {
    return this.meetingsService.reserveRecording(actor, tenant, id, body);
  }

  @Post(':id/recording/confirm')
  @HttpCode(HttpStatus.ACCEPTED)
  @TenantScoped()
  @RequirePermissions('meeting.process')
  @ApiOperation({ summary: 'Verify an uploaded recording and enqueue processing' })
  confirmRecording(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConfirmRecordingDto,
  ) {
    return this.meetingsService.confirmRecording(actor, tenant, id, body.uploadId);
  }

  @Get(':id/recording/playback-url')
  @Header('Cache-Control', 'private, no-store')
  @TenantScoped()
  @RequirePermissions('meeting.read')
  @ApiOperation({ summary: 'Get an authorized, expiring recording playback URL' })
  getPlaybackUrl(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.meetingsService.getPlaybackUrl(actor, tenant, id);
  }

  @Post(':id/action-items/:actionItemId/convert-to-task')
  @TenantScoped()
  @RequirePermissions('task.create')
  @ApiOperation({
    summary: 'Convert an extracted meeting action item into a first-class project task',
    description: 'Links the meeting action item to the created task ID and marks it CONVERTED.',
  })
  @ApiResponse({ status: 201, description: 'Action item converted to task successfully' })
  async convertActionItemToTask(
    @CurrentUser() actor: ActorContext,
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('actionItemId', ParseUUIDPipe) actionItemId: string,
    @Body() dto: ConvertActionItemDto,
  ) {
    return this.meetingsService.convertActionItemToTask(actor, tenant, id, actionItemId, dto);
  }
}
