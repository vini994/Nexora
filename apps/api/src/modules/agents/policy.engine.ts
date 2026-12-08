import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  roleHasPermission,
  type ActorContext,
  type PermissionCode,
  type RoleCode,
  type TenantContext,
  type ToolRiskLevel,
} from '@nexora/contracts';
import { PrismaService, type Prisma } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import { ToolRegistry } from './tool.registry';
import type { AgentTool } from './tools/tool.interface';

export interface PolicyValidationResult {
  allowed: boolean;
  toolName: string;
  riskLevel: ToolRiskLevel;
  requiresApproval: boolean;
  actorRole: RoleCode;
  requiredPermission: PermissionCode;
  approverMinRole?: RoleCode;
  validatedInput: Record<string, unknown>;
  tool: AgentTool;
  resourceDetails?: {
    projectId?: string;
    taskId?: string;
    entityId?: string;
  };
  rejectionReason?: string;
}

@Injectable()
export class PolicyEngine {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-agent-policy-engine',
    level: 'info',
  });

  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Evaluates security policy across all 8 mandatory vectors before any tool execution:
   * 1. Tenant (tenant boundary & isolation)
   * 2. User (valid actor context)
   * 3. Role (actor role evaluation)
   * 4. Permission (RBAC permission enforcement)
   * 5. Resource (referenced entities existence & tenant ownership)
   * 6. Tool (registered in ToolRegistry, input schema validity & injection sanitization)
   * 7. Risk (LOW, MEDIUM, HIGH, CRITICAL)
   * 8. Approval requirement (server-side human-in-the-loop enforcement gate)
   */
  async evaluateAction(
    toolName: string,
    rawInput: Record<string, unknown>,
    actor: ActorContext,
    tenant: TenantContext,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<PolicyValidationResult> {
    // 1. Tenant Context Verification
    if (!tenant || !tenant.tenantId || typeof tenant.tenantId !== 'string') {
      throw new ForbiddenException('Invalid or missing tenant context');
    }

    // 2. User / Actor Context Verification
    if (!actor || !actor.userId || typeof actor.userId !== 'string') {
      throw new ForbiddenException('Invalid or missing actor user context');
    }

    // 3. Tool Registry Verification
    if (!this.toolRegistry.hasTool(toolName)) {
      throw new BadRequestException(`Unrecognized or unauthorized tool: '${toolName}'`);
    }
    const tool = this.toolRegistry.getTool(toolName);

    // 4. Role & RBAC Permission Check
    const membership = await db.membership.findFirst({
      where: {
        tenantId: tenant.tenantId,
        userId: actor.userId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        tenant: { status: 'ACTIVE' },
      },
      select: { role: true },
    });
    const actorRole = membership?.role;
    if (!actorRole) {
      throw new ForbiddenException(`User ${actor.userId} has no assigned role in tenant`);
    }

    const hasPermission = roleHasPermission(actorRole, tool.requiredPermission);
    if (!hasPermission) {
      this.logger.warn(
        `RBAC Violation: User ${actor.userId} (role: ${actorRole}) lacks required permission '${tool.requiredPermission}' for tool '${toolName}'`,
        PolicyEngine.name,
      );
      throw new ForbiddenException(
        `Insufficient permissions: User does not hold '${tool.requiredPermission}' required to execute '${toolName}'`,
      );
    }

    // 5. Security Inspection: Sanitize against SQL, shell command injection & prototype pollution
    this.inspectMaliciousPatterns(rawInput);

    // 6. Schema Validation via Tool's Zod Schema
    const parseResult = tool.inputSchema.safeParse(rawInput);
    if (!parseResult.success) {
      const errorMsg = parseResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join(', ');
      throw new BadRequestException(`Invalid tool input for '${toolName}': ${errorMsg}`);
    }
    const validatedInput = parseResult.data;

    // 7. Resource & Tenant Boundary Enforcement for Referenced Entities
    const resourceDetails = await this.verifyTenantBoundary(
      toolName,
      validatedInput,
      tenant.tenantId,
      actor.userId,
      actorRole,
      db,
    );

    // 8. Risk Level & Approval Requirement Evaluation
    const riskLevel: ToolRiskLevel = tool.riskLevel;
    const requiresApproval =
      tool.requiresApproval || riskLevel === 'HIGH' || riskLevel === 'CRITICAL';

    // CRITICAL risk requires approval by ADMIN or OWNER
    const approverMinRole: RoleCode | undefined = riskLevel === 'CRITICAL' ? 'ADMIN' : undefined;

    return {
      allowed: true,
      toolName,
      riskLevel,
      requiresApproval,
      actorRole,
      requiredPermission: tool.requiredPermission,
      approverMinRole,
      validatedInput,
      tool,
      resourceDetails,
    };
  }

  /**
   * Enforces that referenced entities (projectId, taskId, etc.) belong to the executing tenant.
   * Prevents cross-tenant parameter tampering or resource hijacking.
   */
  private async verifyTenantBoundary(
    toolName: string,
    input: Record<string, unknown>,
    tenantId: string,
    userId: string,
    role: RoleCode,
    db: Prisma.TransactionClient,
  ): Promise<{ projectId?: string; taskId?: string; entityId?: string }> {
    const details: { projectId?: string; taskId?: string; entityId?: string } = {};

    const roles =
      toolName === 'delete_project'
        ? (['OWNER'] as const)
        : toolName === 'search_workspace'
          ? (['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const)
          : toolName === 'create_comment'
            ? (['OWNER', 'EDITOR', 'COMMENTER'] as const)
            : (['OWNER', 'EDITOR'] as const);
    const projectScope = {
      tenantId,
      deletedAt: null,
      ...(role === 'ADMIN' || role === 'OWNER'
        ? {}
        : {
            members: { some: { userId, role: { in: [...roles] } } },
          }),
    };
    if (typeof input.assigneeId === 'string') {
      const assignee = await db.membership.findFirst({
        where: { tenantId, userId: input.assigneeId, status: 'ACTIVE', user: { status: 'ACTIVE' } },
      });
      if (!assignee) throw new ForbiddenException('Assignee is not an active tenant member');
    }

    if (typeof input.projectId === 'string' && input.projectId) {
      const project = await db.project.findFirst({
        where: { id: input.projectId, ...projectScope },
      });
      if (!project) {
        throw new ForbiddenException(
          `Cross-tenant access violation: Project ${input.projectId} does not exist in tenant ${tenantId}`,
        );
      }
      details.projectId = input.projectId;
    }

    if (typeof input.taskId === 'string' && input.taskId) {
      const task = await db.task.findFirst({
        where: { id: input.taskId, tenantId, deletedAt: null, project: projectScope },
      });
      if (!task) {
        throw new ForbiddenException(
          `Cross-tenant access violation: Task ${input.taskId} does not exist in tenant ${tenantId}`,
        );
      }
      details.taskId = input.taskId;
    }

    if (
      toolName === 'create_comment' &&
      typeof input.entityId === 'string' &&
      input.entityType === 'TASK'
    ) {
      const task = await db.task.findFirst({
        where: { id: input.entityId, tenantId, deletedAt: null, project: projectScope },
      });
      if (!task) {
        throw new ForbiddenException(
          `Cross-tenant access violation: Task ${input.entityId} does not exist in tenant ${tenantId}`,
        );
      }
      details.entityId = input.entityId;
    }

    if (
      toolName === 'create_comment' &&
      typeof input.entityId === 'string' &&
      input.entityType !== 'TASK'
    ) {
      const where = { id: input.entityId, tenantId, deletedAt: null };
      const target =
        input.entityType === 'DOCUMENT'
          ? await db.document.findFirst({ where: { ...where, project: projectScope } })
          : input.entityType === 'MEETING'
            ? await db.meeting.findFirst({
                where: { ...where, OR: [{ projectId: null }, { project: projectScope }] },
              })
            : await db.project.findFirst({ where: { ...where, ...projectScope } });
      if (!target) throw new ForbiddenException('Comment target is inaccessible');
      details.entityId = input.entityId;
    }

    return details;
  }

  /**
   * Detects and blocks malicious payloads attempting SQL injection, shell escapes, or prototype pollution.
   */
  public inspectMaliciousPatterns(input: Record<string, unknown>): void {
    const serialized = JSON.stringify(input);

    // Block prototype pollution
    if (
      serialized.includes('__proto__') ||
      serialized.includes('constructor') ||
      serialized.includes('prototype')
    ) {
      throw new BadRequestException('Malicious input detected: Prototype pollution attempt');
    }

    // Block SQL injection patterns
    const sqlInjectionPatterns = [
      /;\s*DROP\s+TABLE/i,
      /;\s*DELETE\s+FROM/i,
      /UNION\s+SELECT/i,
      /;\s*TRUNCATE/i,
      /OR\s+1\s*=\s*1/i,
      /--\s*$/m,
    ];
    for (const pattern of sqlInjectionPatterns) {
      if (pattern.test(serialized)) {
        throw new BadRequestException('Malicious input detected: SQL injection pattern identified');
      }
    }

    // Block shell execution attempts
    const shellInjectionPatterns = [
      /;\s*(?:rm|shutdown|curl|wget|nc|netcat|bash|sh|zsh|python|perl|ruby|node|cat|chmod|chown)\b/i,
      /\|\s*(?:bash|sh|zsh|nc|netcat|curl|wget)\b/i,
      /&&\s*(?:rm|shutdown|curl|wget|nc|netcat|bash|sh|cat)\b/i,
      /`[^`]*`/s,
      /\$\([^)]*\)/s,
    ];
    for (const pattern of shellInjectionPatterns) {
      if (pattern.test(serialized)) {
        throw new BadRequestException('Malicious input detected: Shell command execution attempt');
      }
    }
  }
}
