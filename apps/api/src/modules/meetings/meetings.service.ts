import { readPage, sortDirection } from '../../read-pagination';
import { APP_ENV_TOKEN, isRecordingReferenceAllowed, type AppEnv } from '@nexora/config';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import type {
  Meeting,
  Transcript,
  TranscriptSegment,
  MeetingDecision,
  MeetingActionItem,
  MeetingRisk,
} from '@prisma/client';
import type {
  ActorContext,
  MeetingActionItemConvertedPayload,
  MeetingRecordingUploadedPayload,
  MeetingResponse,
  TaskCreatedPayload,
  TenantContext,
} from '@nexora/contracts';
import {
  MEETING_ACTION_ITEM_CONVERTED_EVENT,
  MEETING_RECORDING_UPLOADED_EVENT,
  TASK_CREATED_EVENT,
} from '@nexora/contracts';
import {
  BackgroundJobsService,
  EntitlementService,
  PrismaService,
  type JobClaim,
} from '@nexora/database';
import {
  buildMeetingRecordingKey,
  MANAGED_RECORDING_PREFIX,
  STORAGE_SERVICE_TOKEN,
  type StorageService,
} from '@nexora/storage';
import { StructuredLoggerService } from '@nexora/observability';
import { PermanentError } from '@nexora/events';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import type {
  AttachRecordingDto,
  ConvertActionItemDto,
  CreateMeetingDto,
  ListMeetingsQueryDto,
  UpdateMeetingDto,
  ReserveRecordingDto,
} from './meetings.dto';

type MeetingWithRelations = Meeting & {
  transcript?: (Transcript & { segments?: TranscriptSegment[] }) | null;
  decisions?: MeetingDecision[];
  actionItems?: MeetingActionItem[];
  risks?: MeetingRisk[];
};

@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAuth: ProjectAuthorizationService,
    private readonly logger: StructuredLoggerService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    @Inject(STORAGE_SERVICE_TOKEN) private readonly storage: StorageService,
    private readonly jobs: BackgroundJobsService,
    private readonly entitlements: EntitlementService,
  ) {}

  async create(
    actor: ActorContext,
    tenant: TenantContext,
    dto: CreateMeetingDto,
  ): Promise<MeetingResponse> {
    if (dto.projectId) {
      await this.projectAuth.assertProjectAccess(actor, tenant, dto.projectId, ['OWNER', 'EDITOR']);
    }

    const meeting = await this.prisma.meeting.create({
      data: {
        tenantId: tenant.tenantId,
        projectId: dto.projectId ?? null,
        title: dto.title,
        description: dto.description ?? null,
        scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
        durationSeconds: dto.durationSeconds ?? null,
        status: 'SCHEDULED',
        createdBy: actor.userId,
      },
      include: {
        transcript: {
          include: {
            segments: {
              orderBy: { segmentIndex: 'asc' },
            },
          },
        },
        decisions: true,
        actionItems: true,
        risks: true,
      },
    });

    await this.prisma.activity.create({
      data: {
        tenantId: tenant.tenantId,
        actorType: 'USER',
        actorId: actor.userId,
        action: 'meeting.created',
        entityType: 'MEETING',
        entityId: meeting.id,
        metadata: { title: meeting.title, projectId: meeting.projectId },
      },
    });

    this.logger.log(
      `Meeting created: ${meeting.id} in tenant ${tenant.tenantId}`,
      MeetingsService.name,
    );
    return this.mapToResponse(meeting);
  }

  async list(
    actor: ActorContext,
    tenant: TenantContext,
    query: ListMeetingsQueryDto,
  ): Promise<{ items: MeetingResponse[]; total: number; nextCursor: string | null }> {
    const where = {
      tenantId: tenant.tenantId,
      deletedAt: null,
      ...(query.projectId ? { projectId: query.projectId } : {}),
      OR: [
        { projectId: null },
        {
          project: {
            tenantId: tenant.tenantId,
            deletedAt: null,
            ...(tenant.role === 'ADMIN' || tenant.role === 'OWNER'
              ? {}
              : { members: { some: { userId: actor.userId } } }),
          },
        },
      ],
      ...(query.status ? { status: query.status } : {}),
      ...(query.q?.trim()
        ? { title: { contains: query.q.trim(), mode: 'insensitive' as const } }
        : {}),
    };

    return this.prisma.$transaction(
      async (tx) => {
        const direction = sortDirection(query);
        const [page, total] = await Promise.all([
          readPage(
            query,
            (id) => tx.meeting.findFirst({ where: { ...where, id }, select: { id: true } }),
            (paging) =>
              tx.meeting.findMany({
                where,
                ...paging,
                orderBy: [{ createdAt: direction }, { id: direction }],
                include: {
                  transcript: { include: { segments: { orderBy: { segmentIndex: 'asc' } } } },
                  decisions: true,
                  actionItems: true,
                  risks: true,
                },
              }),
          ),
          tx.meeting.count({ where }),
        ]);
        return {
          items: page.items.map((meeting) => this.mapToResponse(meeting)),
          total,
          nextCursor: page.nextCursor,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async findById(actor: ActorContext, tenant: TenantContext, id: string): Promise<MeetingResponse> {
    const meeting = await this.prisma.meeting.findFirst({
      where: { id, tenantId: tenant.tenantId, deletedAt: null },
      include: {
        transcript: {
          include: {
            segments: {
              orderBy: { segmentIndex: 'asc' },
            },
          },
        },
        decisions: {
          orderBy: { createdAt: 'asc' },
        },
        actionItems: {
          orderBy: { createdAt: 'asc' },
        },
        risks: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!meeting) {
      throw new NotFoundException(`Meeting ${id} not found`);
    }

    if (meeting.projectId)
      await this.projectAuth.assertProjectAccess(actor, tenant, meeting.projectId, [
        'OWNER',
        'EDITOR',
        'COMMENTER',
        'VIEWER',
      ]);

    return this.mapToResponse(meeting);
  }

  async update(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
    dto: UpdateMeetingDto,
  ): Promise<MeetingResponse> {
    const existing = await this.prisma.meeting.findFirst({
      where: { id, tenantId: tenant.tenantId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException(`Meeting ${id} not found`);
    }

    if (existing.projectId)
      await this.projectAuth.assertProjectAccess(actor, tenant, existing.projectId, [
        'OWNER',
        'EDITOR',
      ]);

    const meeting = await this.prisma.meeting.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.scheduledAt !== undefined
          ? { scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null }
          : {}),
        ...(dto.durationSeconds !== undefined ? { durationSeconds: dto.durationSeconds } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
      include: {
        transcript: {
          include: {
            segments: {
              orderBy: { segmentIndex: 'asc' },
            },
          },
        },
        decisions: true,
        actionItems: true,
        risks: true,
      },
    });

    return this.mapToResponse(meeting);
  }

  async delete(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
  ): Promise<{ deleted: boolean }> {
    const existing = await this.prisma.meeting.findFirst({
      where: { id, tenantId: tenant.tenantId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException(`Meeting ${id} not found`);
    }

    if (existing.projectId)
      await this.projectAuth.assertProjectAccess(actor, tenant, existing.projectId, [
        'OWNER',
        'EDITOR',
      ]);

    await this.prisma.meeting.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return { deleted: true };
  }

  /**
   * Asynchronous pipeline entrypoint: attaches recording URL and enqueues transactional outbox event.
   * Never blocks an HTTP request waiting for transcription.
   */
  async attachRecording(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
    dto: AttachRecordingDto,
  ): Promise<MeetingResponse> {
    if (this.env.MEETING_AI_PROVIDER === 'openai')
      throw new BadRequestException('Upload a PCM WAV recording for production transcription');
    if (
      !isRecordingReferenceAllowed(
        dto.recordingUrl,
        this.env.RECORDING_ORIGINS,
        ['development', 'test'].includes(this.env.NODE_ENV),
      )
    )
      throw new BadRequestException('Recording origin is unavailable');
    const meeting = await this.recordingMeeting(actor, tenant, id, true);
    return this.queueRecording(actor, tenant, meeting, dto.recordingUrl);
  }

  private async recordingMeeting(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
    write: boolean,
  ) {
    const meeting = await this.prisma.meeting.findFirst({
      where: { id, tenantId: tenant.tenantId, deletedAt: null },
    });
    if (!meeting) throw new NotFoundException('Meeting unavailable');
    if (meeting.projectId)
      await this.projectAuth.assertProjectAccess(
        actor,
        tenant,
        meeting.projectId,
        write ? ['OWNER', 'EDITOR'] : ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'],
      );
    return meeting;
  }

  async reserveRecording(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
    dto: ReserveRecordingDto,
  ) {
    if (this.env.MEETING_AI_PROVIDER === 'openai' && dto.mimeType !== 'audio/wav')
      throw new BadRequestException('Upload a PCM WAV recording for production transcription');
    const meeting = await this.recordingMeeting(actor, tenant, id, true);
    const now = new Date();
    if (meeting.recordingUploadExpiresAt && meeting.recordingUploadExpiresAt > now)
      throw new ConflictException('A recording upload is already reserved for this meeting');
    if (dto.sizeBytes > this.env.MAX_FILE_SIZE_BYTES)
      throw new BadRequestException('Recording is too large');
    if (
      meeting.errorReason === 'RECONCILIATION_REQUIRED' ||
      meeting.transcriptId ||
      meeting.status === 'PROCESSING' ||
      meeting.status === 'CANCELLED'
    )
      throw new ConflictException('This meeting cannot accept another recording');
    const uploadId = randomUUID();
    const key = buildMeetingRecordingKey(tenant.tenantId, id, uploadId);
    const ticket = await this.storage.generateUploadUrl(key, dto.mimeType, 300, dto.sizeBytes);
    const expiresAt = new Date(now.getTime() + ticket.expiresInSeconds * 1000);
    await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenant.tenantId);
      if (
        !(await tx.tenant.findFirst({
          where: { id: tenant.tenantId, status: 'ACTIVE' },
          select: { id: true },
        }))
      )
        throw new ConflictException('Workspace unavailable');
      await this.entitlements.requireFeature(tenant.tenantId, 'AI', tx);
      if (meeting.projectId)
        await this.projectAuth.assertProjectAccess(
          actor,
          tenant,
          meeting.projectId,
          ['OWNER', 'EDITOR'],
          {},
          tx,
        );
      const reserved = await tx.meeting.updateMany({
        where: {
          id,
          tenantId: tenant.tenantId,
          deletedAt: null,
          transcriptId: null,
          status: { notIn: ['PROCESSING', 'CANCELLED'] },
          OR: [{ recordingUploadExpiresAt: null }, { recordingUploadExpiresAt: { lte: now } }],
        },
        data: {
          recordingUploadId: uploadId,
          recordingUploadSize: dto.sizeBytes,
          recordingUploadMime: dto.mimeType,
          recordingUploadExpiresAt: expiresAt,
        },
      });
      if (!reserved.count) throw new ConflictException('A recording upload is already reserved');
      await this.jobs.enqueue(tx, {
        tenantId: tenant.tenantId,
        kind: 'MEETING_RECORDING_EXPIRE',
        key: uploadId,
        payload: { meetingId: id },
        scheduledAt: new Date(expiresAt.getTime() + 60_000),
        timeoutMs: 40_000,
      });
    });
    return {
      uploadId,
      uploadUrl: ticket.url,
      requiredHeaders: { 'If-None-Match': '*', 'Content-Type': dto.mimeType },
      expiresInSeconds: ticket.expiresInSeconds,
    };
  }

  async confirmRecording(actor: ActorContext, tenant: TenantContext, id: string, uploadId: string) {
    const meeting = await this.recordingMeeting(actor, tenant, id, true);
    const reference = MANAGED_RECORDING_PREFIX + uploadId;
    if (meeting.recordingUrl === reference) {
      if (meeting.status === 'FAILED' && meeting.errorReason === 'RECONCILIATION_REQUIRED')
        throw new ConflictException('Recording processing requires operator reconciliation');
      if (meeting.status === 'FAILED')
        return this.queueRecording(actor, tenant, meeting, reference);
      return this.findById(actor, tenant, id);
    }
    if (
      meeting.recordingUploadId !== uploadId ||
      !meeting.recordingUploadExpiresAt ||
      meeting.recordingUploadExpiresAt <= new Date()
    )
      throw new ConflictException('Recording upload reservation expired or is unavailable');
    const key = buildMeetingRecordingKey(tenant.tenantId, id, uploadId);
    const { exists, sizeBytes, mimeType } = await this.storage.headObject(key);
    if (
      !exists ||
      sizeBytes !== meeting.recordingUploadSize ||
      mimeType !== meeting.recordingUploadMime
    )
      throw new BadRequestException(
        'Recording upload is incomplete or does not match the reservation',
      );
    return this.queueRecording(actor, tenant, meeting, reference, uploadId);
  }

  async expireRecording(job: JobClaim) {
    const { meetingId } = job.payload as { meetingId?: unknown };
    if (typeof meetingId !== 'string' || !isUUID(meetingId, '4') || !isUUID(job.key, '4'))
      throw new PermanentError('Recording upload cleanup target is invalid');
    const reference = MANAGED_RECORDING_PREFIX + job.key;
    const expired = await this.jobs.fenced(job, async (tx) => {
      await tx.meeting.updateMany({
        where: {
          id: meetingId,
          tenantId: job.tenantId,
          recordingUploadId: job.key,
          recordingUploadExpiresAt: { lte: new Date() },
        },
        data: {
          recordingUploadId: null,
          recordingUploadSize: null,
          recordingUploadMime: null,
          recordingUploadExpiresAt: null,
        },
      });
      const meeting = await tx.meeting.findFirst({
        where: { id: meetingId, tenantId: job.tenantId },
        select: { recordingUrl: true, recordingUploadId: true },
      });
      return meeting?.recordingUrl !== reference && meeting?.recordingUploadId !== job.key;
    });
    if (expired === undefined) return;
    if (expired)
      await this.storage.deleteObject(buildMeetingRecordingKey(job.tenantId, meetingId, job.key));
    return this.jobs.complete(job, async () => ({ expired }));
  }

  async getPlaybackUrl(actor: ActorContext, tenant: TenantContext, id: string) {
    const meeting = await this.recordingMeeting(actor, tenant, id, false);
    if (!meeting.recordingVerifiedAt || !meeting.recordingUrl?.startsWith(MANAGED_RECORDING_PREFIX))
      throw new NotFoundException('Uploaded recording unavailable');
    const key = buildMeetingRecordingKey(
      tenant.tenantId,
      id,
      meeting.recordingUrl.slice(MANAGED_RECORDING_PREFIX.length),
    );
    const { url, expiresInSeconds } = await this.storage.generateDownloadUrl(key, 300);
    return { url, expiresInSeconds };
  }

  private async queueRecording(
    actor: ActorContext,
    tenant: TenantContext,
    meeting: Meeting,
    recordingUrl: string,
    uploadId?: string,
  ): Promise<MeetingResponse> {
    const id = meeting.id;
    if (
      meeting.errorReason === 'RECONCILIATION_REQUIRED' ||
      meeting.transcriptId ||
      meeting.status === 'PROCESSING' ||
      meeting.status === 'CANCELLED'
    )
      throw new ConflictException('This meeting cannot accept another recording');
    const eventId = randomUUID();
    const payload: MeetingRecordingUploadedPayload = {
      meetingId: meeting.id,
      tenantId: tenant.tenantId,
      projectId: meeting.projectId,
      recordingUrl,
      uploadedBy: actor.userId,
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      if (meeting.projectId)
        await this.projectAuth.assertProjectAccess(
          actor,
          tenant,
          meeting.projectId,
          ['OWNER', 'EDITOR'],
          {},
          tx,
        );
      const changed = await tx.meeting.updateMany({
        where: {
          id,
          tenantId: tenant.tenantId,
          deletedAt: null,
          transcriptId: null,
          status: meeting.status,
          recordingEventId: meeting.recordingEventId,
          ...(uploadId
            ? { recordingUploadId: uploadId, recordingUploadExpiresAt: { gt: new Date() } }
            : {}),
        },
        data: {
          recordingUrl,
          recordingEventId: eventId,
          ...(meeting.recordingUrl !== recordingUrl ? { recordingVerifiedAt: null } : {}),
          status: 'PROCESSING',
          errorReason: null,
          ...(uploadId
            ? {
                recordingUploadId: null,
                recordingUploadSize: null,
                recordingUploadMime: null,
                recordingUploadExpiresAt: null,
              }
            : {}),
        },
      });
      if (!changed.count) throw new ConflictException('The meeting or upload reservation changed');
      const m = await tx.meeting.findUniqueOrThrow({
        where: { id },
        include: {
          transcript: {
            include: {
              segments: {
                orderBy: { segmentIndex: 'asc' },
              },
            },
          },
          decisions: true,
          actionItems: true,
          risks: true,
        },
      });

      // 2. Transactional outbox event
      await tx.outboxEvent.create({
        data: {
          eventId,
          tenantId: tenant.tenantId,
          eventType: MEETING_RECORDING_UPLOADED_EVENT,
          version: 1,
          aggregateType: 'MEETING',
          aggregateId: meeting.id,
          payload: { ...payload },
          occurredAt: new Date(),
        },
      });

      // 3. Activity record
      await tx.activity.create({
        data: {
          tenantId: tenant.tenantId,
          actorType: 'USER',
          actorId: actor.userId,
          action: 'meeting.recording_uploaded',
          entityType: 'MEETING',
          entityId: meeting.id,
          metadata: {},
        },
      });

      return m;
    });

    this.logger.log(
      `Recording attached to meeting ${id}; outbox event ${eventId} enqueued for async processing`,
      MeetingsService.name,
    );

    const oldReference = meeting.recordingUrl;
    if (
      oldReference &&
      oldReference !== recordingUrl &&
      oldReference.startsWith(MANAGED_RECORDING_PREFIX)
    ) {
      const key = buildMeetingRecordingKey(
        tenant.tenantId,
        id,
        oldReference.slice(MANAGED_RECORDING_PREFIX.length),
      );
      await this.storage
        .deleteObject(key)
        .catch(() =>
          this.logger.warn('Old meeting recording cleanup failed', MeetingsService.name),
        );
    }
    return this.mapToResponse(updated);
  }

  /**
   * Action items -> tasks conversion.
   * Links meeting action item -> task (via task_id and ActionItemStatus.CONVERTED).
   */
  async convertActionItemToTask(
    actor: ActorContext,
    tenant: TenantContext,
    meetingId: string,
    actionItemId: string,
    dto: ConvertActionItemDto,
  ): Promise<{ actionItem: unknown; task: unknown }> {
    const meeting = await this.prisma.meeting.findFirst({
      where: { id: meetingId, tenantId: tenant.tenantId, deletedAt: null },
    });
    if (!meeting) {
      throw new NotFoundException(`Meeting ${meetingId} not found`);
    }

    if (meeting.projectId)
      await this.projectAuth.assertProjectAccess(actor, tenant, meeting.projectId, [
        'OWNER',
        'EDITOR',
      ]);

    const actionItem = await this.prisma.meetingActionItem.findFirst({
      where: { id: actionItemId, meetingId, tenantId: tenant.tenantId },
      include: { task: true },
    });
    if (!actionItem) {
      throw new NotFoundException(`Action item ${actionItemId} not found for meeting ${meetingId}`);
    }

    if (actionItem.status === 'CONVERTED' && actionItem.taskId) {
      throw new ConflictException(
        `Action item ${actionItemId} has already been converted to task ${actionItem.taskId}`,
      );
    }

    // Determine target project
    const targetProjectId = dto.projectId || meeting.projectId;
    if (!targetProjectId) {
      throw new BadRequestException(
        'Cannot convert action item to task without a target projectId (meeting has no default project and none was provided)',
      );
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, targetProjectId, ['OWNER', 'EDITOR']);

    const result = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.meetingActionItem.updateMany({
        where: {
          id: actionItemId,
          meetingId,
          tenantId: tenant.tenantId,
          status: 'PENDING',
          taskId: null,
        },
        data: { status: 'CONVERTED' },
      });
      if (!claimed.count) throw new ConflictException('Action item is no longer pending');

      // 1. Create the Task
      const task = await tx.task.create({
        data: {
          tenantId: tenant.tenantId,
          projectId: targetProjectId,
          title: actionItem.title,
          description: actionItem.description ?? `Extracted from meeting: ${meeting.title}`,
          status: 'TODO',
          priority: dto.priority || 'MEDIUM',
          dueDate: actionItem.deadline,
          createdBy: actor.userId,
        },
      });

      // 2. Update the Action Item with task link
      const updatedActionItem = await tx.meetingActionItem.update({
        where: { id: actionItemId },
        data: {
          taskId: task.id,
          status: 'CONVERTED',
        },
      });

      // 3. Insert Outbox Event: task.created
      const taskEventId = randomUUID();
      const taskPayload: TaskCreatedPayload = {
        taskId: task.id,
        projectId: task.projectId,
        tenantId: tenant.tenantId,
        title: task.title,
        status: task.status,
        createdBy: actor.userId,
      };

      await tx.outboxEvent.create({
        data: {
          eventId: taskEventId,
          tenantId: tenant.tenantId,
          eventType: TASK_CREATED_EVENT,
          version: 1,
          aggregateType: 'TASK',
          aggregateId: task.id,
          payload: { ...taskPayload },
          occurredAt: new Date(),
        },
      });

      // 4. Insert Outbox Event: meeting.action_item.converted
      const convertedEventId = randomUUID();
      const convertedPayload: MeetingActionItemConvertedPayload = {
        meetingId,
        actionItemId,
        taskId: task.id,
        tenantId: tenant.tenantId,
        projectId: targetProjectId,
        convertedBy: actor.userId,
      };

      await tx.outboxEvent.create({
        data: {
          eventId: convertedEventId,
          tenantId: tenant.tenantId,
          eventType: MEETING_ACTION_ITEM_CONVERTED_EVENT,
          version: 1,
          aggregateType: 'MEETING',
          aggregateId: meetingId,
          payload: { ...convertedPayload },
          occurredAt: new Date(),
        },
      });

      // 5. Record Activity
      await tx.activity.create({
        data: {
          tenantId: tenant.tenantId,
          actorType: 'USER',
          actorId: actor.userId,
          action: 'meeting.action_item_converted',
          entityType: 'TASK',
          entityId: task.id,
          metadata: {
            meetingId,
            actionItemId,
            taskTitle: task.title,
          },
        },
      });

      return { actionItem: updatedActionItem, task };
    });

    this.logger.log(
      `Converted meeting action item ${actionItemId} into task ${result.task.id}`,
      MeetingsService.name,
    );

    return result;
  }

  private mapToResponse(meeting: MeetingWithRelations): MeetingResponse {
    return {
      id: meeting.id,
      tenantId: meeting.tenantId,
      projectId: meeting.projectId ?? null,
      title: meeting.title,
      description: meeting.description ?? null,
      scheduledAt: meeting.scheduledAt ? meeting.scheduledAt.toISOString() : null,
      durationSeconds: meeting.durationSeconds ?? null,
      status: meeting.status,
      recordingUrl: meeting.recordingUrl?.startsWith(MANAGED_RECORDING_PREFIX)
        ? null
        : meeting.recordingUrl,
      hasManagedRecording: Boolean(
        meeting.recordingVerifiedAt && meeting.recordingUrl?.startsWith(MANAGED_RECORDING_PREFIX),
      ),
      recordingUploadId: meeting.recordingUrl?.startsWith(MANAGED_RECORDING_PREFIX)
        ? meeting.recordingUrl.slice(MANAGED_RECORDING_PREFIX.length)
        : null,
      summary: meeting.summary,
      transcriptId: meeting.transcriptId ?? null,
      errorReason: meeting.errorReason ?? null,
      createdBy: meeting.createdBy,
      createdAt: meeting.createdAt.toISOString(),
      updatedAt: meeting.updatedAt.toISOString(),
      transcript: meeting.transcript
        ? {
            id: meeting.transcript.id,
            rawText: meeting.transcript.rawText ?? null,
            language: meeting.transcript.language ?? null,
            durationSeconds: meeting.transcript.durationSeconds ?? null,
            wordCount: meeting.transcript.wordCount ?? null,
            status: meeting.transcript.status,
            segments: (meeting.transcript.segments || []).map((seg: TranscriptSegment) => ({
              id: seg.id,
              segmentIndex: seg.segmentIndex,
              speaker: seg.speaker ?? null,
              startTime: seg.startTime,
              endTime: seg.endTime,
              text: seg.text,
              confidence: seg.confidence ?? null,
              createdAt: seg.createdAt.toISOString(),
            })),
            createdAt: meeting.transcript.createdAt.toISOString(),
            updatedAt: meeting.transcript.updatedAt.toISOString(),
          }
        : null,
      decisions: (meeting.decisions || []).map((dec: MeetingDecision) => ({
        id: dec.id,
        title: dec.title,
        description: dec.description ?? null,
        context: dec.context ?? null,
        confidence: dec.confidence ?? null,
        createdAt: dec.createdAt.toISOString(),
      })),
      actionItems: (meeting.actionItems || []).map((act: MeetingActionItem) => ({
        id: act.id,
        title: act.title,
        description: act.description ?? null,
        ownerName: act.ownerName ?? null,
        ownerId: act.ownerId ?? null,
        deadline: act.deadline ? act.deadline.toISOString() : null,
        status: act.status,
        taskId: act.taskId ?? null,
        createdAt: act.createdAt.toISOString(),
      })),
      risks: (meeting.risks || []).map((risk: MeetingRisk) => ({
        id: risk.id,
        title: risk.title,
        description: risk.description ?? null,
        severity: risk.severity,
        mitigation: risk.mitigation ?? null,
        createdAt: risk.createdAt.toISOString(),
      })),
    };
  }
}
