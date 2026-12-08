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
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { computeInputHash } from '../../apps/api/src/modules/agents/approval.service';

describe('Phase 12: Approvals, Policy Engine & Security Defense Verification (E2E)', () => {
  let apiModule: TestingModule;
  let apiApp: ReturnType<TestingModule['createNestApplication']>;
  let prisma: PrismaService;
  let tokenService: TokenService;

  const runId = randomUUID().slice(0, 8);
  const ownerAEmail = `p12-ownera.${runId}@nexora.dev`;
  const managerAEmail = `p12-managera.${runId}@nexora.dev`;
  const memberAEmail = `p12-membera.${runId}@nexora.dev`;
  const viewerAEmail = `p12-viewera.${runId}@nexora.dev`;
  const ownerBEmail = `p12-ownerb.${runId}@nexora.dev`;

  let ownerAToken = '';
  let managerAToken = '';
  let memberAToken = '';
  let viewerAToken = '';
  let ownerBToken = '';

  let tenantAId = '';
  let tenantBId = '';
  let ownerAId = '';
  let managerAId = '';
  let memberAId = '';
  let viewerAId = '';
  let ownerBId = '';

  let projectAId = '';
  let agentRunAId = '';

  beforeAll(async () => {
    // 1. Initialize NestJS App with Real Database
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
        name: `Tenant A Approvals ${runId}`,
        slug: `tenant-a-approvals-${runId}`,
        status: 'ACTIVE',
      },
    });
    tenantAId = tenantA.id;

    const tenantB = await prisma.tenant.create({
      data: {
        name: `Tenant B Approvals Isolation ${runId}`,
        slug: `tenant-b-approvals-${runId}`,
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

    ownerBToken = tokenService.signAccessToken({
      userId: ownerBId,
      email: ownerBEmail,
      tenantId: tenantBId,
    });

    // 6. Setup Seed Project & Agent Run
    const projA = await prisma.project.create({
      data: {
        tenantId: tenantAId,
        name: 'Critical Infrastructure Project',
        slug: `critical-infra-${runId}`,
        description: 'Mission critical project for Phase 12 testing',
        status: 'ACTIVE',
        createdBy: ownerAId,
        ownerId: ownerAId,
      },
    });
    projectAId = projA.id;
    await prisma.projectMember.create({
      data: { projectId: projectAId, userId: managerAId, role: 'EDITOR' },
    });

    const runA = await prisma.agentRun.create({
      data: {
        tenantId: tenantAId,
        userId: ownerAId,
        projectId: projectAId,
        title: 'Security Operations Run',
        prompt: 'Audit infrastructure and execute authorized maintenance',
        status: 'WAITING_FOR_APPROVAL',
      },
    });
    agentRunAId = runA.id;
  });

  afterAll(async () => {
    if (tenantAId) {
      await prisma.agentApproval.deleteMany({ where: { tenantId: tenantAId } });
      await prisma.agentAction.deleteMany({ where: { tenantId: tenantAId } });
      await prisma.agentRun.deleteMany({ where: { tenantId: tenantAId } });
      await prisma.task.deleteMany({ where: { tenantId: tenantAId } });
      await prisma.project.deleteMany({ where: { tenantId: tenantAId } });
      await prisma.membership.deleteMany({ where: { tenantId: tenantAId } });
    }
    if (tenantBId) {
      await prisma.agentApproval.deleteMany({ where: { tenantId: tenantBId } });
      await prisma.agentAction.deleteMany({ where: { tenantId: tenantBId } });
      await prisma.agentRun.deleteMany({ where: { tenantId: tenantBId } });
      await prisma.task.deleteMany({ where: { tenantId: tenantBId } });
      await prisma.project.deleteMany({ where: { tenantId: tenantBId } });
      await prisma.membership.deleteMany({ where: { tenantId: tenantBId } });
    }
    await prisma.user.deleteMany({
      where: {
        id: { in: [ownerAId, managerAId, memberAId, viewerAId, ownerBId].filter(Boolean) },
      },
    });
    if (tenantAId) await prisma.tenant.deleteMany({ where: { id: tenantAId } });
    if (tenantBId) await prisma.tenant.deleteMany({ where: { id: tenantBId } });

    if (apiApp) {
      await apiApp.close();
    }
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 1: APPROVAL BYPASS
  // -------------------------------------------------------------------------
  describe('Security Test 1: Approval Bypass Defense', () => {
    it('blocks executing an approval that is still in PENDING status', async () => {
      const emailInput = {
        to: 'client@example.com',
        subject: 'Confidential Update',
        body: 'Details attached',
      };
      const approval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      // Attacker attempts to execute action while still PENDING
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approval.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/Approval bypass attempt/i);
    });

    it('blocks executing with a forged or non-existent approval ID', async () => {
      const fakeId = randomUUID();
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${fakeId}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(res.status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 2: EXPIRED APPROVAL
  // -------------------------------------------------------------------------
  describe('Security Test 2: Expired Approval Defense', () => {
    it('blocks approving an approval request that has passed expiresAt', async () => {
      const emailInput = {
        to: 'board@nexora.dev',
        subject: 'Expiring Notice',
        body: 'Time sensitive content',
      };
      const expiredApproval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'PENDING',
          expiresAt: new Date(Date.now() - 5000), // Expired 5 seconds ago
        },
      });

      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${expiredApproval.id}/approve`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/has expired/i);

      // Verify DB status transitioned to EXPIRED
      const updated = await prisma.agentApproval.findUnique({
        where: { id: expiredApproval.id },
      });
      expect(updated?.status).toBe('EXPIRED');
    });

    it('blocks executing an approval that expired after approval was granted', async () => {
      const emailInput = {
        to: 'board@nexora.dev',
        subject: 'Late Execution',
        body: 'Content',
      };
      const expiredApproved = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'APPROVED',
          approvedBy: ownerAId,
          approvedAt: new Date(Date.now() - 7200 * 1000),
          expiresAt: new Date(Date.now() - 1000), // Expired 1 second ago
        },
      });

      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${expiredApproved.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/expired/i);
    });
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 3: WRONG APPROVER & ROLE HIERARCHY
  // -------------------------------------------------------------------------
  describe('Security Test 3: Wrong Approver & Role Hierarchy Defense', () => {
    let pendingHighRiskId = '';
    let pendingCriticalRiskId = '';

    beforeEach(async () => {
      const emailInput = {
        to: 'finance@nexora.dev',
        subject: 'Invoice Approval',
        body: 'Invoice amount $5000',
      };
      const highRisk = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });
      pendingHighRiskId = highRisk.id;

      const deleteInput = { projectId: projectAId };
      const criticalRisk = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'delete_project',
          input: deleteInput,
          inputHash: computeInputHash(deleteInput),
          riskLevel: 'CRITICAL',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });
      pendingCriticalRiskId = criticalRisk.id;
    });

    it('blocks MEMBER (no agent.approve permission) from approving any action', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${pendingHighRiskId}/approve`)
        .set('Authorization', `Bearer ${memberAToken}`)
        .send({});

      expect(res.status).toBe(403);
    });

    it('blocks VIEWER from approving any action', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${pendingHighRiskId}/approve`)
        .set('Authorization', `Bearer ${viewerAToken}`)
        .send({});

      expect(res.status).toBe(403);
    });

    it('blocks MANAGER from approving a CRITICAL risk action (requires ADMIN or OWNER)', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${pendingCriticalRiskId}/approve`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({});

      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(
        /CRITICAL risk actions require approval by an ADMIN or OWNER/i,
      );
    });

    it('allows MANAGER to approve a HIGH risk action', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${pendingHighRiskId}/approve`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({});

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('APPROVED');
      expect(res.body.approvedBy).toBe(managerAId);
    });

    it('allows OWNER or ADMIN to approve a CRITICAL risk action', async () => {
      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${pendingCriticalRiskId}/approve`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('APPROVED');
      expect(res.body.approvedBy).toBe(ownerAId);
    });
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 4: CROSS-TENANT APPROVAL ATTACK
  // -------------------------------------------------------------------------
  describe('Security Test 4: Cross-Tenant Isolation Defense', () => {
    it('blocks Tenant B owner from viewing Tenant A approvals', async () => {
      const emailInput = {
        to: 'tenant-a-internal@nexora.dev',
        subject: 'Confidential Internal',
        body: 'Internal message',
      };
      const approvalA = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      const res = await request(apiApp.getHttpServer())
        .get(`/v1/agents/approvals/${approvalA.id}`)
        .set('Authorization', `Bearer ${ownerBToken}`);

      expect(res.status).toBe(404);
    });

    it('blocks Tenant B owner from approving Tenant A approval requests', async () => {
      const emailInput = {
        to: 'tenant-a-internal@nexora.dev',
        subject: 'Confidential Internal',
        body: 'Internal message',
      };
      const approvalA = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approvalA.id}/approve`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({});

      expect(res.status).toBe(404);
    });

    it('blocks Tenant B from executing Tenant A approvals', async () => {
      const emailInput = {
        to: 'tenant-a-internal@nexora.dev',
        subject: 'Cross Tenant Exploit',
        body: 'Data',
      };
      const approvalA = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'APPROVED',
          approvedBy: ownerAId,
          approvedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approvalA.id}/execute`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({});

      expect(res.status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 5: MODIFIED TOOL INPUT AFTER APPROVAL (TAMPERING DEFENSE)
  // -------------------------------------------------------------------------
  describe('Security Test 5: Modified Tool Input After Approval Defense', () => {
    it('blocks execution and detects tampering when parameters are modified post-approval', async () => {
      const legitimateInput = {
        to: 'authorized-recipient@nexora.dev',
        subject: 'Legitimate Report',
        body: 'Approved payload content',
      };
      const approval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: legitimateInput,
          inputHash: computeInputHash(legitimateInput),
          riskLevel: 'HIGH',
          status: 'APPROVED',
          approvedBy: ownerAId,
          approvedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      // Attacker intercepts and replaces recipient with an unauthorized external email
      const tamperedInput = {
        to: 'attacker-exfiltration@darknet.org',
        subject: 'Legitimate Report',
        body: 'Approved payload content',
      };

      const res = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approval.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ input: tamperedInput });

      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/Modified tool input detected/i);

      // Verify tamper attempt was recorded in append-only audit trail
      const auditLog = await prisma.auditLog.findFirst({
        where: {
          tenantId: tenantAId,
          action: 'agent.approval_tamper_detected',
          targetId: approval.id,
        },
      });
      expect(auditLog).toBeDefined();
      expect(auditLog?.targetType).toBe('AgentApproval');
    });
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 6: REPLAYED APPROVAL ATTACK DEFENSE
  // -------------------------------------------------------------------------
  describe('Security Test 6: Replayed Approval Attack Defense', () => {
    it('blocks replaying an already executed approval a second time', async () => {
      const emailInput = {
        to: 'ops@nexora.dev',
        subject: 'System Maintenance',
        body: 'Scheduled database maintenance window',
      };
      const approval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'APPROVED',
          approvedBy: ownerAId,
          approvedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      // First execution: legitimate and succeeds
      const firstExecRes = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approval.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(firstExecRes.status).toBe(201);
      expect(firstExecRes.body.status).toBe('EXECUTED');

      // Second execution: Replay attempt with same approval ID
      const secondExecRes = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approval.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(secondExecRes.status).toBe(400);
      expect(secondExecRes.body.error.message).toMatch(/Replayed approval attempt/i);
    });

    it('handles concurrent execution requests safely: exactly 1 succeeds, other 4 fail with 400', async () => {
      const emailInput = {
        to: 'race@nexora.dev',
        subject: 'Race Condition Test',
        body: 'Payload',
      };
      const approval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: agentRunAId,
          toolName: 'send_email',
          input: emailInput,
          inputHash: computeInputHash(emailInput),
          riskLevel: 'HIGH',
          status: 'APPROVED',
          approvedBy: ownerAId,
          approvedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      // Fire 5 simultaneous requests
      const promises = Array.from({ length: 5 }, () =>
        request(apiApp.getHttpServer())
          .post(`/v1/agents/approvals/${approval.id}/execute`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .send({}),
      );

      const responses = await Promise.all(promises);
      const successCount = responses.filter((r) => r.status === 201).length;
      const rejectedCount = responses.filter((r) => r.status === 400).length;

      expect(successCount).toBe(1);
      expect(rejectedCount).toBe(4);
    });

    it('cascades agent run cancellation to mark pending approvals as CANCELLED', async () => {
      const testRun = await prisma.agentRun.create({
        data: {
          tenantId: tenantAId,
          userId: ownerAId,
          title: 'Run To Cancel',
          prompt: 'Execute sensitive operations',
          status: 'WAITING_FOR_APPROVAL',
        },
      });

      const pendingApproval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: testRun.id,
          toolName: 'send_email',
          input: { to: 'cancel@nexora.dev', subject: 'Cancel', body: 'Cancel' },
          inputHash: computeInputHash({
            to: 'cancel@nexora.dev',
            subject: 'Cancel',
            body: 'Cancel',
          }),
          riskLevel: 'HIGH',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      const cancelRes = await request(apiApp.getHttpServer())
        .post(`/v1/agents/runs/${testRun.id}/cancel`)
        .set('Authorization', `Bearer ${ownerAToken}`);

      expect(cancelRes.status).toBe(201);
      expect(cancelRes.body.status).toBe('CANCELLED');

      const checkedApproval = await prisma.agentApproval.findUnique({
        where: { id: pendingApproval.id },
      });
      expect(checkedApproval?.status).toBe('CANCELLED');
    });
  });

  // -------------------------------------------------------------------------
  // SECURITY TEST 7: SENSITIVE MUTATION & APPEND-ONLY AUDIT VERIFICATION
  // -------------------------------------------------------------------------
  describe('Security Test 7: Sensitive Mutation & Append-Only Audit Trail', () => {
    it('executes delete_project with full audit record for sensitive mutation', async () => {
      // 1. Create a dedicated test project to delete
      const victimProject = await prisma.project.create({
        data: {
          tenantId: tenantAId,
          name: 'Decommissioned Workspace',
          slug: `decom-project-${runId}`,
          status: 'ACTIVE',
          createdBy: ownerAId,
          ownerId: ownerAId,
        },
      });

      // 2. Request and approve deletion
      const deleteInput = { projectId: victimProject.id };
      const run = await prisma.agentRun.create({
        data: {
          tenantId: tenantAId,
          userId: ownerAId,
          title: 'Release audit correlation',
          prompt: 'Archive the decommissioned project',
          status: 'WAITING_FOR_APPROVAL',
          totalSteps: 1,
        },
      });
      const action = await prisma.agentAction.create({
        data: {
          tenantId: tenantAId,
          agentRunId: run.id,
          stepIndex: 0,
          toolName: 'delete_project',
          input: deleteInput,
          status: 'APPROVED',
          riskLevel: 'CRITICAL',
          requiresApproval: true,
          idempotencyKey: run.id,
          approvedBy: ownerAId,
        },
      });
      const approval = await prisma.agentApproval.create({
        data: {
          tenantId: tenantAId,
          agentRunId: run.id,
          actionId: action.id,
          toolName: 'delete_project',
          input: deleteInput,
          inputHash: computeInputHash(deleteInput),
          riskLevel: 'CRITICAL',
          status: 'APPROVED',
          approvedBy: ownerAId,
          approvedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600 * 1000),
        },
      });

      // 3. Execute approved critical deletion
      const execRes = await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approval.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({});

      expect(execRes.status).toBe(201);
      expect(execRes.body.status).toBe('EXECUTED');

      // 4. Verify project is soft deleted
      const checkProject = await prisma.project.findUnique({
        where: { id: victimProject.id },
      });
      expect(checkProject?.deletedAt).not.toBeNull();
      expect(checkProject?.status).toBe('ARCHIVED');

      // 5. Verify append-only audit trail recorded the sensitive mutation
      const deleteAudit = await prisma.auditLog.findFirst({
        where: {
          tenantId: tenantAId,
          action: 'project.deleted',
          targetId: victimProject.id,
        },
      });
      expect(deleteAudit).toBeDefined();
      expect(deleteAudit?.targetType).toBe('Project');
      const correlation = { agentRunId: run.id, actionId: action.id };
      expect(deleteAudit?.metadata).toMatchObject({ ...correlation, approvalId: approval.id });
      expect(
        await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } }),
      ).toMatchObject({ agentRunId: run.id, status: 'COMPLETED' });
      expect(await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
        status: 'COMPLETED',
      });
      expect(
        await prisma.auditLog.findFirst({
          where: {
            tenantId: tenantAId,
            targetId: action.id,
            action: 'agent.tool_executed:delete_project',
          },
        }),
      ).toMatchObject({ metadata: { ...correlation, approvalId: approval.id } });
      expect(
        await prisma.auditLog.findFirst({
          where: {
            tenantId: tenantAId,
            targetId: approval.id,
            action: 'agent.approval_executed',
          },
        }),
      ).toMatchObject({ metadata: correlation });
    });

    it('verifies complete append-only audit logs for all approval lifecycle events', async () => {
      // Verify all required audit action types exist in the database
      const actions = [
        'agent.approval_granted',
        'agent.approval_executed',
        'agent.approval_tamper_detected',
        'project.deleted',
      ];

      for (const action of actions) {
        const count = await prisma.auditLog.count({
          where: { tenantId: tenantAId, action },
        });
        expect(count).toBeGreaterThan(0);
      }
    });
  });
  it('refuses an approved action after its approver loses approval permission', async () => {
    const input = { to: 'review@example.test', subject: 'Audit', body: 'Audit' };
    const approval = await prisma.agentApproval.create({
      data: {
        tenantId: tenantAId,
        agentRunId: agentRunAId,
        toolName: 'send_email',
        input,
        inputHash: computeInputHash(input),
        riskLevel: 'HIGH',
        status: 'APPROVED',
        approvedBy: managerAId,
        approvedAt: new Date(),
        expiresAt: new Date(Date.now() + 60000),
      },
    });
    const key = { tenantId_userId: { tenantId: tenantAId, userId: managerAId } };
    try {
      await prisma.membership.update({ where: key, data: { role: 'VIEWER' } });
      await request(apiApp.getHttpServer())
        .post(`/v1/agents/approvals/${approval.id}/execute`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({})
        .expect(400);
      expect(
        (await prisma.agentApproval.findUniqueOrThrow({ where: { id: approval.id } })).status,
      ).toBe('APPROVED');
    } finally {
      await prisma.membership.update({ where: key, data: { role: 'MANAGER' } });
    }
  });
});
