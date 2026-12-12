import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
process.env.JWT_SECRET = 'e2e-jwt-secret-at-least-32-characters-long';
process.env.JWT_ISSUER = 'nexora-api';
process.env.JWT_AUDIENCE = 'nexora-clients';
process.env.RATE_LIMIT_MAX = '1000';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, validateEnv, type AppEnv } from '@nexora/config';
import {
  buildMeetingRecordingKey,
  MemoryStorageService,
  STORAGE_SERVICE_TOKEN,
} from '@nexora/storage';
import { BackgroundJobsService, PrismaService } from '@nexora/database';
import {
  MEETING_RECORDING_UPLOADED_EVENT,
  type EventEnvelope,
  type MeetingRecordingUploadedPayload,
  type MeetingResponse,
} from '@nexora/contracts';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { WorkerModule } from '../../apps/worker/src/worker.module';
import { MeetingEventsConsumer } from '../../apps/worker/src/consumers/meeting-events.consumer';

describe('Phase 8: Meetings, Asynchronous Transcription & Structured Intelligence Pipeline (E2E)', () => {
  let apiModule: TestingModule;
  let workerModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let meetingConsumer: MeetingEventsConsumer;
  const storage = new MemoryStorageService();

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p8-ownera.${runId}@nexora.dev`;
  const viewerAEmail = `p8-viewera.${runId}@nexora.dev`;
  const ownerBEmail = `p8-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let viewerAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let projectAId = '';

  beforeAll(async () => {
    // 1. Initialize API Module
    apiModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(STORAGE_SERVICE_TOKEN)
      .useValue(storage)
      .compile();

    apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiModule.get(PrismaService);

    // 2. Initialize Worker Module
    workerModule = await Test.createTestingModule({
      imports: [WorkerModule],
    })
      .overrideProvider(STORAGE_SERVICE_TOKEN)
      .useValue(storage)
      .compile();

    meetingConsumer = workerModule.get(MeetingEventsConsumer);

    // 3. Register Tenant A Owner
    const regA = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Owner Tenant A',
        tenantName: `Phase 8 Tenant A ${runId}`,
      })
      .expect(201);
    ownerAToken = regA.body.accessToken;
    tenantAId = regA.body.activeTenant.id;

    // 4. Register Tenant B Owner
    const regB = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerBEmail,
        password: 'Password123!',
        name: 'Owner Tenant B',
        tenantName: `Phase 8 Tenant B ${runId}`,
      })
      .expect(201);
    ownerBToken = regB.body.accessToken;
    tenantBId = regB.body.activeTenant.id;
    expect(tenantBId).toBeDefined();

    // 5. Register Viewer in Tenant A
    const regViewer = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: viewerAEmail,
        password: 'Password123!',
        name: 'Viewer Tenant A',
        tenantName: `Phase 8 Viewer Tenant ${runId}`,
      })
      .expect(201);

    const viewerUserId = regViewer.body.user.id;

    // Add as VIEWER in Tenant A
    await prisma.membership.create({
      data: {
        userId: viewerUserId,
        tenantId: tenantAId,
        role: 'VIEWER',
      },
    });

    const switchRes = await request(apiApp.getHttpServer())
      .post('/v1/auth/switch-tenant')
      .set('Authorization', `Bearer ${regViewer.body.accessToken}`)
      .send({ tenantId: tenantAId })
      .expect(200);
    viewerAToken = switchRes.body.accessToken;

    // 6. Create Project in Tenant A
    const projRes = await request(apiApp.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        name: 'Sprint 8 Core Systems',
        description: 'Meetings and Intelligence Roadmap',
      })
      .expect(201);
    projectAId = projRes.body.id;
  }, 60000);

  afterAll(async () => {
    if (apiApp) {
      await apiApp.close();
    }
    if (workerModule) {
      await workerModule.close();
    }
  });

  describe('Meeting CRUD & Multi-tenant Authorization', () => {
    let testMeetingId = '';

    it('should create a meeting with SCHEDULED status', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/meetings')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          title: 'Sprint 8 Architecture Sync',
          description: 'Reviewing transcription and structured extraction',
          projectId: projectAId,
          scheduledAt: '2026-11-20T14:00:00.000Z',
          durationSeconds: 3600,
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.title).toBe('Sprint 8 Architecture Sync');
      expect(res.body.status).toBe('SCHEDULED');
      expect(res.body.tenantId).toBe(tenantAId);
      expect(res.body.projectId).toBe(projectAId);
      testMeetingId = res.body.id;
    });

    it('should list meetings filtered by tenant and project', async () => {
      const res = await request(apiApp.getHttpServer())
        .get(`/v1/meetings?projectId=${projectAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      expect(res.body.items).toBeDefined();
      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      const found = res.body.items.find((m: MeetingResponse) => m.id === testMeetingId);
      expect(found).toBeDefined();
    });

    it('should update meeting title and status', async () => {
      const res = await request(apiApp.getHttpServer())
        .patch(`/v1/meetings/${testMeetingId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          title: 'Updated Sprint 8 Sync Title',
          durationSeconds: 1800,
        })
        .expect(200);

      expect(res.body.title).toBe('Updated Sprint 8 Sync Title');
      expect(res.body.durationSeconds).toBe(1800);
    });

    it('should prevent Tenant B from reading or modifying Tenant A meeting', async () => {
      // Tenant B read attempt -> 404
      await request(apiApp.getHttpServer())
        .get(`/v1/meetings/${testMeetingId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(404);

      // Tenant B update attempt -> 404
      await request(apiApp.getHttpServer())
        .patch(`/v1/meetings/${testMeetingId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ title: 'Hacked Title' })
        .expect(404);
    });

    it('should prevent Viewer role from creating meetings', async () => {
      await request(apiApp.getHttpServer())
        .post('/v1/meetings')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .send({ title: 'Unauthorized Meeting' })
        .expect(403);
    });
  });

  describe('Asynchronous Recording Pipeline & Intelligence Extraction', () => {
    let meetingId = '';
    let uploadedEvent: EventEnvelope<MeetingRecordingUploadedPayload>;

    it('should attach recording URL without blocking HTTP request (202 Accepted) and write outbox event', async () => {
      // 1. Create fresh meeting
      const createRes = await request(apiApp.getHttpServer())
        .post('/v1/meetings')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          title: 'Sprint 8 Full Pipeline Run',
          projectId: projectAId,
        })
        .expect(201);
      meetingId = createRes.body.id;

      // 2. Attach recording URL
      const attachRes = await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${meetingId}/recording`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          recordingUrl: 'https://storage.nexora.dev/recordings/sprint8-planning.mp4',
        })
        .expect(202);

      expect(attachRes.body.id).toBe(meetingId);
      expect(attachRes.body.recordingUrl).toBe(
        'https://storage.nexora.dev/recordings/sprint8-planning.mp4',
      );

      // 3. Verify transactional outbox event
      const outbox = await prisma.outboxEvent.findFirst({
        where: {
          aggregateType: 'MEETING',
          aggregateId: meetingId,
          eventType: MEETING_RECORDING_UPLOADED_EVENT,
        },
      });

      expect(outbox).toBeDefined();
      expect(outbox?.tenantId).toBe(tenantAId);

      const payloadStr =
        typeof outbox!.payload === 'string' ? outbox!.payload : JSON.stringify(outbox!.payload);
      const payload = JSON.parse(payloadStr) as MeetingRecordingUploadedPayload;
      expect(payload.meetingId).toBe(meetingId);
      expect(payload.recordingUrl).toBe(
        'https://storage.nexora.dev/recordings/sprint8-planning.mp4',
      );

      uploadedEvent = {
        eventId: outbox!.eventId,
        eventType: outbox!.eventType,
        version: outbox!.version,
        tenantId: outbox!.tenantId,
        aggregateType: outbox!.aggregateType,
        aggregateId: outbox!.aggregateId,
        occurredAt: outbox!.occurredAt.toISOString(),
        payload,
      };
    });

    it('should consume outbox event asynchronously, generate transcript with speaker diarization, extract intelligence, and mark PROCESSED', async () => {
      // Worker consumer executes pipeline
      await meetingConsumer.handleMeetingEvent(uploadedEvent);

      // Verify Meeting State
      const meeting = await prisma.meeting.findUniqueOrThrow({
        where: { id: meetingId },
        include: {
          transcript: {
            include: { segments: { orderBy: { segmentIndex: 'asc' } } },
          },
          decisions: true,
          actionItems: true,
          risks: true,
        },
      });

      expect(meeting.status).toBe('PROCESSED');
      expect(meeting.errorReason).toBeNull();
      expect(meeting.transcriptId).toBeDefined();

      // Verify Transcript & Segments with speaker and timestamp info
      expect(meeting.transcript).toBeDefined();
      expect(meeting.transcript?.status).toBe('COMPLETED');
      expect(meeting.transcript?.segments.length).toBeGreaterThan(1);

      for (const seg of meeting.transcript!.segments) {
        expect(seg.speaker).toBeDefined();
        expect(seg.startTime).toBeGreaterThanOrEqual(0);
        expect(seg.endTime).toBeGreaterThan(seg.startTime);
        expect(seg.text.length).toBeGreaterThan(0);
      }

      // Verify Meeting Intelligence: Decisions
      expect(meeting.decisions.length).toBeGreaterThan(0);
      for (const dec of meeting.decisions) {
        expect(dec.title).toBeDefined();
        expect(dec.confidence).toBeGreaterThan(0);
      }

      // Verify Meeting Intelligence: Action Items
      expect(meeting.actionItems.length).toBeGreaterThan(0);
      for (const act of meeting.actionItems) {
        expect(act.title).toBeDefined();
        expect(act.ownerName).toBeDefined();
        expect(act.status).toBe('PENDING');
        expect(act.taskId).toBeNull();
      }

      // Verify Meeting Intelligence: Risks
      expect(meeting.risks.length).toBeGreaterThan(0);
      for (const risk of meeting.risks) {
        expect(risk.title).toBeDefined();
        expect(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).toContain(risk.severity);
        expect(risk.mitigation).toBeDefined();
      }

      // Verify API endpoint returns full intelligence payload
      const apiRes = await request(apiApp.getHttpServer())
        .get(`/v1/meetings/${meetingId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);

      expect(apiRes.body.transcript).toBeDefined();
      expect(apiRes.body.transcript.segments.length).toBe(meeting.transcript!.segments.length);
      expect(apiRes.body.decisions.length).toBe(meeting.decisions.length);
      expect(apiRes.body.actionItems.length).toBe(meeting.actionItems.length);
      expect(apiRes.body.risks.length).toBe(meeting.risks.length);
    });

    it('should be idempotent when duplicate event is received', async () => {
      const beforeCount = await prisma.transcriptSegment.count({
        where: { transcript: { meetingId } },
      });

      // Deliver same event again
      await meetingConsumer.handleMeetingEvent(uploadedEvent);

      const afterCount = await prisma.transcriptSegment.count({
        where: { transcript: { meetingId } },
      });

      // Segments count must not double
      expect(afterCount).toBe(beforeCount);
    });
  });

  it('verifies managed recording reservations, processes inspected audio, and scopes playback', async () => {
    const http = request(apiApp.getHttpServer());
    const meeting = (await http
      .post('/v1/meetings')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ title: 'Managed audio', projectId: projectAId })
      .expect(201)) as { body: MeetingResponse };
    const endpoint = `/v1/meetings/${meeting.body.id}/recording`;
    const wav = Buffer.from('RIFF\x24\x00\x00\x00WAVE', 'binary');
    await http
      .post(endpoint + '/upload-url')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ mimeType: 'audio/wav', sizeBytes: wav.length })
      .expect(404);
    const reserved = (await http
      .post(endpoint + '/upload-url')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ mimeType: 'audio/wav', sizeBytes: wav.length })
      .expect(201)) as { body: { uploadId: string } };
    const { uploadId } = reserved.body;
    const confirm = () =>
      http
        .post(endpoint + '/confirm')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ uploadId });
    await confirm().expect(400);
    await storage.putObject(
      buildMeetingRecordingKey(tenantAId, meeting.body.id, uploadId),
      wav,
      'audio/wav',
    );
    const accepted = (await confirm().expect(202)) as { body: MeetingResponse };
    expect(accepted.body).toMatchObject({
      status: 'PROCESSING',
      recordingUrl: null,
      hasManagedRecording: false,
    });
    await confirm().expect(202);
    await http
      .get(endpoint + '/playback-url')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(404);
    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: meeting.body.id, eventType: MEETING_RECORDING_UPLOADED_EVENT },
    });
    expect(events).toHaveLength(1);
    const [event] = events;
    await meetingConsumer.handleMeetingEvent({
      eventId: event!.eventId,
      eventType: event!.eventType,
      version: event!.version,
      aggregateId: event!.aggregateId,
      aggregateType: event!.aggregateType,
      tenantId: event!.tenantId,
      occurredAt: event!.occurredAt.toISOString(),
      payload: event!.payload,
    });
    const completed = (await http
      .get(`/v1/meetings/${meeting.body.id}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200)) as { body: MeetingResponse };
    expect(completed.body).toMatchObject({ status: 'PROCESSED', hasManagedRecording: true });
    expect(completed.body.summary).toBeTruthy();
    expect(completed.body.transcript?.segments?.length).toBeGreaterThan(1);
    await http
      .get(endpoint + '/playback-url')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    await http
      .get(endpoint + '/playback-url')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(404);
    await http
      .get(endpoint + '/playback-url')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .expect(403);
  });

  it('runs production recording through one durable metered job with a mocked provider transport', async () => {
    const http = request(apiApp.getHttpServer());
    const meeting = (await http
      .post('/v1/meetings')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ title: 'Paid pipeline fixture', projectId: projectAId })
      .expect(201)) as { body: MeetingResponse };
    const endpoint = `/v1/meetings/${meeting.body.id}/recording`;
    const wav = Buffer.alloc(16044);
    wav.write('RIFF');
    wav.writeUInt32LE(16036, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(16000, 40);
    const ticket = (await http
      .post(endpoint + '/upload-url')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ mimeType: 'audio/wav', sizeBytes: wav.length })
      .expect(201)) as { body: { uploadId: string } };
    await storage.putObject(
      buildMeetingRecordingKey(tenantAId, meeting.body.id, ticket.body.uploadId),
      wav,
      'audio/wav',
    );
    await http
      .post(endpoint + '/confirm')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ uploadId: ticket.body.uploadId })
      .expect(202);
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { aggregateId: meeting.body.id, eventType: MEETING_RECORDING_UPLOADED_EVENT },
    });
    const envelope = {
      ...event,
      occurredAt: event.occurredAt.toISOString(),
      correlationId: event.correlationId ?? undefined,
      causationId: event.causationId ?? undefined,
    };
    const model = 'gpt-4o-mini';
    const rate = { input: 1, output: 1 };
    const paid = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(APP_ENV_TOKEN)
      .useValue(
        validateEnv({
          ...process.env,
          MEETING_AI_PROVIDER: 'openai',
          LLM_API_KEY: 'fixture',
          LLM_MODEL: model,
          AI_MODEL_RATES: { 'openai/whisper-1': rate, [`openai/${model}`]: rate },
        }),
      )
      .overrideProvider(STORAGE_SERVICE_TOKEN)
      .useValue(storage)
      .compile();
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            text: 'Ship the checklist.',
            language: 'english',
            duration: 1,
            segments: [{ start: 0, end: 1, text: 'Ship the checklist.' }],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ summary: 'Ship the checklist.' }) } }],
            usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
          }),
        ),
      );
    try {
      const consumer = paid.get(MeetingEventsConsumer);
      await Promise.all([
        consumer.handleMeetingEvent(envelope),
        consumer.handleMeetingEvent(envelope),
      ]);
      const jobs = paid.get(BackgroundJobsService);
      const job = await jobs.claim(['MEETING_RECORDING_PROCESS']);
      expect(job?.key).toBe(event.eventId);
      await consumer.processJob(job!);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const saved = await prisma.meeting.findUniqueOrThrow({ where: { id: meeting.body.id } });
      expect(saved).toMatchObject({ status: 'PROCESSED', summary: 'Ship the checklist.' });
      expect(
        await prisma.aiUsageRecord.count({ where: { tenantId: tenantAId, requestId: job?.id } }),
      ).toBe(2);
    } finally {
      fetchMock.mockRestore();
      await paid.close();
    }
  });

  describe('Action Item -> Task Conversion', () => {
    let meetingId = '';
    let actionItemId = '';

    beforeAll(async () => {
      // Create and process meeting
      const createRes = await request(apiApp.getHttpServer())
        .post('/v1/meetings')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          title: 'Action Item Conversion Meeting',
          projectId: projectAId,
        })
        .expect(201);
      meetingId = createRes.body.id;

      await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${meetingId}/recording`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          recordingUrl: 'https://storage.nexora.dev/recordings/actions-test.mp4',
        })
        .expect(202);

      const outbox = await prisma.outboxEvent.findFirstOrThrow({
        where: {
          aggregateType: 'MEETING',
          aggregateId: meetingId,
          eventType: MEETING_RECORDING_UPLOADED_EVENT,
        },
      });

      const payload =
        typeof outbox.payload === 'string' ? JSON.parse(outbox.payload) : outbox.payload;
      await meetingConsumer.handleMeetingEvent({
        eventId: outbox.eventId,
        eventType: outbox.eventType,
        version: outbox.version,
        tenantId: outbox.tenantId,
        aggregateType: outbox.aggregateType,
        aggregateId: outbox.aggregateId,
        occurredAt: outbox.occurredAt.toISOString(),
        payload,
      });

      const meeting = await prisma.meeting.findUniqueOrThrow({
        where: { id: meetingId },
        include: { actionItems: true },
      });
      expect(meeting.actionItems.length).toBeGreaterThan(0);
      actionItemId = meeting.actionItems[0]!.id;
    });

    it('should convert meeting action item into a project task and link task_id', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${meetingId}/action-items/${actionItemId}/convert-to-task`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          priority: 'HIGH',
        })
        .expect(201);

      expect(res.body.task).toBeDefined();
      expect(res.body.task.id).toBeDefined();
      expect(res.body.task.projectId).toBe(projectAId);
      expect(res.body.task.priority).toBe('HIGH');
      expect(res.body.task.status).toBe('TODO');

      expect(res.body.actionItem).toBeDefined();
      expect(res.body.actionItem.status).toBe('CONVERTED');
      expect(res.body.actionItem.taskId).toBe(res.body.task.id);

      // Verify Database state
      const dbActionItem = await prisma.meetingActionItem.findUniqueOrThrow({
        where: { id: actionItemId },
      });
      expect(dbActionItem.status).toBe('CONVERTED');
      expect(dbActionItem.taskId).toBe(res.body.task.id);

      const dbTask = await prisma.task.findUniqueOrThrow({
        where: { id: res.body.task.id },
      });
      expect(dbTask.title).toBe(dbActionItem.title);
      expect(dbTask.projectId).toBe(projectAId);

      // Verify Outbox events produced: task.created and meeting.action_item.converted
      const outboxEvents = await prisma.outboxEvent.findMany({
        where: {
          tenantId: tenantAId,
          aggregateId: { in: [meetingId, dbTask.id] },
        },
      });
      const hasTaskCreated = outboxEvents.some((e) => e.eventType === 'task.created');
      const hasItemConverted = outboxEvents.some(
        (e) => e.eventType === 'meeting.action_item.converted',
      );
      expect(hasTaskCreated).toBe(true);
      expect(hasItemConverted).toBe(true);
    });

    it('should reject converting an already converted action item (409 Conflict)', async () => {
      await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${meetingId}/action-items/${actionItemId}/convert-to-task`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ priority: 'LOW' })
        .expect(409);
    });

    it('should prevent Tenant B from converting Tenant A action item', async () => {
      await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${meetingId}/action-items/${actionItemId}/convert-to-task`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ priority: 'LOW' })
        .expect(404);
    });
  });

  describe('Failure Handling: Timeout, Provider Outage & Malformed AI Output', () => {
    it('should handle transcription provider timeout and set meeting status to FAILED', async () => {
      const createRes = await request(apiApp.getHttpServer())
        .post('/v1/meetings')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ title: 'Timeout Failure Meeting', projectId: projectAId })
        .expect(201);
      const failMeetingId = createRes.body.id;

      await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${failMeetingId}/recording`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ recordingUrl: 's3://bucket/simulate-timeout-test.mp4' })
        .expect(202);

      const outbox = await prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: failMeetingId, eventType: MEETING_RECORDING_UPLOADED_EVENT },
      });

      const payload =
        typeof outbox.payload === 'string' ? JSON.parse(outbox.payload) : outbox.payload;
      await meetingConsumer.handleMeetingEvent({
        eventId: outbox.eventId,
        eventType: outbox.eventType,
        version: outbox.version,
        tenantId: outbox.tenantId,
        aggregateType: outbox.aggregateType,
        aggregateId: outbox.aggregateId,
        occurredAt: outbox.occurredAt.toISOString(),
        payload,
      });

      const meeting = await prisma.meeting.findUniqueOrThrow({
        where: { id: failMeetingId },
      });

      expect(meeting.status).toBe('FAILED');
      expect(meeting.errorReason).toMatch(/timed out/i);
    });

    it('should handle transcription provider outage and set meeting status to FAILED', async () => {
      const createRes = await request(apiApp.getHttpServer())
        .post('/v1/meetings')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ title: 'Provider Outage Meeting', projectId: projectAId })
        .expect(201);
      const failMeetingId = createRes.body.id;

      await request(apiApp.getHttpServer())
        .post(`/v1/meetings/${failMeetingId}/recording`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ recordingUrl: 's3://bucket/simulate-failure-test.mp4' })
        .expect(202);

      const outbox = await prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: failMeetingId, eventType: MEETING_RECORDING_UPLOADED_EVENT },
      });

      const payload =
        typeof outbox.payload === 'string' ? JSON.parse(outbox.payload) : outbox.payload;
      await meetingConsumer.handleMeetingEvent({
        eventId: outbox.eventId,
        eventType: outbox.eventType,
        version: outbox.version,
        tenantId: outbox.tenantId,
        aggregateType: outbox.aggregateType,
        aggregateId: outbox.aggregateId,
        occurredAt: outbox.occurredAt.toISOString(),
        payload,
      });

      const meeting = await prisma.meeting.findUniqueOrThrow({
        where: { id: failMeetingId },
      });

      expect(meeting.status).toBe('FAILED');
      expect(meeting.errorReason).toMatch(/remote service unavailable/i);
    });
  });
});
