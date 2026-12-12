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
import request from 'supertest';
import { TokenService } from '@nexora/auth';
import {
  ProjectRiskReportSchema,
  RagResponseDtoSchema,
  TenantAiBudgetSchema,
} from '@nexora/contracts';
import { AiProviderRegistry, DeterministicLLMProvider } from '@nexora/intelligence';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

describe('Phase 10: AI Provider Abstractions, Context Engine, RAG & Risk Engine (E2E)', () => {
  let apiModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let tokenService: TokenService;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p10-ownera.${runId}@nexora.dev`;
  const managerAEmail = `p10-managera.${runId}@nexora.dev`;
  const memberAEmail = `p10-membera.${runId}@nexora.dev`;
  const viewerAEmail = `p10-viewera.${runId}@nexora.dev`;
  const ownerBEmail = `p10-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let managerAToken = '';
  let memberAToken = '';
  let viewerAToken = '';
  let _ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let ownerAId = '';
  let managerAId = '';
  let memberAId = '';
  let viewerAId = '';
  let ownerBId = '';

  let projectSharedId = '';
  let projectSecretAId = '';
  let projectConfidentialBId = '';

  let _overdueTaskId = '';
  let blockedTaskId = '';
  let prerequisiteTaskId = '';

  beforeAll(async () => {
    // 1. Initialize NestJS App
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
        name: `Tenant A AI Test ${runId}`,
        slug: `tenant-a-ai-${runId}`,
        status: 'ACTIVE',
      },
    });
    tenantAId = tenantA.id;

    const tenantB = await prisma.tenant.create({
      data: {
        name: `Tenant B AI Isolation ${runId}`,
        slug: `tenant-b-ai-${runId}`,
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

    const userManagerA = await prisma.user.create({
      data: {
        email: managerAEmail,
        passwordHash: 'dummy-hash',
        name: 'Manager Alpha',
        status: 'ACTIVE',
      },
    });
    managerAId = userManagerA.id;

    const userMemberA = await prisma.user.create({
      data: {
        email: memberAEmail,
        passwordHash: 'dummy-hash',
        name: 'Member Alpha',
        status: 'ACTIVE',
      },
    });
    memberAId = userMemberA.id;

    const userViewerA = await prisma.user.create({
      data: {
        email: viewerAEmail,
        passwordHash: 'dummy-hash',
        name: 'Viewer Alpha',
        status: 'ACTIVE',
      },
    });
    viewerAId = userViewerA.id;

    const userOwnerB = await prisma.user.create({
      data: {
        email: ownerBEmail,
        passwordHash: 'dummy-hash',
        name: 'Owner Beta',
        status: 'ACTIVE',
      },
    });
    ownerBId = userOwnerB.id;

    // 4. Setup Memberships
    await prisma.membership.create({
      data: { tenantId: tenantAId, userId: ownerAId, role: 'OWNER' },
    });
    await prisma.membership.create({
      data: { tenantId: tenantAId, userId: managerAId, role: 'MANAGER' },
    });
    await prisma.membership.create({
      data: { tenantId: tenantAId, userId: memberAId, role: 'MEMBER' },
    });
    await prisma.membership.create({
      data: { tenantId: tenantAId, userId: viewerAId, role: 'VIEWER' },
    });
    await prisma.membership.create({
      data: { tenantId: tenantBId, userId: ownerBId, role: 'OWNER' },
    });

    // 5. Generate Auth Tokens
    ownerAToken = tokenService.signAccessToken({
      userId: ownerAId,
      email: ownerAEmail,
      tenantId: tenantAId,
    });

    managerAToken = tokenService.signAccessToken({
      userId: managerAId,
      email: managerAEmail,
      tenantId: tenantAId,
    });

    memberAToken = tokenService.signAccessToken({
      userId: memberAId,
      email: memberAEmail,
      tenantId: tenantAId,
    });

    viewerAToken = tokenService.signAccessToken({
      userId: viewerAId,
      email: viewerAEmail,
      tenantId: tenantAId,
    });

    _ownerBToken = tokenService.signAccessToken({
      userId: ownerBId,
      email: ownerBEmail,
      tenantId: tenantBId,
    });

    // 6. Setup Projects
    // Tenant A Shared Project (Owner A + Member A)
    const projectShared = await prisma.project.create({
      data: {
        tenantId: tenantAId,
        name: `Core Payments Engine ${runId}`,
        slug: `core-payments-${runId}`,
        createdBy: ownerAId,
        ownerId: ownerAId,
      },
    });
    projectSharedId = projectShared.id;

    await prisma.projectMember.create({
      data: { projectId: projectSharedId, userId: ownerAId, role: 'OWNER' },
    });
    await prisma.projectMember.create({
      data: { projectId: projectSharedId, userId: memberAId, role: 'EDITOR' },
    });

    // Tenant A Secret Project (Owner A ONLY)
    const projectSecretA = await prisma.project.create({
      data: {
        tenantId: tenantAId,
        name: `Executive Secret Project ${runId}`,
        slug: `exec-secret-${runId}`,
        createdBy: ownerAId,
        ownerId: ownerAId,
      },
    });
    projectSecretAId = projectSecretA.id;

    await prisma.projectMember.create({
      data: { projectId: projectSecretAId, userId: ownerAId, role: 'OWNER' },
    });

    // Tenant B Confidential Project
    const projectConfidentialB = await prisma.project.create({
      data: {
        tenantId: tenantBId,
        name: `TenantB Project Quantum Secrets ${runId}`,
        slug: `quantum-secrets-${runId}`,
        createdBy: ownerBId,
        ownerId: ownerBId,
      },
    });
    projectConfidentialBId = projectConfidentialB.id;

    // 7. Seed Data in Tenant A
    // Task 1: Overdue Task
    const overdueDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const overdueTask = await prisma.task.create({
      data: {
        tenantId: tenantAId,
        projectId: projectSharedId,
        title: 'Migrate PostgreSQL Database to Staging',
        description: 'Crucial database schema upgrade for payment processing',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        dueDate: overdueDate,
        createdBy: ownerAId,
        assigneeId: memberAId,
      },
    });
    _overdueTaskId = overdueTask.id;

    // Task 2: Blocked Task
    const blockedTask = await prisma.task.create({
      data: {
        tenantId: tenantAId,
        projectId: projectSharedId,
        title: 'Deploy Payment Gateway to Kubernetes',
        description: 'Waiting for database migration to complete',
        status: 'BLOCKED',
        priority: 'HIGH',
        createdBy: ownerAId,
        assigneeId: memberAId,
      },
    });
    blockedTaskId = blockedTask.id;

    // Task 3: Prerequisite Task (Not Done)
    const prerequisiteTask = await prisma.task.create({
      data: {
        tenantId: tenantAId,
        projectId: projectSharedId,
        title: 'Provision Cloud VPC & Redis Cluster',
        status: 'TODO',
        priority: 'HIGH',
        createdBy: ownerAId,
      },
    });
    prerequisiteTaskId = prerequisiteTask.id;

    // Dependency: Blocked Task BLOCKS on Prerequisite
    await prisma.taskDependency.create({
      data: {
        tenantId: tenantAId,
        sourceTaskId: blockedTaskId,
        targetTaskId: prerequisiteTaskId,
        dependencyType: 'BLOCKS',
        createdBy: ownerAId,
      },
    });

    // Meeting & Meeting Risks
    const meeting = await prisma.meeting.create({
      data: {
        tenantId: tenantAId,
        projectId: projectSharedId,
        title: 'Payment Gateway Architecture Review',
        description: 'Review deployment schedule and blocker items',
        scheduledAt: new Date(),
        status: 'PROCESSED',
        createdBy: ownerAId,
      },
    });

    await prisma.meetingRisk.create({
      data: {
        tenantId: tenantAId,
        meetingId: meeting.id,
        title: 'Cloud Provider Quota Exceeded',
        description: 'Risk of staging deployment failure due to AWS vCPU quota',
        severity: 'HIGH',
        mitigation: 'Request AWS quota increase before staging release',
      },
    });

    await prisma.meetingDecision.create({
      data: {
        tenantId: tenantAId,
        meetingId: meeting.id,
        title: 'Use pgvector for Hybrid Search',
        description: 'Agreed to adopt pgvector for all semantic retrieval',
      },
    });

    // 8. Seed Data in Tenant B (Confidential)
    await prisma.task.create({
      data: {
        tenantId: tenantBId,
        projectId: projectConfidentialBId,
        title: 'TOP SECRET: Quantum Key Distribution Protocol',
        description: 'Strictly confidential cryptographic keys for Tenant B only',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        createdBy: ownerBId,
      },
    });
  });

  afterAll(async () => {
    if (apiApp) {
      await apiApp.close();
    }
  });

  describe('1. RAG Query & Intent Grounding', () => {
    it('should execute grounded RAG query and return structured response', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'What is the current status of the database migration and payment gateway?',
          projectId: projectSharedId,
          maxTokens: 2000,
        });

      expect(res.status).toBe(201);
      expect(res.body).toBeDefined();

      // Validate response against RagResponseDtoSchema
      const validated = RagResponseDtoSchema.parse(res.body);
      expect(validated.answer).toBeDefined();
      expect(validated.intent).toBeDefined();
      expect(validated.citations.length).toBeGreaterThan(0);
      expect(validated.usage.totalTokens).toBeGreaterThan(0);
      expect(validated.usage.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('accepts bounded follow-up context and returns authorized source navigation metadata', async () => {
      const http = request(apiApp.getHttpServer());
      const followUp = await http
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'What about the migration?',
          previousQuestions: ['What is blocking the database migration?'],
          projectId: projectSharedId,
        })
        .expect(201);
      const validated = RagResponseDtoSchema.parse(followUp.body);
      expect(validated.citations.length).toBeGreaterThan(0);
      expect(validated.citations.every((citation) => citation.projectId === projectSharedId)).toBe(
        true,
      );
      await http
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({ query: 'What about the migration?', previousQuestions: ['a', 'b', 'c', 'd'] })
        .expect(400);
      await http
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ query: 'What about the migration?', projectId: projectConfidentialBId })
        .expect(403);
    });

    it('should respect token budgeting and truncate context if maxTokens is small', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'Provide summary of payment tasks',
          projectId: projectSharedId,
          maxTokens: 150,
        });

      expect(res.status).toBe(201);
      expect(res.body.contextItemsCount).toBeGreaterThanOrEqual(1);
    });

    it('should reject malformed or empty RAG query with 400 Bad Request', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: '',
        });

      expect(res.status).toBe(400);
    });

    it('should gracefully fallback and succeed if a provider fails or throws', async () => {
      const registry = apiApp.get(AiProviderRegistry);
      const brokenProvider = {
        providerName: 'broken-vendor',
        async generateText() {
          throw new Error('Upstream provider timeout (504)');
        },
        async generateStructured() {
          throw new Error('Not supported');
        },
        async detectIntent() {
          throw new Error('Intent model crashed');
        },
        async rewriteQuery() {
          throw new Error('Query model network error');
        },
        async analyzeProjectRisks() {
          throw new Error('Risk model failed');
        },
      };

      registry.registerLLMProvider(brokenProvider, true);

      // Query should still succeed through automatic fallback
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'What tasks are in progress?',
          projectId: projectSharedId,
        });

      expect(res.status).toBe(201);
      expect(res.body.answer).toBeDefined();

      // Restore default deterministic provider
      const defaultLlm = apiApp.get(DeterministicLLMProvider);
      registry.registerLLMProvider(defaultLlm, true);
    });
  });

  describe('2. Security: Tenant Isolation & Authorization in RAG', () => {
    it('should strictly never leak Tenant B data to Tenant A RAG queries', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'Quantum Key Distribution Protocol strictly confidential',
        });

      expect(res.status).toBe(201);
      // Ensure no citations or mentions of Tenant B's confidential task
      for (const citation of res.body.citations) {
        expect(citation.title).not.toContain('Quantum Key Distribution');
      }
    });

    it('should prevent unauthorized project context retrieval for non-member in same tenant', async () => {
      // Member A is NOT in projectSecretAId
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'Summarize secret executive decisions',
          projectId: projectSecretAId,
        });

      expect(res.status).toBe(403);
      expect(res.body.error?.message ?? res.body.message).toContain('Access to project');
    });

    it('should allow Owner A to query the secret project', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          query: 'Summarize secret executive decisions',
          projectId: projectSecretAId,
        });

      expect(res.status).toBe(201);
    });
  });

  describe('3. Project Risk Engine & Deterministic Invariant', () => {
    it('should compute combined deterministic and AI signals into structured risk report', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/ai/risk-analysis/${projectSharedId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          includeAiSignals: true,
        });

      expect(res.status).toBe(201);

      // Validate schema
      const report = ProjectRiskReportSchema.parse(res.body);
      expect(report.projectId).toBe(projectSharedId);
      expect(report.overallScore).toBeGreaterThanOrEqual(35); // Overdue + blocked work guarantees high score
      expect(['MEDIUM', 'HIGH', 'CRITICAL']).toContain(report.overallSeverity);
      expect(report.risks.length).toBeGreaterThanOrEqual(2);
      expect(report.recommendedAction).toBeDefined();

      // Verify deterministic signals
      expect(report.deterministicSignals.overdueTasksCount).toBeGreaterThanOrEqual(1);
      expect(report.deterministicSignals.blockedTasksCount).toBeGreaterThanOrEqual(1);

      // Verify AI signals (meeting risk)
      expect(report.aiSignals.meetingRisksCount).toBeGreaterThanOrEqual(1);
    });

    it('should retrieve latest cached/persisted risk report via GET', async () => {
      const res = await request(apiApp.getHttpServer())
        .get(`/v1/ai/risk-analysis/${projectSharedId}`)
        .set('Authorization', `Bearer ${ownerAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.projectId).toBe(projectSharedId);
      expect(res.body.overallScore).toBeDefined();
    });

    it('should block non-project member from triggering risk analysis', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/ai/risk-analysis/${projectSecretAId}`)
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({});

      expect(res.status).toBe(403);
    });

    it('should prevent non-project member from retrieving cached risk analysis via GET (IDOR prevention)', async () => {
      // 1. Owner A triggers risk analysis for the secret project
      const postRes = await request(apiApp.getHttpServer())
        .post(`/v1/ai/risk-analysis/${projectSecretAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});
      expect(postRes.status).toBe(201);

      // 2. Manager A (has ai.risk_analysis permission but is not a member of secret project) attempts to GET -> 403 Forbidden
      const getRes = await request(apiApp.getHttpServer())
        .get(`/v1/ai/risk-analysis/${projectSecretAId}`)
        .set('Authorization', `Bearer ${managerAToken}`);

      expect(getRes.status).toBe(403);
      expect(getRes.body.error?.message ?? getRes.body.message).toContain(
        'User does not have access to project',
      );
    });
  });

  describe('4. AI Usage Tracking & Tenant Budget Enforcement', () => {
    it('should retrieve tenant budget settings', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/ai/budget')
        .set('Authorization', `Bearer ${ownerAToken}`);

      expect(res.status).toBe(200);
      const budget = TenantAiBudgetSchema.parse(res.body);
      expect(budget.tenantId).toBe(tenantAId);
      expect(budget.monthlyTokenBudget).toBeGreaterThan(0);
    });

    it('should list recorded AI usage logs', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/ai/usage?limit=10')
        .set('Authorization', `Bearer ${ownerAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.records).toBeDefined();
      expect(res.body.records.length).toBeGreaterThan(0);
      expect(res.body.total).toBeGreaterThan(0);

      const latest = res.body.records[0];
      expect(latest.tenantId).toBe(tenantAId);
      expect(latest.totalTokens).toBeGreaterThan(0);
    });

    it('should enforce hard limit when tenant AI quota is exhausted', async () => {
      // Set very low budget limit to trigger hard limit
      const patchRes = await request(apiApp.getHttpServer())
        .patch('/v1/ai/budget')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          monthlyTokenBudget: 1,
          hardLimitEnabled: true,
        });
      expect(patchRes.status).toBe(200);

      // Subsequent query must fail with 403 Forbidden
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({
          query: 'Test budget exhaustion block',
          projectId: projectSharedId,
        });

      expect(res.status).toBe(403);
      expect(res.body.error?.message ?? res.body.message).toContain('quota exceeded');

      // Reset budget to generous limit for clean state
      await request(apiApp.getHttpServer())
        .patch('/v1/ai/budget')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({
          monthlyTokenBudget: 5000000,
          hardLimitEnabled: true,
        });
    });
  });

  describe('5. RBAC & Low-Privilege Access Control', () => {
    it('should block VIEWER from calling RAG query', async () => {
      const res = await request(apiApp.getHttpServer())
        .post('/v1/ai/rag')
        .set('Authorization', `Bearer ${viewerAToken}`)
        .send({
          query: 'Viewer trying to query RAG',
        });

      expect(res.status).toBe(403);
    });

    it('should block VIEWER from calling project risk analysis', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/ai/risk-analysis/${projectSharedId}`)
        .set('Authorization', `Bearer ${viewerAToken}`)
        .send({});

      expect(res.status).toBe(403);
    });

    it('should block VIEWER from viewing or updating tenant AI budget', async () => {
      const res = await request(apiApp.getHttpServer())
        .get('/v1/ai/budget')
        .set('Authorization', `Bearer ${viewerAToken}`);

      expect(res.status).toBe(403);
    });
  });
});
