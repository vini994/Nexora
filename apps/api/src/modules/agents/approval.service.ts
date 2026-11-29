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
  async createApproval(params: {
    tenantId: string;
    agentRunId: string;
    actionId?: string;
    toolName: string;
    input: Record<string, unknown>;
    riskLevel: ToolRiskLevel;
    ttlSeconds?: number;
    actor: ActorContext;
  }): Promise<AgentApprovalDto> {
    const inputHash = computeInputHash(params.input);
    const ttlSeconds = params.ttlSeconds ?? 3600; // Default 1 hour TTL
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const approval = await this.prisma.agentApproval.create({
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

    await this.auditService.record({
      action: 'agent.approval_requested',
      tenantId: params.tenantId,
      actorUserId: params.actor.userId,
      targetType: 'AgentApproval',
      targetId: approval.id,
      metadata: {
        agentRunId: params.agentRunId,
        toolName: params.toolName,
        riskLevel: params.riskLevel,
        inputHash,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return this.formatDto(approval);
  }

  /**
   * Retrieves an approval record within tenant boundaries, verifying freshness.
   */
  async getApproval(id: string, tenantId: string): Promise<AgentApprovalDto> {
    const approval = await this.prisma.agentApproval.findFirst({
      where: { id, tenantId },
    });

    if (!approval) {
      throw new NotFoundException(`Approval request ${id} not found`);
    }

    // Auto-expire if past expiresAt
    if (approval.status === 'PENDING' && approval.expiresAt < new Date()) {
      const expired = await this.prisma.agentApproval.update({
        where: { id },
        data: { status: 'EXPIRED' },
      });
      await this.auditService.record({
        action: 'agent.approval_expired',
        tenantId,
        targetType: 'AgentApproval',
        targetId: id,
        metadata: { expiresAt: approval.expiresAt.toISOString() },
      });
      return this.formatDto(expired);
    }

    return this.formatDto(approval);
  }

  /**
   * Lists approval requests for a tenant with optional filtering.
   */
  async listApprovals(
    tenantId: string,
    filter?: {
      status?: AgentApprovalStatus;
      agentRunId?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<{ approvals: AgentApprovalDto[]; total: number }> {
    const where: Prisma.AgentApprovalWhereInput = {
      tenantId,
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

    const [records, total] = await Promise.all([
      this.prisma.agentApproval.findMany({
        where,
        orderBy: { requestedAt: 'desc' },
        take: filter?.limit ?? 50,
        skip: filter?.offset ?? 0,
      }),
      this.prisma.agentApproval.count({ where }),
    ]);

    return { approvals: records.map((rec) => this.formatDto(rec)), total };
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
      where: { id, tenantId: tenant.tenantId },
    });

    if (!approval) {
      throw new NotFoundException(`Approval request ${id} not found in tenant`);
    }

    // 2. Permission check
    const actorRole = actor.role ?? tenant.role;
    const hasPermission = roleHasPermission(actorRole, 'agent.approve');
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
      await this.prisma.agentApproval.update({
        where: { id },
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
    const updateResult = await this.prisma.agentApproval.updateMany({
      where: {
        id,
        tenantId: tenant.tenantId,
        status: 'PENDING',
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
      await this.prisma.agentAction.updateMany({
        where: { id: approval.actionId, status: 'WAITING_APPROVAL' },
        data: {
          status: 'APPROVED',
          approvedBy: actor.userId,
          approvedAt: new Date(),
        },
      });
    }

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
      where: { id, tenantId: tenant.tenantId },
    });

    if (!approval) {
      throw new NotFoundException(`Approval request ${id} not found in tenant`);
    }

    const actorRole = actor.role ?? tenant.role;
    const hasPermission = roleHasPermission(actorRole, 'agent.approve');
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
      await this.prisma.agentApproval.update({
        where: { id },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException(`Approval request ${id} has expired`);
    }

    const rejectionReason = reason ?? 'Rejected by human approver';
    const updateResult = await this.prisma.agentApproval.updateMany({
      where: {
        id,
        tenantId: tenant.tenantId,
        status: 'PENDING',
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
      await this.prisma.agentAction.updateMany({
        where: { id: approval.actionId, status: 'WAITING_APPROVAL' },
        data: { status: 'REJECTED', rejectionReason },
      });
      await this.prisma.agentRun.updateMany({
        where: { id: approval.agentRunId, status: 'WAITING_FOR_APPROVAL' },
        data: {
          status: 'CANCELLED',
          error: `Action ${approval.actionId} rejected: ${rejectionReason}`,
        },
      });
    }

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
      },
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
      await this.prisma.agentApproval.update({
        where: { id: params.approvalId },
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
