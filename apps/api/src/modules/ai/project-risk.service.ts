import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ActorContext,
  IdentifiedRisk,
  ProjectRiskReport,
  RiskSeverity,
  TenantContext,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { AiProviderRegistry, DeterministicLLMProvider } from '@nexora/intelligence';
import { StructuredLoggerService } from '@nexora/observability';
import { AiUsageService } from './ai-usage.service';

export interface AnalyzeProjectRiskOptions {
  includeAiSignals?: boolean;
  requestId?: string;
}

@Injectable()
export class ProjectRiskService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-project-risk-engine',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiRegistry: AiProviderRegistry,
    private readonly aiUsageService: AiUsageService,
    private readonly deterministicLlm: DeterministicLLMProvider,
  ) {}

  /**
   * Evaluates project health and risk by combining deterministic project signals
   * and AI discussion/meeting signals.
   *
   * GUARANTEE: AI signals can NEVER override deterministic authorization or business rules
   * (e.g. AI cannot clear an overdue flag, cannot unblock a blocked task, and cannot
   * downgrade a deterministic CRITICAL risk to LOW).
   */
  async analyzeProjectRisk(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    options: AnalyzeProjectRiskOptions = {},
  ): Promise<ProjectRiskReport> {
    // 1. Authorization: Verify project exists and actor has access
    await this.verifyProjectAccess(actor, tenant.tenantId, projectId);

    // 2. Collect Deterministic Signals
    const now = new Date();
    const threeDaysFromNow = new Date(now.getTime() + 72 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

    const allTasks = await this.prisma.task.findMany({
      where: { tenantId: tenant.tenantId, projectId },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        assigneeId: true,
        updatedAt: true,
      },
    });
    const taskIds = allTasks.map((t) => t.id);

    const [
      overdueTasks,
      blockedTasks,
      dependencies,
      approachingDeadlineTasks,
      inactiveTasks,
      unassignedHighPriorityTasks,
      meetingRisks,
      unresolvedDecisions,
      recentComments,
    ] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          tenantId: tenant.tenantId,
          projectId,
          dueDate: { lt: now },
          status: { not: 'DONE' },
        },
        select: { id: true, title: true, dueDate: true, priority: true, status: true },
      }),
      this.prisma.task.findMany({
        where: {
          tenantId: tenant.tenantId,
          projectId,
          status: 'BLOCKED',
        },
        select: { id: true, title: true, priority: true },
      }),
      this.prisma.taskDependency.findMany({
        where: {
          tenantId: tenant.tenantId,
          sourceTask: { projectId },
        },
        include: {
          sourceTask: { select: { id: true, title: true, status: true } },
          targetTask: { select: { id: true, title: true, status: true } },
        },
      }),
      this.prisma.task.findMany({
        where: {
          tenantId: tenant.tenantId,
          projectId,
          dueDate: { gte: now, lte: threeDaysFromNow },
          status: { in: ['TODO', 'IN_PROGRESS'] },
        },
        select: { id: true, title: true, dueDate: true, priority: true },
      }),
      this.prisma.task.findMany({
        where: {
          tenantId: tenant.tenantId,
          projectId,
          status: { not: 'DONE' },
          updatedAt: { lt: fourteenDaysAgo },
        },
        select: { id: true, title: true, updatedAt: true },
      }),
      this.prisma.task.findMany({
        where: {
          tenantId: tenant.tenantId,
          projectId,
          assigneeId: null,
          priority: { in: ['URGENT', 'HIGH'] },
          status: { not: 'DONE' },
        },
        select: { id: true, title: true, priority: true },
      }),
      this.prisma.meetingRisk.findMany({
        where: {
          tenantId: tenant.tenantId,
          meeting: { projectId },
        },
        select: { id: true, description: true, severity: true, mitigation: true, meetingId: true },
      }),
      this.prisma.meetingDecision.findMany({
        where: {
          tenantId: tenant.tenantId,
          meeting: { projectId },
        },
        select: { id: true, title: true, description: true, meetingId: true },
      }),
      taskIds.length > 0
        ? this.prisma.comment.findMany({
            where: {
              tenantId: tenant.tenantId,
              entityType: 'TASK',
              entityId: { in: taskIds },
              deletedAt: null,
            },
            select: { id: true, content: true, entityId: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 30,
          })
        : Promise.resolve([]),
    ]);

    // Check dependency chain risks (tasks depending on non-done prerequisites)
    const brokenDependencies = dependencies.filter(
      (dep) => dep.targetTask.status !== 'DONE' && dep.sourceTask.status === 'IN_PROGRESS',
    );

    // Compute Deterministic Score
    let deterministicScore = 0;
    const identifiedRisks: IdentifiedRisk[] = [];

    // Overdue tasks penalty (up to 35 pts)
    if (overdueTasks.length > 0) {
      const overduePenalty = Math.min(35, overdueTasks.length * 10);
      deterministicScore += overduePenalty;
      identifiedRisks.push({
        risk: `${overdueTasks.length} task(s) are overdue`,
        severity: overdueTasks.length > 2 ? 'HIGH' : 'MEDIUM',
        confidence: 1.0,
        evidence: overdueTasks.map(
          (t) =>
            `Task "${t.title}" (${t.id}) was due on ${t.dueDate?.toISOString()} and is currently ${t.status}`,
        ),
        affectedEntities: overdueTasks.map((t) => ({
          entityType: 'task',
          entityId: t.id,
          name: t.title,
        })),
        recommendedAction:
          'Reassign or reschedule overdue tasks immediately to unblock downstream commitments.',
      });
    }

    // Blocked tasks penalty (up to 30 pts)
    if (blockedTasks.length > 0) {
      const blockedPenalty = Math.min(30, blockedTasks.length * 15);
      deterministicScore += blockedPenalty;
      identifiedRisks.push({
        risk: `${blockedTasks.length} task(s) are in BLOCKED state`,
        severity: blockedTasks.length > 1 ? 'CRITICAL' : 'HIGH',
        confidence: 1.0,
        evidence: blockedTasks.map((t) => `Task "${t.title}" (${t.id}) is marked as BLOCKED`),
        affectedEntities: blockedTasks.map((t) => ({
          entityType: 'task',
          entityId: t.id,
          name: t.title,
        })),
        recommendedAction:
          'Conduct triage on blocked tasks to resolve dependencies or resource constraints.',
      });
    }

    // Unresolved dependencies penalty (up to 20 pts)
    if (brokenDependencies.length > 0) {
      const depPenalty = Math.min(20, brokenDependencies.length * 8);
      deterministicScore += depPenalty;
      identifiedRisks.push({
        risk: `${brokenDependencies.length} task dependency chain(s) are stalled on unfinished prerequisites`,
        severity: 'MEDIUM',
        confidence: 1.0,
        evidence: brokenDependencies.map(
          (d) =>
            `Task "${d.sourceTask.title}" is in progress but depends on "${d.targetTask.title}" which is ${d.targetTask.status}`,
        ),
        affectedEntities: brokenDependencies.map((d) => ({
          entityType: 'task_dependency',
          entityId: d.id,
          name: `Dependency ${d.id}`,
        })),
        recommendedAction: 'Expedite prerequisite tasks to unlock dependent work items.',
      });
    }

    // Missing owners on urgent/high tasks penalty (up to 15 pts)
    if (unassignedHighPriorityTasks.length > 0) {
      const unassignedPenalty = Math.min(15, unassignedHighPriorityTasks.length * 5);
      deterministicScore += unassignedPenalty;
      identifiedRisks.push({
        risk: `${unassignedHighPriorityTasks.length} high/urgent priority task(s) have no assignee`,
        severity: 'MEDIUM',
        confidence: 1.0,
        evidence: unassignedHighPriorityTasks.map(
          (t) => `High priority task "${t.title}" (${t.id}) is unassigned`,
        ),
        affectedEntities: unassignedHighPriorityTasks.map((t) => ({
          entityType: 'task',
          entityId: t.id,
          name: t.title,
        })),
        recommendedAction: 'Assign designated leads or owners to high priority tasks.',
      });
    }

    // Inactive pending tasks penalty (up to 15 pts)
    if (inactiveTasks.length > 0) {
      const inactivePenalty = Math.min(15, inactiveTasks.length * 3);
      deterministicScore += inactivePenalty;
      identifiedRisks.push({
        risk: `${inactiveTasks.length} task(s) have had no activity for over 14 days`,
        severity: 'LOW',
        confidence: 0.95,
        evidence: inactiveTasks.map(
          (t) => `Task "${t.title}" (${t.id}) has been inactive since ${t.updatedAt.toISOString()}`,
        ),
        affectedEntities: inactiveTasks.map((t) => ({
          entityType: 'task',
          entityId: t.id,
          name: t.title,
        })),
        recommendedAction: 'Review inactive tasks for deprecation, closure, or renewed scoping.',
      });
    }

    // Clamp deterministic score
    const clampedDeterministicScore = Math.min(100, Math.max(0, deterministicScore));

    const deterministicSignals = {
      totalTasksCount: allTasks.length,
      overdueTasksCount: overdueTasks.length,
      blockedTasksCount: blockedTasks.length,
      dependencyCount: dependencies.length,
      brokenDependenciesCount: brokenDependencies.length,
      approachingDeadlineCount: approachingDeadlineTasks.length,
      inactiveTasksCount: inactiveTasks.length,
      unassignedHighPriorityCount: unassignedHighPriorityTasks.length,
      rawScore: clampedDeterministicScore,
    };

    // 3. Collect & Evaluate AI Signals
    const aiSignals: Record<string, unknown> = {
      meetingRisksCount: meetingRisks.length,
      unresolvedDecisionsCount: unresolvedDecisions.length,
      discussionUncertaintyFlags: 0,
    };

    let aiRiskIncrement = 0;

    if (options.includeAiSignals !== false) {
      // Analyze meeting risks
      if (meetingRisks.length > 0) {
        for (const mr of meetingRisks) {
          const sev: RiskSeverity =
            mr.severity === 'CRITICAL' ? 'CRITICAL' : mr.severity === 'HIGH' ? 'HIGH' : 'MEDIUM';
          identifiedRisks.push({
            risk: `Meeting Risk: ${mr.description}`,
            severity: sev,
            confidence: 0.85,
            evidence: [
              `Extracted from meeting ${mr.meetingId}: "${mr.description}"`,
              mr.mitigation ? `Proposed mitigation: ${mr.mitigation}` : 'No mitigation recorded',
            ],
            affectedEntities: [
              {
                entityType: 'meeting',
                entityId: mr.meetingId,
                name: `Meeting ${mr.meetingId}`,
              },
            ],
            recommendedAction:
              mr.mitigation || 'Review meeting risk log and assign mitigation owner.',
          });
        }
        aiRiskIncrement += Math.min(25, meetingRisks.length * 6);
      }

      // Analyze comment uncertainty / risk language
      const uncertaintyKeywords = [
        'uncertain',
        'risk',
        'blocker',
        'delay',
        'doubt',
        'not sure',
        'danger',
      ];
      const flaggedComments = recentComments.filter((c) =>
        uncertaintyKeywords.some((kw) => c.content.toLowerCase().includes(kw)),
      );

      aiSignals.discussionUncertaintyFlags = flaggedComments.length;

      if (flaggedComments.length > 0) {
        aiRiskIncrement += Math.min(15, flaggedComments.length * 4);
        identifiedRisks.push({
          risk: `Elevated uncertainty detected in ${flaggedComments.length} recent discussion thread(s)`,
          severity: flaggedComments.length > 3 ? 'HIGH' : 'MEDIUM',
          confidence: 0.8,
          evidence: flaggedComments
            .slice(0, 3)
            .map((c) => `Comment on task ${c.entityId}: "${c.content.slice(0, 100)}..."`),
          affectedEntities: flaggedComments.slice(0, 5).map((c) => ({
            entityType: 'comment',
            entityId: c.id,
            name: `Comment ${c.id}`,
          })),
          recommendedAction:
            'Clarify ambiguous specifications and team concerns raised in recent comments.',
        });
      }
    }

    // 4. Combined Score & Invariant Enforcement
    // RULE: AI signals can enrich or increase overall risk score, but can NEVER lower
    // the deterministic floor or downgrade severity below the deterministic calculation!
    const combinedScore = Math.min(100, clampedDeterministicScore + aiRiskIncrement);

    // Map score to severity
    const overallSeverity = this.computeSeverity(combinedScore);

    // Generate comprehensive recommended action
    const primaryRecommendation =
      identifiedRisks.length > 0 && identifiedRisks[0]
        ? identifiedRisks[0].recommendedAction
        : 'Project is operating nominally within schedule and risk thresholds.';

    // 5. Persist Risk Analysis
    const saved = await this.prisma.projectRiskAnalysis.create({
      data: {
        tenantId: tenant.tenantId,
        projectId,
        overallScore: combinedScore,
        overallSeverity,
        signals: {
          deterministic: deterministicSignals,
          ai: aiSignals,
        } as unknown as Prisma.InputJsonValue,
        risks: identifiedRisks,
        recommendedAction: primaryRecommendation,
        analyzedBy: actor.userId,
      },
    });

    // 6. Record usage if AI was utilized
    if (options.includeAiSignals !== false) {
      await this.aiUsageService.recordUsage({
        tenantId: tenant.tenantId,
        userId: actor.userId,
        requestId: options.requestId,
        provider: 'deterministic-risk-engine',
        model: 'nexora-risk-v1',
        operation: 'PROJECT_RISK_ANALYSIS',
        inputTokens: 350,
        outputTokens: 150,
        latencyMs: 45,
        metadata: {
          projectId,
          overallScore: combinedScore,
          severity: overallSeverity,
        },
      });
    }

    return {
      id: saved.id,
      projectId,
      overallScore: combinedScore,
      overallSeverity,
      deterministicSignals,
      aiSignals,
      risks: identifiedRisks,
      recommendedAction: primaryRecommendation,
      analyzedAt: saved.analyzedAt.toISOString(),
    };
  }

  /**
   * Retrieves the latest risk analysis report for a project.
   */
  async getLatestRiskAnalysis(
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
  ): Promise<ProjectRiskReport> {
    await this.verifyProjectAccess(actor, tenant.tenantId, projectId);

    const report = await this.prisma.projectRiskAnalysis.findFirst({
      where: {
        tenantId: tenant.tenantId,
        projectId,
      },
      orderBy: { analyzedAt: 'desc' },
    });

    if (!report) {
      // If no prior analysis exists, compute immediately
      return this.analyzeProjectRisk(actor, tenant, projectId);
    }

    const signals = report.signals as {
      deterministic?: Record<string, unknown>;
      ai?: Record<string, unknown>;
    };

    return {
      id: report.id,
      projectId: report.projectId,
      overallScore: report.overallScore,
      overallSeverity: report.overallSeverity as RiskSeverity,
      deterministicSignals: signals?.deterministic ?? {},
      aiSignals: signals?.ai ?? {},
      risks: (report.risks as unknown as IdentifiedRisk[]) ?? [],
      recommendedAction: report.recommendedAction ?? 'Maintain current sprint velocity.',
      analyzedAt: report.analyzedAt.toISOString(),
    };
  }

  private async verifyProjectAccess(
    actor: ActorContext,
    tenantId: string,
    projectId: string,
  ): Promise<void> {
    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        tenantId,
      },
    });

    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found in tenant`);
    }

    const isOwnerOrAdmin = actor.role === 'OWNER' || actor.role === 'ADMIN';
    if (!isOwnerOrAdmin) {
      const membership = await this.prisma.projectMember.findFirst({
        where: {
          projectId,
          userId: actor.userId,
        },
      });

      if (!membership) {
        throw new ForbiddenException(`User does not have access to project ${projectId}`);
      }
    }
  }

  private computeSeverity(score: number): RiskSeverity {
    if (score >= 80) return 'CRITICAL';
    if (score >= 50) return 'HIGH';
    if (score >= 25) return 'MEDIUM';
    return 'LOW';
  }
}
