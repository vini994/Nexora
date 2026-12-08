import { Injectable } from '@nestjs/common';
import {
  ProjectExecutionPlanSchema,
  type IdentifiedRisk,
  type WorkspaceImpact,
} from '@nexora/contracts';
import { BackgroundJobsService, PrismaService, type JobClaim, type Prisma } from '@nexora/database';
import { PermanentError } from '@nexora/events';
import { ProjectRiskService } from '../ai/project-risk.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DuplicatesService, type DuplicateItem } from './duplicates.service';
import { estimateImpact } from './impact';

interface Signal {
  kind: 'BLOCKER' | 'DECISION' | 'DELAY' | 'COMMITMENT' | 'DEPENDENCY';
  classification: 'CONFIRMED' | 'INFERRED';
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  entityType: string;
  entityId: string;
  taskId?: string;
  text?: string;
  delayHours?: number;
  priorDueDate?: string;
}
interface Finding {
  key: string;
  kind: string;
  details: Prisma.InputJsonObject;
}
const open = { notIn: ['DONE', 'CANCELLED'] as ('DONE' | 'CANCELLED')[] };
const reported = /\b(delay(?:ed|s)?|blocked|blocker|slipp(?:ed|ing)|behind schedule)\b/i;
const positive =
  /\b(no|not|never|resolved|unblocked)\b.{0,18}\b(delay(?:ed|s)?|blocked|blocker)\b/i;
const day = 86400000;
const maxTasks = 1000;

@Injectable()
export class IntelligenceRecomputeService {
  constructor(
    private readonly db: PrismaService,
    private readonly jobs: BackgroundJobsService,
    private readonly risk: ProjectRiskService,
    private readonly duplicates: DuplicatesService,
    private readonly notifications: NotificationsService,
  ) {}

  async execute(job: JobClaim) {
    const { projectId } = job.payload as { projectId?: string };
    if (!projectId) throw new PermanentError('Project is required');
    const tenantId = job.tenantId;
    const project = await this.db.project.findFirst({
      where: { id: projectId, tenantId, deletedAt: null, tenant: { status: 'ACTIVE' } },
      include: { tenant: true },
    });
    if (!project) return this.jobs.complete(job, async () => ({ skipped: true }));
    const member = await this.db.membership.findFirst({
      where: {
        tenantId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        OR: [
          { role: { in: ['OWNER', 'ADMIN'] } },
          { user: { projectMembers: { some: { projectId } } } },
        ],
      },
      include: { user: true },
    });
    if (!member) return this.jobs.complete(job, async () => ({ skipped: true }));
    const actor = {
      userId: member.userId,
      name: member.user.name,
      email: member.user.email,
      role: member.role,
      tenantId,
    };
    const tenant = {
      tenantId,
      role: member.role,
      name: project.tenant.name,
      slug: project.tenant.slug,
    };
    const state = await this.db.workspaceIntelligence.upsert({
      where: { projectId },
      create: { projectId, tenantId },
      update: {},
    });
    const revision = state.revision;
    const now = new Date();
    const [rows, edges, meetings, documents, plan, external, integrations] = await Promise.all([
      this.db.task.findMany({
        where: { tenantId, projectId, deletedAt: null, status: open },
        orderBy: { id: 'asc' },
        take: maxTasks + 1,
      }),
      this.db.taskDependency.findMany({
        where: {
          tenantId,
          sourceTask: { tenantId, projectId, deletedAt: null, status: open },
          targetTask: { tenantId, projectId, deletedAt: null, status: open },
        },
        orderBy: { id: 'asc' },
        take: 5001,
      }),
      this.db.meeting.findMany({
        where: { tenantId, projectId, deletedAt: null },
        orderBy: { updatedAt: 'desc' },
        take: 30,
        include: {
          decisions: { where: { tenantId }, take: 12 },
          actionItems: { where: { tenantId, status: 'PENDING' }, take: 12 },
        },
      }),
      this.db.document.findMany({
        where: { tenantId, projectId, deletedAt: null, status: 'PROCESSED' },
        orderBy: { updatedAt: 'desc' },
        take: 12,
        include: {
          chunks: {
            where: { tenantId },
            select: { content: true },
            orderBy: { chunkIndex: 'asc' },
            take: 2,
          },
        },
      }),
      this.db.projectPlan.findFirst({
        where: {
          tenantId,
          appliedVersion: { not: null },
          result: { path: ['projectId'], equals: projectId },
        },
      }),
      this.db.workspaceSignal.findMany({
        where: { tenantId, projectId, occurredAt: { gte: new Date(now.getTime() - 30 * day) } },
        orderBy: { occurredAt: 'desc' },
        take: 100,
      }),
      this.db.integration.findMany({
        where: {
          tenantId,
          status: 'CONNECTED',
          metadata: { path: ['intelligenceProjectId'], equals: projectId },
        },
        select: { id: true, provider: true, metadata: true },
      }),
    ]);
    const incomplete = rows.length > maxTasks || edges.length > 5000;
    const tasks = rows.slice(0, maxTasks);
    const taskIndex = new Map(tasks.map((task) => [task.id, task]));
    const scopedEdges = edges
      .slice(0, 5000)
      .filter((edge) => taskIndex.has(edge.sourceTaskId) && taskIndex.has(edge.targetTaskId));
    const [comments, calendar] = await Promise.all([
      this.db.comment.findMany({
        where: {
          tenantId,
          deletedAt: null,
          updatedAt: { gte: new Date(now.getTime() - 30 * day) },
          OR: [
            { entityType: 'TASK', entityId: { in: [...taskIndex.keys()] } },
            { entityType: 'PROJECT', entityId: projectId },
            { entityType: 'MEETING', entityId: { in: meetings.map((row) => row.id) } },
            { entityType: 'DOCUMENT', entityId: { in: documents.map((row) => row.id) } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
      this.db.calendarEvent.findMany({
        where: {
          tenantId,
          integrationId: {
            in: integrations
              .filter((row) => row.provider === 'GOOGLE_CALENDAR')
              .map((row) => row.id),
          },
          status: 'confirmed',
          endTime: { gte: now },
        },
        orderBy: { startTime: 'asc' },
        take: 60,
      }),
    ]);
    const signals: Signal[] = [];
    const findings: Finding[] = [];
    const roots = new Map<string, Signal>();
    for (const task of tasks) {
      if (task.status === 'BLOCKED') {
        const item: Signal = {
          kind: 'BLOCKER',
          classification: 'CONFIRMED',
          confidence: 'HIGH',
          entityType: 'TASK',
          entityId: task.id,
          taskId: task.id,
        };
        roots.set(task.id, item);
        signals.push(item);
      }
      if (task.dueDate && task.dueDate < now)
        findings.push({
          key: `overdue:${task.id}`,
          kind: 'OVERDUE',
          details: {
            taskId: task.id,
            dueDate: task.dueDate.toISOString(),
            taskVersion: task.version,
          },
        });
      if (!task.assigneeId)
        findings.push({
          key: `owner:${task.id}`,
          kind: 'MISSING_OWNER',
          details: { taskId: task.id, taskVersion: task.version },
        });
    }
    for (const row of external) {
      const details = row.details as {
        kind: Signal['kind'];
        version?: number;
        from?: string;
        to?: string;
      };
      if (row.entityType === 'TASK') {
        const task = taskIndex.get(row.entityId);
        if (!task || task.version !== details.version) continue;
        const difference =
          details.to && details.from
            ? (Date.parse(details.to) - Date.parse(details.from)) / 3600000
            : undefined;
        const signal: Signal = {
          kind: 'DELAY',
          classification: 'CONFIRMED',
          confidence: 'HIGH',
          entityType: 'TASK',
          entityId: task.id,
          taskId: task.id,
          ...(details.from ? { priorDueDate: details.from } : {}),
          ...(difference !== undefined && difference > 0 ? { delayHours: difference } : {}),
        };
        signals.push(signal);
        roots.set(task.id, signal);
      } else if (
        row.entityType === 'GITHUB' &&
        integrations.some((item) => item.id === row.entityId)
      ) {
        signals.push({
          kind: 'COMMITMENT',
          classification: 'CONFIRMED',
          confidence: 'HIGH',
          entityType: 'GITHUB',
          entityId: row.entityId,
        });
      }
    }
    for (const comment of comments) {
      const kind = this.classify(comment.content);
      if (!kind) continue;
      const labels =
        comment.entityType === 'PROJECT'
          ? tasks.filter(
              (task) =>
                task.title.length >= 8 &&
                comment.content.toLowerCase().includes(task.title.toLowerCase()),
            )
          : [];
      const taskId =
        comment.entityType === 'TASK'
          ? comment.entityId
          : labels.length === 1
            ? labels[0]?.id
            : undefined;
      const duration = comment.content.match(
        /(?:delayed|blocked)\s+(?:by|for)\s+(\d{1,3})\s+(hours?|days?)/i,
      );
      const estimatedDelay = duration
        ? Number(duration[1]) * (duration[2]?.toLowerCase().startsWith('day') ? 24 : 1)
        : null;
      const signal: Signal = {
        kind,
        classification: 'INFERRED',
        confidence: 'MEDIUM',
        entityType: 'COMMENT',
        entityId: comment.id,
        ...(taskId ? { taskId } : {}),
        ...(estimatedDelay !== null && estimatedDelay > 0 && estimatedDelay <= 2160
          ? { delayHours: estimatedDelay }
          : {}),
        text: comment.content.slice(0, 240),
      };
      signals.push(signal);
      if ((kind === 'BLOCKER' || kind === 'DELAY') && taskId && !roots.has(taskId))
        roots.set(taskId, signal);
    }
    for (const document of documents) {
      const text = document.chunks.map((chunk) => chunk.content).join(' ');
      const kind = this.classify(text);
      if (kind)
        signals.push({
          kind,
          classification: 'INFERRED',
          confidence: 'LOW',
          entityType: 'DOCUMENT',
          entityId: document.id,
        });
    }
    const items: DuplicateItem[] = tasks.slice(0, 32).map((task) => ({
      type: 'TASK',
      id: task.id,
      title: task.title,
      description: task.description,
      ownerId: task.assigneeId,
    }));
    for (const meeting of meetings) {
      for (const decision of meeting.decisions)
        signals.push({
          kind: 'DECISION',
          classification: 'INFERRED',
          confidence: 'MEDIUM',
          entityType: 'MEETING_DECISION',
          entityId: decision.id,
        });
      for (const action of meeting.actionItems) {
        signals.push({
          kind: 'COMMITMENT',
          classification: 'INFERRED',
          confidence: 'MEDIUM',
          entityType: 'ACTION_ITEM',
          entityId: action.id,
        });
        if (items.filter((item) => item.type === 'ACTION_ITEM').length < 16)
          items.push({
            type: 'ACTION_ITEM',
            id: action.id,
            title: action.title,
            description: action.description,
            ownerId: action.ownerId,
          });
      }
    }
    const milestoneIds = new Set<string>();
    if (plan?.appliedVersion) {
      const version = await this.db.projectPlanVersion.findFirst({
        where: { tenantId, planId: plan.id, version: plan.appliedVersion },
      });
      const content = ProjectExecutionPlanSchema.safeParse(version?.content);
      const result = plan.result as { milestoneTaskIds?: Record<string, string> };
      for (const id of Object.values(result.milestoneTaskIds ?? {})) milestoneIds.add(id);
      if (content.success)
        for (const item of content.data.requirements.slice(0, 16))
          items.push({
            type: 'REQUIREMENT',
            id: item.id,
            title: item.description,
          });
    }
    for (const edge of scopedEdges.slice(0, 100))
      signals.push({
        kind: 'DEPENDENCY',
        classification: 'CONFIRMED',
        confidence: 'HIGH',
        entityType: 'TASK_DEPENDENCY',
        entityId: edge.id,
      });
    const eligibleCalendar = calendar.filter((entry) => {
      const binding = integrations.find((row) => row.id === entry.integrationId)?.metadata as {
        intelligenceLinkedAt?: string;
      };
      return Boolean(
        binding?.intelligenceLinkedAt && entry.updatedAt >= new Date(binding.intelligenceLinkedAt),
      );
    });
    for (const entry of eligibleCalendar)
      signals.push({
        kind: 'COMMITMENT',
        classification: 'CONFIRMED',
        confidence: 'HIGH',
        entityType: 'CALENDAR',
        entityId: entry.id,
      });
    for (const [index, entry] of eligibleCalendar.entries()) {
      const participants = this.attendees(entry.attendees);
      for (const other of eligibleCalendar.slice(index + 1)) {
        if (other.startTime >= entry.endTime) break;
        if ([...this.attendees(other.attendees)].some((person) => participants.has(person)))
          findings.push({
            key: `calendar:${[entry.id, other.id].sort().join('/')}`,
            kind: 'CONFLICTING_COMMITMENTS',
            details: {
              calendarEventIds: [entry.id, other.id],
              reason: 'Overlapping calendar commitments share an attendee',
            },
          });
      }
    }

    const impacts: WorkspaceImpact[] = [];
    const observedRisks: IdentifiedRisk[] = [];
    for (const [root, evidence] of [...roots].slice(0, 30)) {
      const impact = estimateImpact(
        tasks.map((task) => ({
          id: task.id,
          estimatedHours: task.estimatedHours === null ? null : Number(task.estimatedHours),
          dueDate:
            task.id === root && evidence.priorDueDate
              ? new Date(evidence.priorDueDate)
              : task.dueDate,
          parentTaskId: task.parentTaskId,
        })),
        scopedEdges,
        root,
        evidence.delayHours ?? null,
        milestoneIds,
        incomplete,
        now,
      );
      impacts.push(impact);
      if (!impact.affected.length) continue;
      const release =
        impact.milestones.length > 0 || Boolean(impact.delayHours && impact.delayHours > 0);
      findings.push({
        key: `impact:${root}`,
        kind: release ? 'RELEASE_RISK' : 'DEPENDENCY_BOTTLENECK',
        details: {
          taskId: root,
          taskVersion: taskIndex.get(root)!.version,
          affected: impact.affected,
          evidence: { ...evidence },
          confidence: impact.confidence,
          mitigation:
            'Review the source with the task owner and agree on a revised dependency plan.',
        },
      });
      observedRisks.push({
        risk: release
          ? 'A release dependency may be delayed'
          : 'A reported delay affects downstream dependencies',
        severity: release ? 'HIGH' : 'MEDIUM',
        confidence: evidence.classification === 'CONFIRMED' ? 0.9 : 0.6,
        evidence: [`${evidence.entityType} ${evidence.entityId}`],
        affectedEntities: impact.affected.slice(0, 10).map((id) => ({
          entityType: 'task',
          entityId: id,
          name: taskIndex.get(id)?.title ?? id,
        })),
        recommendedAction: 'Confirm the blocker and review downstream commitments.',
      });
    }
    const duplicateFindings = await this.duplicates.compare(job, actor, tenant, projectId, items);
    for (const suggestion of duplicateFindings)
      findings.push({
        key: `duplicate:${suggestion.key}`,
        kind: 'DUPLICATE_WORK',
        details: { endpoints: suggestion.endpoints, explanation: suggestion.explanation },
      });

    return this.jobs.complete(job, async (tx) => {
      const current = await tx.$queryRaw<
        { revision: number }[]
      >`SELECT revision FROM workspace_intelligence
        WHERE project_id=${projectId}::uuid AND tenant_id=${tenantId}::uuid FOR UPDATE`;
      if (current[0]?.revision !== revision) return { stale: true };
      const report = await this.risk.analyzeProjectRisk(
        actor,
        tenant,
        projectId,
        { includeAiSignals: false, observedRisks },
        tx,
      );
      await this.saveFindings(tx, job, projectId, revision, findings, project.ownerId);
      await tx.workspaceIntelligence.update({
        where: { projectId },
        data: {
          applied: revision,
          snapshot: {
            signals: signals.map((item) => ({ ...item })),
            impacts,
            riskId: report.id,
            riskScore: report.overallScore,
            severity: report.overallSeverity,
            computedAt: now.toISOString(),
            incomplete,
          },
        },
      });
      return { projectId, revision, signals: signals.length, findings: findings.length };
    });
  }

  private async saveFindings(
    tx: Prisma.TransactionClient,
    job: JobClaim,
    projectId: string,
    revision: number,
    findings: Finding[],
    ownerId: string,
  ) {
    const scope = { tenantId: job.tenantId, projectId };
    const current = await tx.workspaceInsight.findMany({
      where: scope,
      select: { key: true, status: true, lastNotifiedAt: true },
    });
    const prior = new Map(current.map((row) => [row.key, row]));
    const keys = findings.map((row) => row.key);
    await tx.workspaceInsight.updateMany({
      where: { ...scope, present: true, key: { notIn: keys } },
      data: { present: false },
    });
    let sent = 0;
    const owner = await tx.membership.findFirst({
      where: {
        tenantId: job.tenantId,
        userId: ownerId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        OR: [
          { role: { in: ['OWNER', 'ADMIN'] } },
          { user: { projectMembers: { some: { projectId } } } },
        ],
      },
    });
    for (const finding of findings) {
      const saved = await tx.workspaceInsight.upsert({
        where: { tenantId_projectId_key: { ...scope, key: finding.key } },
        create: { ...scope, ...finding, revision },
        update: { details: finding.details, kind: finding.kind, revision, present: true },
      });
      const previous = prior.get(finding.key);
      if (
        !owner ||
        sent >= 3 ||
        !['RELEASE_RISK', 'DEPENDENCY_BOTTLENECK'].includes(finding.kind) ||
        (previous && previous.status !== 'OPEN') ||
        (previous?.lastNotifiedAt && Date.now() - previous.lastNotifiedAt.getTime() < day)
      )
        continue;
      const notification = await this.notifications.createInTransaction(
        tx,
        {
          ...scope,
          userId: ownerId,
          type: 'PROJECT_RISK',
          title: 'Project intelligence updated',
          body: 'Review project intelligence for a dependency finding.',
          entityType: 'WORKSPACE_INTELLIGENCE',
          entityId: saved.id,
          sendEmail: false,
        },
        job.id,
      );
      if (notification) {
        sent++;
        await tx.workspaceInsight.update({
          where: { id: saved.id },
          data: { lastNotifiedAt: new Date() },
        });
      }
    }
  }

  private classify(text: string): Signal['kind'] | null {
    if (reported.test(text) && !positive.test(text))
      return /block/i.test(text) ? 'BLOCKER' : 'DELAY';
    if (/\bdecided\b|\bdecision\s*:/i.test(text)) return 'DECISION';
    if (/\bcommitted to\b|\bwill deliver\b/i.test(text)) return 'COMMITMENT';
    if (/\bdepends on\b|\brequires completion\b/i.test(text)) return 'DEPENDENCY';
    return null;
  }

  private attendees(value: Prisma.JsonValue) {
    return new Set(
      Array.isArray(value)
        ? value.flatMap((item) => {
            if (typeof item === 'string') return [item.toLowerCase()];
            const email =
              item && typeof item === 'object' && !Array.isArray(item) ? item.email : undefined;
            return typeof email === 'string' ? [email.toLowerCase()] : [];
          })
        : [],
    );
  }
}
