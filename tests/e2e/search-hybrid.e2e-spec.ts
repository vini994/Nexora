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
process.env.EMBEDDING_PROVIDER = 'deterministic';
delete process.env.KAFKA_BROKERS;

import { Test, type TestingModule } from '@nestjs/testing';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PrismaService } from '@nexora/database';
import request from 'supertest';
import { TokenService } from '@nexora/auth';
import { DeterministicEmbeddingProvider } from '@nexora/search';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

describe('Phase 7: Unified Search, pgvector, SearchProvider, EmbeddingProvider & Hybrid RRF (E2E)', () => {
  let apiModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let tokenService: TokenService;
  const embeddingProvider = new DeterministicEmbeddingProvider(1536);

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p7-ownera.${runId}@nexora.dev`;
  const memberAEmail = `p7-membera.${runId}@nexora.dev`;
  const outsiderAEmail = `p7-outsidera.${runId}@nexora.dev`;
  const ownerBEmail = `p7-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let memberAToken = '';
  let outsiderAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let ownerAId = '';
  let memberAId = '';
  let outsiderAId = '';
  let ownerBId = '';

  let projectAlphaId = '';
  let projectSecretBetaId = '';
  let _projectGammaId = '';

  let taskDeployId = '';
  let commentArchitecturalId = '';
  let documentArchId = '';
  let meetingAlignId = '';
  let decisionRrfId = '';
  let chunkContent = '';

  beforeAll(async () => {
    // 1. Initialize API application
    apiModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    apiApp = apiModule.createNestApplication();
    const env = apiApp.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(apiApp, env);
    await apiApp.init();

    prisma = apiApp.get<PrismaService>(PrismaService);
    tokenService = apiApp.get<TokenService>(TokenService);

    // 2. Setup Tenants
    const tenantA = await prisma.tenant.create({
      data: {
        name: `Tenant A Search ${runId}`,
        slug: `tenant-a-search-${runId}`,
        status: 'ACTIVE',
      },
    });
    tenantAId = tenantA.id;

    const tenantB = await prisma.tenant.create({
      data: {
        name: `Tenant B Search ${runId}`,
        slug: `tenant-b-search-${runId}`,
        status: 'ACTIVE',
      },
    });
    tenantBId = tenantB.id;

    // 3. Setup Users
    const userOwnerA = await prisma.user.create({
      data: {
        email: ownerAEmail,
        passwordHash: 'dummy-hash',
        name: 'Owner Alpha',
        status: 'ACTIVE',
      },
    });
    ownerAId = userOwnerA.id;

    const userMemberA = await prisma.user.create({
      data: {
        email: memberAEmail,
        passwordHash: 'dummy-hash',
        name: 'Member Alpha',
        status: 'ACTIVE',
      },
    });
    memberAId = userMemberA.id;

    const userOutsiderA = await prisma.user.create({
      data: {
        email: outsiderAEmail,
        passwordHash: 'dummy-hash',
        name: 'Outsider Alpha',
        status: 'ACTIVE',
      },
    });
    outsiderAId = userOutsiderA.id;

    const userOwnerB = await prisma.user.create({
      data: {
        email: ownerBEmail,
        passwordHash: 'dummy-hash',
        name: 'Owner BetaTenant',
        status: 'ACTIVE',
      },
    });
    ownerBId = userOwnerB.id;

    // 4. Setup Tenant Memberships
    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        userId: ownerAId,
        role: 'OWNER',
      },
    });

    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        userId: memberAId,
        role: 'MEMBER',
      },
    });

    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        userId: outsiderAId,
        role: 'VIEWER',
      },
    });

    await prisma.membership.create({
      data: {
        tenantId: tenantBId,
        userId: ownerBId,
        role: 'OWNER',
      },
    });

    // 5. Generate Auth Tokens
    ownerAToken = tokenService.signAccessToken({
      userId: ownerAId,
      email: ownerAEmail,
      tenantId: tenantAId,
    });

    memberAToken = tokenService.signAccessToken({
      userId: memberAId,
      email: memberAEmail,
      tenantId: tenantAId,
    });

    outsiderAToken = tokenService.signAccessToken({
      userId: outsiderAId,
      email: outsiderAEmail,
      tenantId: tenantAId,
    });

    ownerBToken = tokenService.signAccessToken({
      userId: ownerBId,
      email: ownerBEmail,
      tenantId: tenantBId,
    });

    // 6. Setup Projects
    // Project Alpha: Shared project (OwnerA + MemberA)
    const projectAlpha = await prisma.project.create({
      data: {
        tenantId: tenantAId,
        name: `Alpha Gateway Deployment ${runId}`,
        slug: `alpha-gateway-${runId}`,
        description: 'Primary deployment project for Nexora neural runtime',
        status: 'ACTIVE',
        ownerId: ownerAId,
        createdBy: ownerAId,
      },
    });
    projectAlphaId = projectAlpha.id;

    await prisma.projectMember.create({
      data: {
        projectId: projectAlphaId,
        userId: ownerAId,
        role: 'OWNER',
      },
    });

    await prisma.projectMember.create({
      data: {
        projectId: projectAlphaId,
        userId: memberAId,
        role: 'EDITOR',
      },
    });

    // Project Secret Beta: Confidential (Only OwnerA is member)
    const projectSecretBeta = await prisma.project.create({
      data: {
        tenantId: tenantAId,
        name: `Secret Stealth Project ${runId}`,
        slug: `secret-stealth-${runId}`,
        description: 'Confidential strategic initiative - restricted access',
        status: 'ACTIVE',
        ownerId: ownerAId,
        createdBy: ownerAId,
      },
    });
    projectSecretBetaId = projectSecretBeta.id;

    await prisma.projectMember.create({
      data: {
        projectId: projectSecretBetaId,
        userId: ownerAId,
        role: 'OWNER',
      },
    });

    // Project Gamma: In Tenant B
    const projectGamma = await prisma.project.create({
      data: {
        tenantId: tenantBId,
        name: `Gamma Isolated Project ${runId}`,
        slug: `gamma-isolated-${runId}`,
        description: 'Isolated project inside Tenant B',
        status: 'ACTIVE',
        ownerId: ownerBId,
        createdBy: ownerBId,
      },
    });
    _projectGammaId = projectGamma.id;

    // 7. Seed Tasks in Project Alpha
    const taskDeploy = await prisma.task.create({
      data: {
        tenantId: tenantAId,
        projectId: projectAlphaId,
        title: `Deploy quantum gateway runtime ${runId}`,
        description: 'Deploy distributed gateway node and configure HNSW vector indexes',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        assigneeId: memberAId,
        createdBy: ownerAId,
      },
    });
    taskDeployId = taskDeploy.id;

    // Secret Task in Secret Beta
    await prisma.task.create({
      data: {
        tenantId: tenantAId,
        projectId: projectSecretBetaId,
        title: `Stealth acquisition plan ${runId}`,
        description: 'Top secret corporate planning document and budget breakdown',
        status: 'TODO',
        priority: 'URGENT',
        createdBy: ownerAId,
      },
    });

    // 8. Seed Comments
    const commentArch = await prisma.comment.create({
      data: {
        tenantId: tenantAId,
        authorId: memberAId,
        entityType: 'TASK',
        entityId: taskDeployId,
        content: `Crucial architectural decision on pgvector performance and memory limits ${runId}`,
      },
    });
    commentArchitecturalId = commentArch.id;

    // 9. Seed Meeting
    const meetingAlign = await prisma.meeting.create({
      data: {
        tenantId: tenantAId,
        projectId: projectAlphaId,
        title: `Executive pgvector alignment sync ${runId}`,
        description: 'Weekly team meeting covering vector dimensions and search latency',
        status: 'COMPLETED',
        createdBy: ownerAId,
      },
    });
    meetingAlignId = meetingAlign.id;

    // 10. Seed Decision
    const decisionRrf = await prisma.decision.create({
      data: {
        tenantId: tenantAId,
        projectId: projectAlphaId,
        title: `Adopt Reciprocal Rank Fusion ${runId}`,
        description:
          'Deterministic RRF ranking algorithm with k=60 chosen over simple linear combination',
        status: 'ACCEPTED',
        createdBy: ownerAId,
      },
    });
    decisionRrfId = decisionRrf.id;

    // 11. Seed Integration Activity
    const integrationEntityId = randomUUID();
    await prisma.activity.create({
      data: {
        tenantId: tenantAId,
        actorType: 'INTEGRATION',
        actorId: ownerAId,
        action: 'integration.synced',
        entityType: 'integration',
        entityId: integrationEntityId,
        metadata: {
          service: 'GitHub',
          repository: 'nexora/core-engine',
          status: 'success',
          commit: 'a1b2c3d',
          tag: `github-webhook-${runId}`,
        },
      },
    });

    // 12. Seed Document and Document Chunks with native pgvector data
    const documentArch = await prisma.document.create({
      data: {
        tenantId: tenantAId,
        projectId: projectAlphaId,
        name: `Neural Architecture Specification ${runId}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: 1048576,
        storageKey: `tenants/${tenantAId}/projects/${projectAlphaId}/documents/spec.pdf`,
        uploadedBy: ownerAId,
        status: 'PROCESSED',
      },
    });
    documentArchId = documentArch.id;

    chunkContent = `The Nexora neural operating system uses pgvector for high-performance approximate nearest neighbor retrieval with HNSW cosine indexes ${runId}.`;
    const chunkVector = await embeddingProvider.generateEmbedding(chunkContent);
    const vectorString = `[${chunkVector.join(',')}]`;

    const chunk = await prisma.documentChunk.create({
      data: {
        tenantId: tenantAId,
        documentId: documentArchId,
        chunkIndex: 0,
        content: chunkContent,
        tokenCount: 42,
        embedding: chunkVector,
        metadata: { page: 1, section: 'Overview' },
      },
    });

    // Write vector to native pgvector column via raw SQL
    await prisma.$executeRaw`
      UPDATE document_chunks
      SET embedding_vector = ${vectorString}::vector
      WHERE id = ${chunk.id}::uuid
    `;
  });

  afterAll(async () => {
    // Clean up test data
    try {
      await prisma.documentChunk.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.document.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.decision.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.meeting.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.comment.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.task.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.activity.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.projectMember.deleteMany({
        where: { project: { tenantId: { in: [tenantAId, tenantBId] } } },
      });
      await prisma.project.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.membership.deleteMany({
        where: { tenantId: { in: [tenantAId, tenantBId] } },
      });
      await prisma.user.deleteMany({
        where: {
          id: { in: [ownerAId, memberAId, outsiderAId, ownerBId] },
        },
      });
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantAId, tenantBId] } },
      });
    } catch {
      // Ignored during teardown
    }
    if (apiApp) {
      await apiApp.close();
    }
  });

  describe('1. Unified Keyword Search (mode: keyword)', () => {
    it('should match and return projects by name', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: `Alpha Gateway Deployment ${runId}`, mode: 'keyword' })
        .expect(200);

      expect(res.body.items).toBeDefined();
      const match = res.body.items.find(
        (i: { entityType: string; id: string }) =>
          i.entityType === 'PROJECT' && i.id === projectAlphaId,
      );
      expect(match).toBeDefined();
      expect(match.title).toContain('Alpha Gateway Deployment');
    });

    it('should match and return tasks by title and description', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: `quantum gateway runtime ${runId}`, mode: 'keyword' })
        .expect(200);

      const match = res.body.items.find(
        (i: { entityType: string; id: string }) => i.entityType === 'TASK' && i.id === taskDeployId,
      );
      expect(match).toBeDefined();
      expect(match.title).toContain('Deploy quantum gateway');
    });

    it('should match and return comments by content', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: 'architectural decision on pgvector', mode: 'keyword' })
        .expect(200);

      const match = res.body.items.find(
        (i: { entityType: string; id: string }) =>
          i.entityType === 'COMMENT' && i.id === commentArchitecturalId,
      );
      expect(match).toBeDefined();
      expect(match.content).toContain('Crucial architectural decision');
    });

    it('should match and return meetings by title', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: `alignment sync ${runId}`, mode: 'keyword' })
        .expect(200);

      const match = res.body.items.find(
        (i: { entityType: string; id: string }) =>
          i.entityType === 'MEETING' && i.id === meetingAlignId,
      );
      expect(match).toBeDefined();
      expect(match.title).toContain('alignment sync');
    });

    it('should match and return decisions by title and description', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: `Reciprocal Rank Fusion ${runId}`, mode: 'keyword' })
        .expect(200);

      const match = res.body.items.find(
        (i: { entityType: string; id: string }) =>
          i.entityType === 'DECISION' && i.id === decisionRrfId,
      );
      expect(match).toBeDefined();
      expect(match.title).toContain('Adopt Reciprocal Rank Fusion');
    });

    it('should match and return integration activity by metadata or action', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: 'synced', mode: 'keyword' })
        .expect(200);

      const match = res.body.items.find(
        (i: { entityType: string }) => i.entityType === 'INTEGRATION_ACTIVITY',
      );
      expect(match).toBeDefined();
    });

    it('should match and return documents by name', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ query: `Neural Architecture Specification ${runId}`, mode: 'keyword' })
        .expect(200);

      const match = res.body.items.find(
        (i: { entityType: string; id: string }) =>
          i.entityType === 'DOCUMENT' && i.id === documentArchId,
      );
      expect(match).toBeDefined();
      expect(match.title).toContain('Neural Architecture');
    });
  });

  describe('2. Vector Search (mode: vector)', () => {
    it('should match document chunks semantically using pgvector cosine distance', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: chunkContent,
          mode: 'vector',
        })
        .expect(200);

      expect(res.body.mode).toBe('vector');
      expect(res.body.items.length).toBeGreaterThanOrEqual(1);

      const docMatch = res.body.items.find(
        (i: { entityType: string; id: string }) =>
          i.entityType === 'DOCUMENT' && i.id === documentArchId,
      );
      expect(docMatch).toBeDefined();
      expect(docMatch.score).toBeGreaterThan(0.5);
      expect(docMatch.snippet).toContain('approximate nearest neighbor');
    });
  });

  describe('3. Hybrid Search with Reciprocal Rank Fusion (mode: hybrid)', () => {
    it('should combine keyword and vector retrieval with deterministic RRF scoring', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: `pgvector HNSW neural ${runId}`,
          mode: 'hybrid',
        })
        .expect(200);

      expect(res.body.mode).toBe('hybrid');
      expect(res.body.items.length).toBeGreaterThanOrEqual(1);

      // Verify that returned scores are normalized between 0 and 1
      for (const item of res.body.items) {
        expect(item.score).toBeGreaterThanOrEqual(0);
        expect(item.score).toBeLessThanOrEqual(1.0);
      }
      expect(res.body.items[0].score).toBe(1.0);
    });
  });

  describe('4. Security & Tenant Isolation', () => {
    it('CRITICAL: Tenant B querying terms from Tenant A must receive 0 Tenant A items', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('x-tenant-id', tenantBId)
        .query({
          query: `Alpha Gateway Deployment ${runId}`,
          mode: 'hybrid',
        })
        .expect(200);

      // Zero items from Tenant A
      expect(res.body.items.length).toBe(0);
      expect(res.body.total).toBe(0);
    });

    it('CRITICAL: Member without project membership cannot see items in restricted project', async () => {
      // MemberA has access to Project Alpha, but NOT Project Secret Beta
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${memberAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: `Stealth acquisition plan ${runId}`,
          mode: 'keyword',
        })
        .expect(200);

      // Member A must NOT receive the restricted stealth task
      const forbiddenMatch = res.body.items.find((i: { title: string }) =>
        i.title.includes('Stealth acquisition plan'),
      );
      expect(forbiddenMatch).toBeUndefined();
    });

    it('filters restricted meeting titles, decisions and action items before returning evidence', async () => {
      const marker = `Restricted meeting evidence ${runId}`;
      const meeting = await prisma.meeting.create({
        data: {
          tenantId: tenantAId,
          projectId: projectSecretBetaId,
          createdBy: ownerAId,
          title: marker,
        },
      });
      await prisma.meetingDecision.create({
        data: { tenantId: tenantAId, meetingId: meeting.id, title: marker },
      });
      await prisma.meetingActionItem.create({
        data: { tenantId: tenantAId, meetingId: meeting.id, title: marker },
      });
      for (const entityType of ['MEETING', 'DECISION', 'ACTION_ITEM']) {
        const lookup = (token: string) =>
          request(apiApp.getHttpServer())
            .get('/v1/search')
            .set('Authorization', `Bearer ${token}`)
            .query({ query: marker, entityType, mode: 'hybrid' })
            .expect(200);
        expect((await lookup(memberAToken)).body.items).toEqual([]);
        expect((await lookup(ownerAToken)).body.items).toHaveLength(1);
      }
      await prisma.meeting.update({ where: { id: meeting.id }, data: { deletedAt: new Date() } });
      expect(
        (
          await request(apiApp.getHttpServer())
            .get('/v1/search')
            .set('Authorization', `Bearer ${ownerAToken}`)
            .query({ query: marker, entityType: 'ACTION_ITEM', mode: 'hybrid' })
            .expect(200)
        ).body.items,
      ).toEqual([]);
    });

    it('CRITICAL: Owner A (superadmin of tenant) can search and access secret project items', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: `Stealth acquisition plan ${runId}`,
          mode: 'keyword',
        })
        .expect(200);

      const match = res.body.items.find((i: { title: string }) =>
        i.title.includes('Stealth acquisition plan'),
      );
      expect(match).toBeDefined();
    });

    it('CRITICAL: Viewer role lacking document.read permission receives no documents', async () => {
      // Outsider A is VIEWER in Tenant A and has no project membership
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${outsiderAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: `Neural Architecture Specification ${runId}`,
          mode: 'hybrid',
        })
        .expect(200);

      const doc = res.body.items.find((i: { entityType: string }) => i.entityType === 'DOCUMENT');
      expect(doc).toBeUndefined();
    });
  });

  describe('5. Query Filtering & Pagination', () => {
    it('should filter exclusively by entityType=TASK', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: runId,
          entityType: 'TASK',
          mode: 'keyword',
        })
        .expect(200);

      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of res.body.items) {
        expect(item.entityType).toBe('TASK');
      }
    });

    it('should filter by projectId', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: runId,
          projectId: projectAlphaId,
          mode: 'keyword',
        })
        .expect(200);

      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of res.body.items) {
        if (item.projectId) {
          expect(item.projectId).toBe(projectAlphaId);
        }
      }
    });

    it('should filter by status', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: runId,
          status: 'IN_PROGRESS',
          mode: 'keyword',
        })
        .expect(200);

      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of res.body.items) {
        if (item.status) {
          expect(item.status).toBe('IN_PROGRESS');
        }
      }
    });

    it('should support pagination (limit, offset, hasMore, nextCursor)', async () => {
      const page1 = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: runId,
          mode: 'keyword',
          limit: 2,
          offset: 0,
        })
        .expect(200);

      expect(page1.body.items.length).toBe(2);
      expect(page1.body.total).toBeGreaterThan(2);
      expect(page1.body.hasMore).toBe(true);
      expect(page1.body.nextCursor).toBe('2');

      const page2 = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({
          query: runId,
          mode: 'keyword',
          limit: 2,
          offset: 2,
        })
        .expect(200);

      expect(page2.body.items.length).toBeGreaterThanOrEqual(1);
      // Items on page 2 should be distinct from page 1
      const page1Ids = page1.body.items.map((i: { id: string }) => i.id);
      for (const item of page2.body.items) {
        expect(page1Ids).not.toContain(item.id);
      }
    });
  });

  it('applies project, author and status restrictions to vector and hybrid document matches', async () => {
    const search = (mode: string, filters: Record<string, string>) =>
      request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .query({ query: runId, mode, entityType: 'DOCUMENT', ...filters })
        .expect(200);

    const baseline = await search('vector', { projectId: projectAlphaId, authorId: ownerAId });
    expect(baseline.body.items.map((item: { id: string }) => item.id)).toContain(documentArchId);

    const deniedFilters: Record<string, string>[] = [
      { projectId: projectSecretBetaId },
      { projectId: _projectGammaId },
      { projectId: projectAlphaId, authorId: memberAId },
      { projectId: projectAlphaId, status: 'UPLOADING' },
      { projectId: projectAlphaId, startDate: '2099-01-01T00:00:00.000Z' },
    ];
    for (const mode of ['vector', 'hybrid']) {
      for (const filters of deniedFilters)
        expect((await search(mode, filters)).body.items).toEqual([]);
    }
  });

  describe('6. Breaking the System & Resiliency', () => {
    it('should handle empty/wildcard query without crashing', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ limit: 5 })
        .expect(200);

      expect(res.body.items).toBeDefined();
      expect(Array.isArray(res.body.items)).toBe(true);
    });

    it('should neutralize SQL injection attack strings safely without leaking data', async () => {
      const maliciousQueries = [
        `' OR '1'='1`,
        `" OR ""="`,
        `'; DROP TABLE projects; --`,
        `test' UNION SELECT * FROM users --`,
      ];

      for (const malQuery of maliciousQueries) {
        const res = await request(apiApp.getHttpServer())
          .get('/v1/search')
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-tenant-id', tenantAId)
          .query({ query: malQuery, mode: 'keyword' })
          .expect(200);

        expect(res.body.items).toBeDefined();
      }
    });

    it('should reject malformed UUIDs with 400 Bad Request', async () => {
      await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ projectId: 'not-a-valid-uuid' })
        .expect(400);

      await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ authorId: '12345-invalid' })
        .expect(400);
    });

    it('should reject invalid entityType or mode with 400 Bad Request', async () => {
      await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ entityType: 'INVALID_TYPE' })
        .expect(400);

      await request(apiApp.getHttpServer())
        .get('/v1/search')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-tenant-id', tenantAId)
        .query({ mode: 'invalid_mode' })
        .expect(400);
    });

    it('should reject unauthenticated request with 401 Unauthorized', async () => {
      await request(apiApp.getHttpServer()).get('/v1/search').query({ query: 'test' }).expect(401);
    });
  });
});
