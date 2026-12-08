import { APP_ENV_TOKEN, isRecordingReferenceAllowed, type AppEnv } from '@nexora/config';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  EVENT_BUS_TOKEN,
  type EventBus,
  type EventSubscriptionHandle,
  IdempotencyService,
} from '@nexora/events';
import {
  DOMAIN_TOPICS,
  MEETING_RECORDING_UPLOADED_EVENT,
  MEETING_PROCESSED_EVENT,
  MEETING_FAILED_EVENT,
  type EventEnvelope,
  type MeetingRecordingUploadedPayload,
  type MeetingProcessedPayload,
  type MeetingFailedPayload,
  type MeetingIntelligenceExtraction,
  MeetingIntelligenceExtractionSchema,
} from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import { EntitlementService, PrismaService } from '@nexora/database';
import {
  TRANSCRIPTION_PROVIDER_TOKEN,
  type TranscriptionProvider,
  MEETING_INTELLIGENCE_PROVIDER_TOKEN,
  type MeetingIntelligenceProvider,
} from '@nexora/intelligence';

@Injectable()
export class MeetingEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private subscriptionHandle: EventSubscriptionHandle | null = null;
  readonly consumerGroup = 'nexora-worker-meetings';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    @Inject(TRANSCRIPTION_PROVIDER_TOKEN)
    private readonly transcriptionProvider: TranscriptionProvider,
    @Inject(MEETING_INTELLIGENCE_PROVIDER_TOKEN)
    private readonly intelligenceProvider: MeetingIntelligenceProvider,
    private readonly logger: StructuredLoggerService,
    private readonly entitlements: EntitlementService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscriptionHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.MEETING_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleMeetingEvent(envelope);
      },
    );
    this.logger.log(
      `MeetingEventsConsumer subscribed to ${DOMAIN_TOPICS.MEETING_EVENTS}`,
      MeetingEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriptionHandle) {
      await this.subscriptionHandle.stop();
      this.subscriptionHandle = null;
    }
  }

  async handleMeetingEvent(envelope: EventEnvelope): Promise<void> {
    const { eventId, eventType, tenantId } = envelope;

    const result = await this.idempotency.executeIdempotent(
      eventId,
      this.consumerGroup,
      tenantId,
      async () => {
        this.logger.log(
          `Processing meeting event ${eventType} (eventId: ${eventId}, aggregateId: ${envelope.aggregateId})`,
          MeetingEventsConsumer.name,
        );

        switch (eventType) {
          case MEETING_RECORDING_UPLOADED_EVENT: {
            const payload = envelope.payload as MeetingRecordingUploadedPayload;
            await this.processMeetingRecordingUploaded(payload, envelope);
            break;
          }
          default:
            this.logger.debug(
              `Unhandled meeting event type: ${eventType}`,
              MeetingEventsConsumer.name,
            );
        }
      },
    );

    if (!result.executed) {
      this.logger.debug(
        `Duplicate meeting event ${eventId} skipped for group ${this.consumerGroup}`,
        MeetingEventsConsumer.name,
      );
    }
  }

  private async processMeetingRecordingUploaded(
    payload: MeetingRecordingUploadedPayload,
    envelope: EventEnvelope,
  ): Promise<void> {
    const { meetingId, tenantId, recordingUrl, projectId } = payload;

    if (tenantId !== envelope.tenantId || meetingId !== envelope.aggregateId)
      throw new Error('Meeting event identity mismatch');

    // 1. Fetch meeting & transition to PROCESSING
    const meeting = await this.prisma.meeting.findFirst({
      where: { id: meetingId, tenantId, deletedAt: null },
    });

    if (!meeting) {
      this.logger.warn(
        `Meeting ${meetingId} not found in tenant ${tenantId}; aborting pipeline`,
        MeetingEventsConsumer.name,
      );
      return;
    }

    if (meeting.recordingUrl !== recordingUrl || meeting.projectId !== payload.projectId) return;
    try {
      if (
        !isRecordingReferenceAllowed(
          recordingUrl,
          this.env.RECORDING_ORIGINS,
          ['development', 'test'].includes(this.env.NODE_ENV),
        )
      )
        throw new Error('RECORDING_ORIGIN_UNAVAILABLE');
      await this.entitlements.requireFeature(tenantId, 'AI');
      // 2. Asynchronous Transcription
      this.logger.log(
        `Running transcription for meeting ${meetingId} via ${this.transcriptionProvider.providerName}`,
        MeetingEventsConsumer.name,
      );

      const transcription = await this.transcriptionProvider.transcribe(recordingUrl, {
        timeoutMs: 15000,
        diarization: true,
      });

      // 4. Meeting Intelligence AI Extraction
      this.logger.log(
        `Extracting meeting intelligence via ${this.intelligenceProvider.providerName}`,
        MeetingEventsConsumer.name,
      );

      let intelligence: MeetingIntelligenceExtraction;
      try {
        const rawIntelligence = await this.intelligenceProvider.extractIntelligence(
          transcription.rawText,
          { timeoutMs: 15000 },
        );
        // Validate structured output before persistence
        intelligence = MeetingIntelligenceExtractionSchema.parse(rawIntelligence);
      } catch (aiError) {
        throw new Error(
          `AI Meeting Intelligence extraction failed: ${aiError instanceof Error ? aiError.message : String(aiError)}`,
        );
      }

      // 5. Persist Intelligence Entities (Decisions, Action Items, Risks) & Mark PROCESSED
      await this.prisma.$transaction(async (tx) => {
        const claim = await tx.processedEvent.createMany({
          data: [{ eventId: envelope.eventId, consumerGroup: this.consumerGroup, tenantId }],
          skipDuplicates: true,
        });
        if (!claim.count) return;
        const current = await tx.meeting.updateMany({
          where: { id: meetingId, tenantId, deletedAt: null, recordingUrl },
          data: { status: 'PROCESSING' },
        });
        if (!current.count) return;
        const transcript = await tx.transcript.create({
          data: {
            tenantId,
            meetingId,
            provider: this.transcriptionProvider.providerName,
            rawText: transcription.rawText,
            language: transcription.language,
            durationSeconds: transcription.durationSeconds,
            wordCount: transcription.wordCount,
            status: 'COMPLETED',
          },
        });

        if (transcription.segments.length > 0) {
          await tx.transcriptSegment.createMany({
            data: transcription.segments.map((seg) => ({
              tenantId,
              transcriptId: transcript.id,
              segmentIndex: seg.segmentIndex,
              speaker: seg.speaker ?? null,
              startTime: seg.startTime,
              endTime: seg.endTime,
              text: seg.text,
              confidence: seg.confidence ?? null,
            })),
          });
        }

        await tx.meeting.update({
          where: { id: meetingId },
          data: {
            transcriptId: transcript.id,
            durationSeconds: transcription.durationSeconds,
          },
        });

        // Persist Decisions
        if (intelligence.decisions.length > 0) {
          await tx.meetingDecision.createMany({
            data: intelligence.decisions.map((dec) => ({
              tenantId,
              meetingId,
              title: dec.title,
              description: dec.description || null,
              context: dec.context || null,
              confidence: dec.confidence ?? null,
            })),
          });
        }

        // Persist Action Items
        if (intelligence.actionItems.length > 0) {
          await tx.meetingActionItem.createMany({
            data: intelligence.actionItems.map((act) => ({
              tenantId,
              meetingId,
              title: act.title,
              description: act.description || null,
              ownerName: act.ownerName || null,
              deadline: act.deadline ? new Date(act.deadline) : null,
              status: 'PENDING',
            })),
          });
        }

        // Persist Risks
        if (intelligence.risks.length > 0) {
          await tx.meetingRisk.createMany({
            data: intelligence.risks.map((risk) => ({
              tenantId,
              meetingId,
              title: risk.title,
              description: risk.description || null,
              severity: risk.severity,
              mitigation: risk.mitigation || null,
            })),
          });
        }

        // Update meeting to PROCESSED
        await tx.meeting.update({
          where: { id: meetingId },
          data: {
            status: 'PROCESSED',
            errorReason: null,
          },
        });

        // Insert Outbox Event: meeting.processed
        const outboxEventId = randomUUID();
        const processedPayload: MeetingProcessedPayload = {
          meetingId,
          tenantId,
          projectId: projectId ?? null,
          transcriptId: transcript.id,
          decisionsCount: intelligence.decisions.length,
          actionItemsCount: intelligence.actionItems.length,
          risksCount: intelligence.risks.length,
        };

        await tx.outboxEvent.create({
          data: {
            eventId: outboxEventId,
            tenantId,
            eventType: MEETING_PROCESSED_EVENT,
            version: 1,
            aggregateType: 'MEETING',
            aggregateId: meetingId,
            payload: { ...processedPayload },
            occurredAt: new Date(),
          },
        });

        // Record Activity
        await tx.activity.create({
          data: {
            tenantId,
            actorType: 'SYSTEM',
            actorId: meeting.createdBy,
            action: 'meeting.processed',
            entityType: 'MEETING',
            entityId: meetingId,
            metadata: {
              decisionsCount: intelligence.decisions.length,
              actionItemsCount: intelligence.actionItems.length,
              risksCount: intelligence.risks.length,
              correlationId: envelope.correlationId,
            },
          },
        });
      });

      this.logger.log(
        `Successfully processed meeting ${meetingId}: ${intelligence.decisions.length} decisions, ${intelligence.actionItems.length} action items, ${intelligence.risks.length} risks`,
        MeetingEventsConsumer.name,
      );
    } catch (pipelineError) {
      const errorMessage =
        pipelineError instanceof Error ? pipelineError.message : 'Unknown processing failure';

      this.logger.error(
        `Meeting processing pipeline failed for ${meetingId}: ${errorMessage}`,
        pipelineError instanceof Error ? pipelineError.stack : undefined,
        MeetingEventsConsumer.name,
      );

      // Handle Failure: update meeting status to FAILED and record errorReason
      await this.prisma.$transaction(async (tx) => {
        const failed = await tx.meeting.updateMany({
          where: {
            id: meetingId,
            tenantId,
            recordingUrl,
            deletedAt: null,
            status: { not: 'PROCESSED' },
          },
          data: { status: 'FAILED', errorReason: errorMessage },
        });
        if (!failed.count) return;
        // Outbox failure event
        const failureEventId = randomUUID();
        const failurePayload: MeetingFailedPayload = {
          meetingId,
          tenantId,
          errorReason: errorMessage,
        };

        await tx.outboxEvent.create({
          data: {
            eventId: failureEventId,
            tenantId,
            eventType: MEETING_FAILED_EVENT,
            version: 1,
            aggregateType: 'MEETING',
            aggregateId: meetingId,
            payload: { ...failurePayload },
            occurredAt: new Date(),
          },
        });
      });
    }
  }
}
