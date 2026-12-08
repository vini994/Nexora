import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService, type Prisma } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

export interface DailyDigestResult {
  hasContent: boolean;
  subject: string;
  html: string;
  text: string;
  unreadNotificationsCount: number;
  overdueTasksCount: number;
  pendingApprovalsCount: number;
}

export interface WeeklyProjectHealthSummaryResult {
  projectId: string;
  projectName: string;
  subject: string;
  html: string;
  text: string;
  healthScore: number;
  totalTasks: number;
  completedTasks: number;
  overdueTasks: number;
  activeRisksCount: number;
}

@Injectable()
export class DigestService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-notification-digests',
    level: 'info',
  });

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Compiles an aggregated daily briefing for a user.
   */
  async compileDailyDigest(
    tenantId: string,
    userId: string,
    date: Date = new Date(),
    timeZone = 'UTC',
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<DailyDigestResult> {
    const formattedDate = date.toLocaleDateString('en-US', {
      timeZone,
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });

    const membership = await db.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    });
    const privileged = membership?.role === 'OWNER' || membership?.role === 'ADMIN';
    const [unreadNotifications, overdueTasks, pendingApprovals] = await Promise.all([
      // 1. Unread notifications
      db.notification.findMany({
        where: {
          tenantId,
          userId,
          readAt: null,
          inApp: true,
          projectId: null,
          type: { notIn: ['DAILY_DIGEST', 'WEEKLY_PROJECT_HEALTH', 'BILLING_UPDATE'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),

      // 2. Overdue tasks assigned to or owned by the user
      db.task.findMany({
        where: {
          tenantId,
          deletedAt: null,
          status: { notIn: ['DONE', 'CANCELLED'] },
          dueDate: { lt: date },
          project: {
            tenantId,
            deletedAt: null,
            ...(privileged ? {} : { members: { some: { userId } } }),
          },
          OR: [{ assigneeId: userId }, { createdBy: userId }],
        },
        take: 10,
      }),

      // 3. Pending approvals waiting for human authorization
      db.agentApproval.findMany({
        where: {
          tenantId,
          status: 'PENDING',
          expiresAt: { gt: date },
          ...(privileged || membership?.role === 'MANAGER'
            ? {}
            : { agentRun: { userId, tenantId } }),
        },
        take: 5,
      }),
    ]);

    const hasContent =
      unreadNotifications.length > 0 || overdueTasks.length > 0 || pendingApprovals.length > 0;

    const subject = `Nexora Daily Digest — ${formattedDate}`;

    let html = `<h2>Nexora Daily Digest for ${formattedDate}</h2>`;
    let text = `Nexora Daily Digest for ${formattedDate}\n\n`;

    if (overdueTasks.length > 0) {
      html += `<h3>⚠️ Overdue Tasks (${overdueTasks.length})</h3><ul>`;
      text += `Overdue Tasks (${overdueTasks.length}):\n`;
      for (const t of overdueTasks) {
        html += `<li><strong>${t.title}</strong> (Due: ${t.dueDate ? t.dueDate.toISOString().slice(0, 10) : 'N/A'})</li>`;
        text += `- ${t.title} (Due: ${t.dueDate ? t.dueDate.toISOString().slice(0, 10) : 'N/A'})\n`;
      }
      html += `</ul>`;
    }

    if (pendingApprovals.length > 0) {
      html += `<h3>🛡️ Pending Approvals (${pendingApprovals.length})</h3><ul>`;
      text += `\nPending Approvals (${pendingApprovals.length}):\n`;
      for (const a of pendingApprovals) {
        html += `<li>Tool: <code>${a.toolName}</code> (Risk: ${a.riskLevel})</li>`;
        text += `- Tool: ${a.toolName} (Risk: ${a.riskLevel})\n`;
      }
      html += `</ul>`;
    }

    if (unreadNotifications.length > 0) {
      html += `<h3>📬 Recent Notifications (${unreadNotifications.length})</h3><ul>`;
      text += `\nRecent Notifications (${unreadNotifications.length}):\n`;
      for (const n of unreadNotifications.slice(0, 5)) {
        html += `<li><strong>${n.title}</strong>: ${n.body}</li>`;
        text += `- ${n.title}: ${n.body}\n`;
      }
      html += `</ul>`;
    }

    if (!hasContent) {
      html += `<p>All clear! No overdue tasks or pending approvals today.</p>`;
      text += `All clear! No overdue tasks or pending approvals today.\n`;
    }

    return {
      hasContent,
      subject,
      html,
      text,
      unreadNotificationsCount: unreadNotifications.length,
      overdueTasksCount: overdueTasks.length,
      pendingApprovalsCount: pendingApprovals.length,
    };
  }

  /**
   * Compiles an executive project health summary across tasks, risks, and milestones.
   */
  async compileWeeklyProjectHealthSummary(
    tenantId: string,
    projectId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<WeeklyProjectHealthSummaryResult> {
    const project = await db.project.findFirst({
      where: { id: projectId, tenantId, deletedAt: null },
    });

    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found in tenant`);
    }

    const [tasks, risks] = await Promise.all([
      db.task.findMany({
        where: { projectId, tenantId, deletedAt: null },
      }),
      db.meetingRisk.findMany({
        where: {
          tenantId,
          meeting: { tenantId, projectId, deletedAt: null },
          severity: { in: ['HIGH', 'CRITICAL'] },
        },
        take: 10,
      }),
    ]);

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'DONE').length;
    const now = new Date();
    const overdueTasks = tasks.filter(
      (t) => t.status !== 'DONE' && t.status !== 'CANCELLED' && t.dueDate && t.dueDate < now,
    ).length;

    const completionRate = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 100;
    const activeRisksCount = risks.length;

    // Deterministic health score computation (0-100)
    let healthScore = Math.round(completionRate);
    if (overdueTasks > 0) healthScore = Math.max(0, healthScore - overdueTasks * 10);
    if (activeRisksCount > 0) healthScore = Math.max(0, healthScore - activeRisksCount * 5);

    const subject = `Weekly Project Health Summary: ${project.name}`;

    const html = `
      <h2>Weekly Project Health Summary: ${project.name}</h2>
      <p><strong>Health Score:</strong> ${healthScore}/100</p>
      <p><strong>Task Progress:</strong> ${completedTasks} / ${totalTasks} (${completionRate.toFixed(1)}%)</p>
      <p><strong>Overdue Tasks:</strong> ${overdueTasks}</p>
      <p><strong>Active Identified Risks:</strong> ${activeRisksCount}</p>
    `;

    const text = `
Weekly Project Health Summary: ${project.name}
Health Score: ${healthScore}/100
Task Progress: ${completedTasks} / ${totalTasks} (${completionRate.toFixed(1)}%)
Overdue Tasks: ${overdueTasks}
Active Identified Risks: ${activeRisksCount}
    `.trim();

    return {
      projectId: project.id,
      projectName: project.name,
      subject,
      html,
      text,
      healthScore,
      totalTasks,
      completedTasks,
      overdueTasks,
      activeRisksCount,
    };
  }
}
