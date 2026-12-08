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
process.env.STORAGE_DRIVER = 'memory';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import { STORAGE_SERVICE_TOKEN, type StorageService } from '@nexora/storage';
import {
  DOCUMENT_UPLOADED_EVENT,
  type DocumentUploadedPayload,
  type EventEnvelope,
} from '@nexora/contracts';
import request from 'supertest';
import { TokenService } from '@nexora/auth';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { WorkerModule } from '../../apps/worker/src/worker.module';
import { DocumentEventsConsumer } from '../../apps/worker/src/consumers/document-events.consumer';

describe('Phase 6: Object Storage, Secure Uploads, Document Ingestion & Embeddings Foundation (E2E)', () => {
  let apiModule: TestingModule;
  let workerModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let storage: StorageService;
  let documentConsumer: DocumentEventsConsumer;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p6-ownera.${runId}@nexora.dev`;
  const viewerAEmail = `p6-viewera.${runId}@nexora.dev`;
  const ownerBEmail = `p6-ownerb.${runId}@nexora.dev`;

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
    }).compile();

    apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiModule.get(PrismaService);
    storage = apiModule.get<StorageService>(STORAGE_SERVICE_TOKEN);

    // 2. Initialize Worker Module with shared storage instance
    workerModule = await Test.createTestingModule({
      imports: [WorkerModule],
    })
      .overrideProvider(STORAGE_SERVICE_TOKEN)
      .useValue(storage)
      .compile();

    documentConsumer = workerModule.get(DocumentEventsConsumer);

    // 3. Register Tenant A Owner
    const regA = await request(apiApp.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: ownerAEmail,
        password: 'Password123!',
        name: 'Owner Tenant A',
        tenantName: `Phase 6 Tenant A ${runId}`,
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
        tenantName: `Phase 6 Tenant B ${runId}`,
      })
      .expect(201);
    ownerBToken = regB.body.accessToken;
    tenantBId = regB.body.activeTenant.id;

    // 5. Create Project in Tenant A
    const projRes = await request(apiApp.getHttpServer())
      .post('/v1/projects')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('x-tenant-id', tenantAId)
      .send({
        name: 'AI Knowledge Base',
        description: 'Project documents and documentation for Phase 6',
      })
      .expect(201);
    projectAId = projRes.body.id;

    // 6. Create Viewer user in Tenant A (low privilege)
    const viewerUser = await prisma.user.create({
      data: {
        email: viewerAEmail,
        name: 'Viewer A',
        passwordHash: 'dummy',
      },
    });

    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        userId: viewerUser.id,
        role: 'VIEWER',
      },
    });

    // Create a project member entry for Viewer as VIEWER
    await prisma.projectMember.create({
      data: {
        projectId: projectAId,
        userId: viewerUser.id,
        role: 'VIEWER',
      },
    });

    const tokenService = apiModule.get(TokenService);
    viewerAToken = tokenService.signAccessToken({
      userId: viewerUser.id,
      email: viewerUser.email,
      tenantId: tenantAId,
    });
  });

  afterAll(async () => {
    if (documentConsumer) await documentConsumer.onModuleDestroy();
    if (apiApp) await apiApp.close();
    if (workerModule) await workerModule.close();
  });

  describe('1. Upload Authorization & Presigned URL Generation', () => {
    it('rejects unauthenticated requests with 401', async () => {
      await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .send({
          projectId: projectAId,
          name: 'architecture.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
        })
        .expect(401);
    });

    it('rejects requests from users without document.upload permission with 403', async () => {
      await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'architecture.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
        })
        .expect(403);
    });

    it('rejects invalid or unsupported MIME types with 400', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'malware.exe',
          mimeType: 'application/x-msdownload',
          sizeBytes: 1024,
        })
        .expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toBeDefined();
    });

    it('rejects oversized files exceeding 50MB with 400', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'giant_video.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 60 * 1024 * 1024, // 60MB
        })
        .expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(JSON.stringify(res.body.error.details)).toContain('File size must not exceed 50MB');
    });

    it('generates a presigned upload URL and creates document in UPLOADING status', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'system_design.md',
          mimeType: 'text/markdown',
          sizeBytes: 4096,
        })
        .expect(201);

      expect(res.body.documentId).toBeDefined();
      expect(res.body.uploadUrl).toBeDefined();
      expect(res.body.storageKey).toContain(tenantAId);
      expect(res.body.storageKey).toContain(projectAId);
      expect(res.body.expiresInSeconds).toBe(900);

      // Verify database record
      const doc = await prisma.document.findUnique({
        where: { id: res.body.documentId },
      });
      expect(doc).toBeDefined();
      expect(doc?.status).toBe('UPLOADING');
      expect(doc?.mimeType).toBe('text/markdown');
    });
  });

  describe('2. Cross-Tenant Security & Tenant Isolation', () => {
    let tenantADocId = '';
    let _tenantAStorageKey = '';

    beforeAll(async () => {
      const uploadRes = await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'tenantA_secret.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
        })
        .expect(201);

      tenantADocId = uploadRes.body.documentId;
      _tenantAStorageKey = uploadRes.body.storageKey;
    });

    it('denies Tenant B from confirming Tenant A document', async () => {
      await request(apiApp.getHttpServer())
        .post(`/v1/documents/${tenantADocId}/confirm`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(403);
    });

    it('denies Tenant B from reading Tenant A document metadata', async () => {
      await request(apiApp.getHttpServer())
        .get(`/v1/documents/${tenantADocId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(403);
    });

    it('denies Tenant B from generating download URL for Tenant A document', async () => {
      await request(apiApp.getHttpServer())
        .get(`/v1/documents/${tenantADocId}/download-url`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(403);
    });

    it('denies Tenant B from accessing chunks of Tenant A document', async () => {
      await request(apiApp.getHttpServer())
        .get(`/v1/documents/${tenantADocId}/chunks`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(403);
    });

    it('denies Tenant B from deleting Tenant A document', async () => {
      await request(apiApp.getHttpServer())
        .delete(`/v1/documents/${tenantADocId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .expect(403);
    });
  });

  describe('3. Confirm Upload & Outbox Event Production', () => {
    let documentId = '';
    let storageKey = '';
    const sampleContent =
      `# Nexora Architecture Specification\n\n` +
      `Nexora is an autonomous AI Operating System for modern engineering teams.\n\n` +
      `## Key Components\n` +
      `- Realtime PubSub & WebSocket Engine\n` +
      `- Transactional Outbox with Kafka event relay\n` +
      `- High-durability S3 object storage with presigned URLs\n` +
      `- Semantic text extraction, chunking, and embedding indexing.\n`;

    beforeAll(async () => {
      const uploadRes = await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'architecture_spec.md',
          mimeType: 'text/markdown',
          sizeBytes: Buffer.byteLength(sampleContent),
        })
        .expect(201);

      documentId = uploadRes.body.documentId;
      storageKey = uploadRes.body.storageKey;
    });

    it('fails confirmation with 400 if file has not been transferred to storage', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/documents/${documentId}/confirm`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(400);

      expect(res.body.error.code).toBe('DOCUMENT_FILE_MISSING');
    });

    it('confirms upload, updates status to UPLOADED, and atomically creates outbox event', async () => {
      // Simulate client PUT upload to object storage
      await storage.putObject(storageKey, Buffer.from(sampleContent, 'utf-8'), 'text/markdown');

      const confirmRes = await request(apiApp.getHttpServer())
        .post(`/v1/documents/${documentId}/confirm`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(201);

      expect(confirmRes.body.status).toBe('UPLOADED');
      expect(confirmRes.body.id).toBe(documentId);

      // Verify database state
      const doc = await prisma.document.findUnique({
        where: { id: documentId },
      });
      expect(doc?.status).toBe('UPLOADED');

      // Verify transactional outbox event
      const outbox = await prisma.outboxEvent.findFirst({
        where: {
          tenantId: tenantAId,
          aggregateType: 'DOCUMENT',
          aggregateId: documentId,
          eventType: 'document.uploaded',
        },
      });
      expect(outbox).toBeDefined();
      expect((outbox?.payload as unknown as DocumentUploadedPayload).storageKey).toBe(storageKey);
    });

    it('is idempotent when calling confirm again', async () => {
      const confirmRes = await request(apiApp.getHttpServer())
        .post(`/v1/documents/${documentId}/confirm`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(201);

      expect(confirmRes.body.status).toBe('UPLOADED');
    });
  });

  describe('4. Worker Processing Pipeline (Extraction, Chunking, Embeddings, Indexing)', () => {
    let documentId = '';
    let storageKey = '';
    const longDocument = Array.from(
      { length: 15 },
      (_, i) =>
        `Section ${i + 1}: Modern distributed systems require rigorous boundary testing. ` +
        `This includes event-driven transactional outbox patterns, idempotent processing, ` +
        `and fault-tolerant asynchronous consumer workers with dead-letter queue escalation.`,
    ).join('\n\n');

    beforeAll(async () => {
      const uploadRes = await request(apiApp.getHttpServer())
        .post('/v1/documents/upload-url')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .send({
          projectId: projectAId,
          name: 'deep_report.txt',
          mimeType: 'text/plain',
          sizeBytes: Buffer.byteLength(longDocument),
        })
        .expect(201);

      documentId = uploadRes.body.documentId;
      storageKey = uploadRes.body.storageKey;

      // Put object into storage
      await storage.putObject(storageKey, Buffer.from(longDocument, 'utf-8'), 'text/plain');

      // Confirm upload
      await request(apiApp.getHttpServer())
        .post(`/v1/documents/${documentId}/confirm`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(201);
    });

    let firstEventId = '';

    it('processes document event, extracts text, generates chunks and 1536-dim embeddings', async () => {
      firstEventId = randomUUID();
      const envelope: EventEnvelope<DocumentUploadedPayload> = {
        eventId: firstEventId,
        eventType: DOCUMENT_UPLOADED_EVENT,
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'DOCUMENT',
        aggregateId: documentId,
        occurredAt: new Date().toISOString(),
        correlationId: randomUUID(),
        causationId: firstEventId,
        payload: {
          documentId,
          tenantId: tenantAId,
          projectId: projectAId,
          storageKey,
          name: 'deep_report.txt',
          mimeType: 'text/plain',
          sizeBytes: Buffer.byteLength(longDocument),
          uploadedBy: randomUUID(),
        },
      };

      // Execute worker consumer handler
      await documentConsumer.handleDocumentEvent(envelope);

      // Verify Document updated to PROCESSED
      const doc = await prisma.document.findUnique({
        where: { id: documentId },
        include: { chunks: true },
      });

      expect(doc?.status).toBe('PROCESSED');
      expect(doc?.errorReason).toBeNull();
      expect(doc?.chunks.length).toBeGreaterThan(1);

      // Verify each chunk has token count and 1536-dim embedding foundation
      doc?.chunks.forEach((chunk) => {
        expect(chunk.content.length).toBeGreaterThan(0);
        expect(chunk.tokenCount).toBeGreaterThan(0);
        expect(chunk.metadata).toBeDefined();

        const embedding = chunk.embedding as number[];
        expect(Array.isArray(embedding)).toBe(true);
        expect(embedding.length).toBe(1536);
      });
    });

    it('skips duplicate events idempotently without double-processing or corrupting chunks', async () => {
      const docBefore = await prisma.document.findUnique({
        where: { id: documentId },
        include: { chunks: true },
      });
      const chunkCountBefore = docBefore?.chunks.length;

      // Re-send the exact same event
      const duplicateEnvelope: EventEnvelope<DocumentUploadedPayload> = {
        eventId: firstEventId,
        eventType: DOCUMENT_UPLOADED_EVENT,
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'DOCUMENT',
        aggregateId: documentId,
        occurredAt: new Date().toISOString(),
        payload: {
          documentId,
          tenantId: tenantAId,
          projectId: projectAId,
          storageKey,
          name: 'deep_report.txt',
          mimeType: 'text/plain',
          sizeBytes: 100,
          uploadedBy: randomUUID(),
        },
      };

      await documentConsumer.handleDocumentEvent(duplicateEnvelope);

      const docAfter = await prisma.document.findUnique({
        where: { id: documentId },
        include: { chunks: true },
      });

      expect(docAfter?.chunks.length).toBe(chunkCountBefore);
    });

    it('handles worker failures gracefully: transitions status to FAILED with error reason', async () => {
      // Create document with nonexistent storage key
      const badDoc = await prisma.document.create({
        data: {
          tenantId: tenantAId,
          projectId: projectAId,
          name: 'corrupted.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          storageKey: `tenants/${tenantAId}/corrupted_key_that_does_not_exist.pdf`,
          uploadedBy: (await prisma.user.findFirst({ where: { email: ownerAEmail } }))!.id,
          status: 'UPLOADED',
        },
      });

      const failureEnvelope: EventEnvelope<DocumentUploadedPayload> = {
        eventId: randomUUID(),
        eventType: DOCUMENT_UPLOADED_EVENT,
        version: 1,
        tenantId: tenantAId,
        aggregateType: 'DOCUMENT',
        aggregateId: badDoc.id,
        occurredAt: new Date().toISOString(),
        payload: {
          documentId: badDoc.id,
          tenantId: tenantAId,
          projectId: projectAId,
          storageKey: badDoc.storageKey,
          name: badDoc.name,
          mimeType: badDoc.mimeType,
          sizeBytes: Number(badDoc.sizeBytes),
          uploadedBy: badDoc.uploadedBy,
        },
      };

      await expect(documentConsumer.handleDocumentEvent(failureEnvelope)).rejects.toThrow();

      // Verify status transitioned to FAILED
      const updated = await prisma.document.findUnique({
        where: { id: badDoc.id },
      });
      expect(updated?.status).toBe('FAILED');
      expect(updated?.errorReason).toBeTruthy();
    });
  });

  describe('5. Read, Download, Chunks & Soft Delete Endpoints', () => {
    let processedDocId = '';

    beforeAll(async () => {
      const doc = await prisma.document.findFirst({
        where: { tenantId: tenantAId, status: 'PROCESSED' },
      });
      processedDocId = doc!.id;
    });

    it('retrieves document metadata including chunkCount via GET /v1/documents/:id', async () => {
      const res = await request(apiApp.getHttpServer())
        .get(`/v1/documents/${processedDocId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      expect(res.body.id).toBe(processedDocId);
      expect(res.body.status).toBe('PROCESSED');
      expect(res.body.chunkCount).toBeGreaterThan(0);
    });

    it('generates a secure signed download URL via GET /v1/documents/:id/download-url', async () => {
      const res = await request(apiApp.getHttpServer())
        .get(`/v1/documents/${processedDocId}/download-url`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      expect(res.body.documentId).toBe(processedDocId);
      expect(res.body.downloadUrl).toBeDefined();
      expect(res.body.expiresInSeconds).toBe(120);
      expect(res.body.fileName).toBeDefined();
    });

    it('retrieves ordered indexed chunks via GET /v1/documents/:id/chunks', async () => {
      const res = await request(apiApp.getHttpServer())
        .get(`/v1/documents/${processedDocId}/chunks`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      expect(res.body[0].chunkIndex).toBe(0);
      expect(res.body[0].content).toBeDefined();
      expect(res.body[0].tokenCount).toBeGreaterThan(0);
    });

    it('lists documents with pagination via GET /v1/documents', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/documents')
        .query({ projectId: projectAId, limit: 5 })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      expect(res.body.items).toBeDefined();
      expect(Array.isArray(res.body.items)).toBe(true);
      expect(res.body.hasMore).toBeDefined();
    });

    it('soft deletes a document via DELETE /v1/documents/:id', async () => {
      await request(apiApp.getHttpServer())
        .delete(`/v1/documents/${processedDocId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(200);

      // Subsequent read returns 404
      await request(apiApp.getHttpServer())
        .get(`/v1/documents/${processedDocId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(404);

      // Subsequent download URL returns 404
      await request(apiApp.getHttpServer())
        .get(`/v1/documents/${processedDocId}/download-url`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .expect(404);
    });
  });
});
