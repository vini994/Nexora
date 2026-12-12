import { readPage, sortDirection, type PageOptions } from '../../read-pagination';
import { agentRunVisibility } from './run-visibility';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  roleHasPermission,
  type ActorContext,
  type AgentApprovalDto,
  type AgentApprovalStatus,
  type TenantContext,
  type ToolRiskLevel,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import { AuditService } from '../audit/audit.service';

/**
 * Deterministically serializes JSON objects by sorting keys recursively.
 * Ensures consistent cryptographic SHA-256 hashing across platforms and runs.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalizeJson(item)).join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries = keys.map((key) => {
    const v = record[key];
    return `${JSON.stringify(key)}:${canonicalizeJson(v)}`;
  });
  return '{' + entries.join(',') + '}';
}

export function hasApprovalPermission(role: ActorContext['role']): boolean {
  return Boolean(role && roleHasPermission(role, 'agent.approve'));
}

export function computeInputHash(input: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalizeJson(input)).digest('hex');
}

@Injectable()
export class ApprovalService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-agent-approval-service',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Creates an approval request record with anti-tamper hash and expiration.
   */
  async createApproval(
    params: {
      tenantId: string;
      agentRunId: string;
      actionId?: string;
      toolName: string;
      input: Record<string, unknown>;
      riskLevel: ToolRiskLevel;
      ttlSeconds?: number;
      projectRestricted?: boolean;
      actor: ActorContext;
    },
    transaction?: Prisma.TransactionClient,
  ): Promise<AgentApprovalDto> {
    const inputHash = computeInputHash(params.input);
    const ttlSeconds = params.ttlSeconds ?? 3600; // Default 1 hour TTL
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const write = async (tx: Prisma.TransactionClient) => {
      if (params.actionId) {
        const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM agent_actions
          WHERE id = ${params.actionId}::uuid AND tenant_id = ${params.tenantId}::uuid
            AND agent_run_id = ${params.agentRunId}::uuid FOR UPDATE`;
        if (!rows.length)
          throw new ForbiddenException('Approval action does not belong to this run');
        const prior = await tx.agentApproval.findFirst({
          where: {
            tenantId: params.tenantId,
            actionId: params.actionId,
            agentRunId: params.agentRunId,
          },
        });
        if (prior) return prior;
      }
      const run = await tx.agentRun.findFirst({
        where: { id: params.agentRunId, tenantId: params.tenantId },
      });
      if (!run) throw new ForbiddenException('Approval run unavailable');
      const created = await tx.agentApproval.create({
        data: {
          tenantId: params.tenantId,
          agentRunId: params.agentRunId,
          actionId: params.actionId,
          toolName: params.toolName,
          input: params.input as Prisma.InputJsonValue,
          inputHash,
          riskLevel: params.riskLevel,
          status: 'PENDING',
          expiresAt,
        },
      });

      await tx.outboxEvent.create({
        data: {
          eventId: created.id,
          tenantId: params.tenantId,
          eventType: params.projectRestricted
            ? 'agent.approval.project_requested'
            : 'agent.approval.requested',
          aggregateType: 'AGENT',
          aggregateId: created.id,
          occurredAt: created.createdAt,
          payload: {
            approvalId: created.id,
            agentRunId: params.agentRunId,
            toolName: params.toolName,
            riskLevel: params.riskLevel,
          },
        },
      });
      return created;
    };
    const approval = transaction ? await write(transaction) : await this.prisma.$transaction(write);

    await this.auditService.record(
      {
        action: 'agent.approval_requested',
        tenantId: params.tenantId,
        actorUserId: params.actor.userId,
        targetType: 'AgentApproval',
        targetId: approval.id,
        metadata: {
          agentRunId: params.agentRunId,
          actionId: approval.actionId,
          toolName: params.toolName,
          riskLevel: params.riskLevel,
          inputHash,
          expiresAt: expiresAt.toISOString(),
        },
      },
      transaction,
    );

    return this.formatDto(approval);
  }

  /**
   * Retrieves an approval record within tenant boundaries, verifying freshness.
   */
  async getApproval(id: string, tenantId: string, actor?: ActorContext): Promise<AgentApprovalDto> {
    const approval = await this.prisma.agentApproval.findFirst({
      where: { id, tenantId, agentRun: agentRunVisibility(tenantId, actor) },
      include: { agentRun: { select: { projectId: true } } },
    });

    if (!approval) {
      throw new NotFoundException(`Approval request ${id} not found`);
    }

    const deferred =
      approval.actionId &&
      (await this.prisma.backgroundJob.findUnique({
        where: { tenantId_kind_key: { tenantId, kind: 'AGENT_START', key: approval.agentRunId } },
        select: { id: true },
      }));
    const executionMode = deferred ? 'DEFERRED' : 'MANUAL';

    // Auto-expire if past expiresAt
    if (approval.status === 'PENDING' && approval.expiresAt < new Date()) {
      const expired = await this.prisma.agentApproval.updateManyAndReturn({
        where: { id, tenantId, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      await this.auditService.record({
        action: 'agent.approval_expired',
        tenantId,
        targetType: 'AgentApproval',
        targetId: id,
        metadata: { expiresAt: approval.expiresAt.toISOString() },
      });
      return {
        ...this.formatDto(
          expired[0] ??
            (await this.prisma.agentApproval.findUniqueOrThrow({ where: { id, tenantId } })),
        ),
        executionMode,
        projectId: approval.agentRun.projectId,
      };
    }

    return { ...this.formatDto(approval), executionMode, projectId: approval.agentRun.projectId };
  }

  /**
   * Lists approval requests for a tenant with optional filtering.
   */
  async listApprovals(
    tenantId: string,
    filter?: Partial<PageOptions> & {
      q?: string;
      status?: AgentApprovalStatus;
      agentRunId?: string;
      limit?: number;
      offset?: number;
    },
    actor?: ActorContext,
  ): Promise<{ approvals: AgentApprovalDto[]; total: number; nextCursor: string | null }> {
    const where: Prisma.AgentApprovalWhereInput = {
      tenantId,
      agentRun: agentRunVisibility(tenantId, actor),
      ...(filter?.q?.trim()
        ? { toolName: { contains: filter.q.trim(), mode: 'insensitive' } }
        : {}),
      ...(filter?.status ? { status: filter.status } : {}),
      ...(filter?.agentRunId ? { agentRunId: filter.agentRunId } : {}),
    };

    // Auto-expire pending records past expiresAt in a single batch query
    await this.prisma.agentApproval.updateMany({
      where: {
        tenantId,
        status: 'PENDING',
        expiresAt: { lt: new Date() },
      },
      data: { status: 'EXPIRED' },
    });

    return this.prisma.$transaction(
      async (tx) => {
        const direction = sortDirection(filter ?? {});
        const [page, total] = await Promise.all([
          readPage(
            { ...filter, limit: filter?.limit ?? 50 },
            (id) => tx.agentApproval.findFirst({ where: { ...where, id }, select: { id: true } }),
            (paging) =>
              tx.agentApproval.findMany({
                where,
                ...paging,
                orderBy: [{ requestedAt: direction }, { id: direction }],
              }),
          ),
          tx.agentApproval.count({ where }),
        ]);
        return {
          approvals: page.items.map((rec) => this.formatDto(rec)),
          total,
          nextCursor: page.nextCursor,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  /**
   * Human authorization gate: Approves a pending action.
   * Enforces:
   * 1. Cross-tenant isolation
   * 2. Permission check ('agent.approve')
   * 3. Role hierarchy (CRITICAL risk requires ADMIN or OWNER)
   * 4. Expiration check
   * 5. State machine transition PENDING -> APPROVED
   */
  async approve(id: string, actor: ActorContext, tenant: TenantContext): Promise<AgentApprovalDto> {
    // 1. Cross-tenant boundary check
    const approval = await this.prisma.agentApproval.findFirst({
      where: {
        id,
        tenantId: tenant.tenantId,
        agentRun: agentRunVisibility(tenant.tenantId, actor),
      },
    });

    if (!approval) {
      throw new NotFoundException(`Approval request ${id} not found in tenant`);
    }

    // 2. Permission check
    const actorRole = actor.role ?? tenant.role;
    const hasPermission = hasApprovalPermission(actorRole);
    if (!hasPermission) {
      throw new ForbiddenException(
        `User ${actor.userId} with role '${actorRole}' lacks required 'agent.approve' permission`,
      );
    }

    // 3. Role Hierarchy for Risk Levels: CRITICAL risk requires ADMIN or OWNER
    if (approval.riskLevel === 'CRITICAL' && actorRole !== 'ADMIN' && actorRole !== 'OWNER') {
      throw new ForbiddenException(
        `CRITICAL risk actions require approval by an ADMIN or OWNER. Current role: '${actorRole}'`,
      );
    }

    // 4. Status validation
    if (approval.status !== 'PENDING') {
      throw new BadRequestException(
        `Approval request ${id} cannot be approved: current status is '${approval.status}'`,
      );
    }

    // 5. Freshness / Expiration check
    if (approval.expiresAt < new Date()) {
      await this.prisma.agentApproval.updateMany({
        where: { id, tenantId: tenant.tenantId, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      await this.auditService.record({
        action: 'agent.approval_expired',
        tenantId: tenant.tenantId,
        actorUserId: actor.userId,
        targetType: 'AgentApproval',
        targetId: id,
        metadata: { expiresAt: approval.expiresAt.toISOString() },
      });
      throw new BadRequestException(`Approval request ${id} has expired`);
    }

    // 6. Atomic transition to APPROVED
    await this.prisma.$transaction(async (tx) => {
      const updateResult = await tx.agentApproval.updateMany({
        where: {
          id,
          tenantId: tenant.tenantId,
          status: 'PENDING',
          expiresAt: { gt: new Date() },
        },
        data: {
          status: 'APPROVED',
          approvedBy: actor.userId,
          approvedAt: new Date(),
        },
      });

      if (updateResult.count === 0) {
        throw new BadRequestException(
          `Approval request ${id} is no longer pending or was concurrently modified`,
        );
      }

      if (approval.actionId) {
        const transitioned = await tx.agentAction.updateMany({
          where: {
            id: approval.actionId,
            tenantId: tenant.tenantId,
            agentRunId: approval.agentRunId,
            status: 'WAITING_APPROVAL',
          },
          data: {
            status: 'APPROVED',
            approvedBy: actor.userId,
            approvedAt: new Date(),
          },
        });
        // Standalone approvals have no execution continuation.
        if (transitioned.count) {
          const initial = await tx.backgroundJob.findUnique({
            where: {
              tenantId_kind_key: {
                tenantId: tenant.tenantId,
                kind: 'AGENT_START',
                key: approval.agentRunId,
              },
            },
          });
          if (initial)
            await tx.backgroundJob.createMany({
              skipDuplicates: true,
              data: {
                tenantId: tenant.tenantId,
                kind: 'AGENT_RESUME',
                key: id,
                scheduledAt: new Date(),
                payload: { runId: approval.agentRunId },
              },
            });
        }
      }
    });
    const updated = await this.prisma.agentApproval.findUniqueOrThrow({
      where: { id },
    });

    // 7. Append-only Audit Log
    await this.auditService.record({
      action: 'agent.approval_granted',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentApproval',
      targetId: id,
      metadata: {
        agentRunId: approval.agentRunId,
        actionId: approval.actionId,
        toolName: approval.toolName,
        riskLevel: approval.riskLevel,
        inputHash: approval.inputHash,
      },
    });

    return this.formatDto(updated);
  }

  /**
   * Human authorization gate: Rejects a pending action.
   */
  async reject(
    id: string,
    reason: string | undefined,
    actor: ActorContext,
    tenant: TenantContext,
  ): Promise<AgentApprovalDto> {
    const approval = await this.prisma.agentApproval.findFirst({
      where: {
        id,
        tenantId: tenant.tenantId,
        agentRun: agentRunVisibility(tenant.tenantId, actor),
      },
    });

    if (!approval) {
      throw new NotFoundException(`Approval request ${id} not found in tenant`);
    }

    const actorRole = actor.role ?? tenant.role;
    const hasPermission = hasApprovalPermission(actorRole);
    if (!hasPermission) {
      throw new ForbiddenException(
        `User ${actor.userId} with role '${actorRole}' lacks required 'agent.approve' permission`,
      );
    }

    if (approval.status !== 'PENDING') {
      throw new BadRequestException(
        `Approval request ${id} cannot be rejected: current status is '${approval.status}'`,
      );
    }

    if (approval.expiresAt < new Date()) {
      await this.prisma.agentApproval.updateMany({
        where: { id, tenantId: tenant.tenantId, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException(`Approval request ${id} has expired`);
    }

    const rejectionReason = reason ?? 'Rejected by human approver';
    await this.prisma.$transaction(async (tx) => {
      const updateResult = await tx.agentApproval.updateMany({
        where: {
          id,
          tenantId: tenant.tenantId,
          status: 'PENDING',
          expiresAt: { gt: new Date() },
        },
        data: {
          status: 'REJECTED',
          approvedBy: actor.userId,
          approvedAt: new Date(),
          rejectionReason,
        },
      });

      if (updateResult.count === 0) {
        throw new BadRequestException(
          `Approval request ${id} is no longer pending or was concurrently modified`,
        );
      }

      if (approval.actionId) {
        await tx.agentAction.updateMany({
          where: {
            id: approval.actionId,
            tenantId: tenant.tenantId,
            agentRunId: approval.agentRunId,
            status: 'WAITING_APPROVAL',
          },
          data: { status: 'REJECTED', rejectionReason },
        });
        await tx.agentRun.updateMany({
          where: {
            id: approval.agentRunId,
            tenantId: tenant.tenantId,
            status: 'WAITING_FOR_APPROVAL',
          },
          data: {
            status: 'CANCELLED',
            error: `Action ${approval.actionId} rejected: ${rejectionReason}`,
          },
        });
      }
    });
    const updated = await this.prisma.agentApproval.findUniqueOrThrow({
      where: { id },
    });

    await this.auditService.record({
      action: 'agent.approval_rejected',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'AgentApproval',
      targetId: id,
      metadata: {
        agentRunId: approval.agentRunId,
        actionId: approval.actionId,
        toolName: approval.toolName,
        rejectionReason,
      },
    });

    return this.formatDto(updated);
  }

  /**
   * Server-side Enforcement & Anti-Tamper/Anti-Replay Gate:
   * Validates approval authenticity, verifies input hash against tampering,
   * ensures no approval bypass, checks expiration, and transitions atomically to EXECUTED.
   */
  async verifyAndConsumeApproval(params: {
    approvalId: string;
    toolName: string;
    input: Record<string, unknown>;
    actor: ActorContext;
    tenant: TenantContext;
  }): Promise<AgentApprovalDto> {
    // 1. Cross-tenant verification
    const approval = await this.prisma.agentApproval.findFirst({
      where: {
        id: params.approvalId,
        tenantId: params.tenant.tenantId,
        agentRun: agentRunVisibility(params.tenant.tenantId, params.actor),
      },
      include: { agentRun: { select: { projectRestricted: true, projectId: true } } },
    });

    if (!approval) {
      throw new ForbiddenException(
        `Cross-tenant or invalid approval: Approval record ${params.approvalId} not found in tenant ${params.tenant.tenantId}`,
      );
    }

    // 2. State Verification: Prevent approval bypass
    if (approval.status === 'PENDING') {
      throw new ForbiddenException(
        `Approval bypass attempt: Action '${params.toolName}' requires human approval and is still PENDING`,
      );
    }
    if (approval.status === 'REJECTED') {
      throw new ForbiddenException(
        `Execution forbidden: Action '${params.toolName}' was explicitly REJECTED by approver`,
      );
    }
    if (approval.status === 'CANCELLED') {
      throw new ForbiddenException(
        `Execution forbidden: Approval for '${params.toolName}' has been CANCELLED`,
      );
    }
    if (approval.status === 'EXPIRED') {
      throw new BadRequestException(
        `Expired approval attempt: Approval for '${params.toolName}' has expired`,
      );
    }
    if (approval.status === 'EXECUTED') {
      throw new BadRequestException(
        `Replayed approval attempt: Approval ${params.approvalId} has already been executed`,
      );
    }

    // 3. Expiration verification at execution time
    if (approval.expiresAt < new Date()) {
      await this.prisma.agentApproval.updateMany({
        where: { id: params.approvalId, tenantId: params.tenant.tenantId, status: 'APPROVED' },
        data: { status: 'EXPIRED' },
      });
      await this.auditService.record({
        action: 'agent.approval_expired',
        tenantId: params.tenant.tenantId,
        actorUserId: params.actor.userId,
        targetType: 'AgentApproval',
        targetId: params.approvalId,
      });
      throw new BadRequestException(
        `Expired approval attempt: Approval ${params.approvalId} expired before execution`,
      );
    }

    // 4. Tool Name verification
    if (approval.toolName !== params.toolName) {
      throw new BadRequestException(
        `Tool mismatch: Approval is for tool '${approval.toolName}', but attempted execution is '${params.toolName}'`,
      );
    }

    // 5. Anti-Tampering Check: Recompute canonical input hash and verify
    const currentInputHash = computeInputHash(params.input);
    if (currentInputHash !== approval.inputHash) {
      await this.auditService.record({
        action: 'agent.approval_tamper_detected',
        tenantId: params.tenant.tenantId,
        actorUserId: params.actor.userId,
        targetType: 'AgentApproval',
        targetId: params.approvalId,
        metadata: {
          toolName: params.toolName,
          expectedHash: approval.inputHash,
          receivedHash: currentInputHash,
        },
      });

      this.logger.error(
        `Security Alert: Modified tool input detected for approval ${params.approvalId}! Expected hash: ${approval.inputHash}, Got: ${currentInputHash}`,
        ApprovalService.name,
      );

      throw new ForbiddenException(
        'Modified tool input detected: Execution input does not match approved parameters',
      );
    }

    // 6. Anti-Replay: Atomic transition to EXECUTED
    const updateResult = await this.prisma.agentApproval.updateMany({
      where: {
        id: params.approvalId,
        tenantId: params.tenant.tenantId,
        expiresAt: { gt: new Date() },
        agentRun: {
          tenantId: params.tenant.tenantId,
          status: { notIn: ['CANCELLED', 'EXPIRED', 'FAILED', 'COMPLETED'] },
        },
        approver: {
          status: 'ACTIVE',
          ...(approval.agentRun?.projectRestricted || approval.agentRun?.projectId
            ? {
                OR: [
                  {
                    memberships: {
                      some: {
                        tenantId: params.tenant.tenantId,
                        status: 'ACTIVE',
                        role: { in: ['OWNER', 'ADMIN'] },
                      },
                    },
                  },
                  ...(approval.agentRun.projectId
                    ? [
                        {
                          projectMembers: {
                            some: {
                              project: {
                                id: approval.agentRun.projectId,
                                tenantId: params.tenant.tenantId,
                                deletedAt: null,
                              },
                            },
                          },
                        },
                      ]
                    : []),
                ],
              }
            : {}),

          memberships: {
            some: {
              tenantId: params.tenant.tenantId,
              status: 'ACTIVE',
              role: {
                in:
                  approval.riskLevel === 'CRITICAL'
                    ? ['OWNER', 'ADMIN']
                    : ['OWNER', 'ADMIN', 'MANAGER'],
              },
            },
          },
        },
        status: 'APPROVED',
      },
      data: {
        status: 'EXECUTED',
      },
    });

    if (updateResult.count === 0) {
      throw new BadRequestException(
        `Replayed approval attempt: Approval ${params.approvalId} was already consumed or concurrently executed`,
      );
    }

    // 7. Audit Consumption
    await this.auditService.record({
      action: 'agent.approval_executed',
      tenantId: params.tenant.tenantId,
      actorUserId: params.actor.userId,
      targetType: 'AgentApproval',
      targetId: params.approvalId,
      metadata: {
        agentRunId: approval.agentRunId,
        actionId: approval.actionId,
        toolName: params.toolName,
        riskLevel: approval.riskLevel,
      },
    });

    const finalApproval = await this.prisma.agentApproval.findUniqueOrThrow({
      where: { id: params.approvalId },
    });

    return this.formatDto(finalApproval);
  }

  private formatDto(record: {
    id: string;
    tenantId: string;
    agentRunId: string;
    actionId: string | null;
    toolName: string;
    input: unknown;
    inputHash: string;
    riskLevel: string;
    status: string;
    requestedAt: Date;
    approvedBy: string | null;
    approvedAt: Date | null;
    expiresAt: Date;
    rejectionReason: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): AgentApprovalDto {
    return {
      id: record.id,
      tenantId: record.tenantId,
      agentRunId: record.agentRunId,
      actionId: record.actionId,
      toolName: record.toolName,
      input: record.input as Record<string, unknown>,
      inputHash: record.inputHash,
      riskLevel: record.riskLevel as ToolRiskLevel,
      status: record.status as AgentApprovalStatus,
      requestedAt: record.requestedAt.toISOString(),
      approvedBy: record.approvedBy,
      approvedAt: record.approvedAt?.toISOString() ?? null,
      expiresAt: record.expiresAt.toISOString(),
      rejectionReason: record.rejectionReason,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
