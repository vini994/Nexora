import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BackgroundJobsService, type JobClaim, type Prisma } from '@nexora/database';
import { AutomationRuleEngine } from '@nexora/integrations';
import { DigestService } from '../notifications/digests/digest.service';
import { NotificationsService } from '../notifications/notifications.service';
import { digestSlot } from './calendar';

@Injectable()
export class ScheduledNotificationsService {
  constructor(
    private readonly jobs: BackgroundJobsService,
    private readonly notifications: NotificationsService,
    private readonly digests: DigestService,
    private readonly automation: AutomationRuleEngine,
  ) {}

  run(job: JobClaim, at = new Date()) {
    return this.jobs.complete(job, async (tx) => {
      const { cursor, report } = job.payload as {
        cursor?: string;
        report?: { userId: string; day: string };
      };
      const count =
        job.kind === 'DEADLINES'
          ? await this.deadlines(tx, job, cursor)
          : report
            ? await this.weeklyReports(tx, job, report, cursor)
            : await this.digest(tx, job, at, cursor);
      return { processed: count };
    });
  }

  private async next(tx: Prisma.TransactionClient, job: JobClaim, id: string | undefined) {
    if (!id) return;
    await this.jobs.enqueue(tx, {
      tenantId: job.tenantId,
      kind: job.kind === 'DEADLINES' ? 'DEADLINES' : 'DIGESTS',
      key: `${job.key.split('/')[0]}/${id}`,
      payload: { cursor: id },
    });
  }

  private async once(tx: Prisma.TransactionClient, tenantId: string, key: string) {
    const eventId = createHash('sha256')
      .update(JSON.stringify([tenantId, key]))
      .digest('hex');
    const result = await tx.processedEvent.createMany({
      data: { eventId, tenantId, consumerGroup: 'scheduled-notifications' },
      skipDuplicates: true,
    });
    return result.count > 0;
  }

  private async deadlines(tx: Prisma.TransactionClient, job: JobClaim, cursor?: string) {
    const now = new Date();
    const tasks = await tx.task.findMany({
      where: {
        tenantId: job.tenantId,
        deletedAt: null,
        ...(cursor ? { id: { gt: cursor } } : {}),
        project: { tenantId: job.tenantId, deletedAt: null, status: { not: 'ARCHIVED' } },
        status: { notIn: ['DONE', 'CANCELLED'] },
        OR: [{ dueDate: { lte: new Date(now.getTime() + 86400000) } }, { status: 'BLOCKED' }],
      },
      orderBy: { id: 'asc' },
      take: 25,
      include: { project: { select: { ownerId: true } } },
    });
    for (const task of tasks) {
      const alerts: ('TASK_DUE_SOON' | 'TASK_OVERDUE' | 'TASK_BLOCKED')[] = [];
      if (task.dueDate) {
        const delta = task.dueDate.getTime() - now.getTime();
        if (delta <= 86400000)
          alerts.push(delta <= 0 ? ('TASK_OVERDUE' as const) : ('TASK_DUE_SOON' as const));
      }
      if (task.status === 'BLOCKED') alerts.push('TASK_BLOCKED' as const);
      for (const type of alerts) {
        const period =
          type === 'TASK_BLOCKED' ? now.toISOString().slice(0, 10) : task.dueDate?.toISOString();
        if (!(await this.once(tx, job.tenantId, `${task.id}/${type}/${period}`))) continue;
        const destination = new Set<string>([task.assigneeId ?? task.project.ownerId]);
        if (type !== 'TASK_DUE_SOON') {
          destination.add(task.project.ownerId);
          const matches = await this.automation.evaluateEvent({
            tenantId: job.tenantId,
            trigger: type,
            entityType: 'TASK',
            entityId: task.id,
            payload: { status: task.status, priority: task.priority, projectId: task.projectId },
          });
          for (const match of matches) for (const id of match.recipientUserIds) destination.add(id);
        }
        const grants = await tx.projectMember.findMany({
          where: { projectId: task.projectId, userId: { in: [...destination] } },
          select: { userId: true },
        });
        const members = await tx.membership.findMany({
          where: {
            tenantId: job.tenantId,
            status: 'ACTIVE',
            userId: { in: [...destination] },
            user: { status: 'ACTIVE' },
            OR: [
              { role: { in: ['OWNER', 'ADMIN'] } },
              { userId: { in: grants.map((grant) => grant.userId) } },
            ],
          },
          select: { userId: true },
          orderBy: { userId: 'asc' },
          take: 50,
        });
        for (const { userId } of members) {
          const title =
            type === 'TASK_BLOCKED'
              ? 'Task blocked'
              : type === 'TASK_OVERDUE'
                ? 'Task overdue'
                : 'Task due within 24 hours';
          await this.notifications.createInTransaction(
            tx,
            {
              tenantId: job.tenantId,
              userId,
              type,
              title,
              body: task.title,
              entityType: 'TASK',
              entityId: task.id,
            },
            job.id,
          );
        }
      }
    }
    if (tasks.length === 25) await this.next(tx, job, tasks.at(-1)?.id);
    return tasks.length;
  }

  private async digest(tx: Prisma.TransactionClient, job: JobClaim, now: Date, cursor?: string) {
    const members = await tx.membership.findMany({
      where: {
        tenantId: job.tenantId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: 'asc' },
      take: 25,
    });
    for (const member of members) {
      const { userId, tenantId } = member;
      const prefs = await tx.notificationPreference.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
      });
      const frequency = prefs?.digestFrequency ?? 'DAILY';
      const timeZone = prefs?.timeZone ?? 'UTC';
      const slot = digestSlot(now, timeZone);
      if (!slot.eligible || frequency === 'NEVER') continue;
      if (frequency === 'DAILY' && (await this.once(tx, tenantId, `daily/${userId}/${slot.day}`))) {
        const digest = await this.digests.compileDailyDigest(tenantId, userId, now, timeZone, tx);
        if (digest.hasContent)
          await this.notifications.createInTransaction(
            tx,
            {
              tenantId,
              userId,
              type: 'DAILY_DIGEST',
              title: digest.subject,
              body: digest.text,
              entityType: 'DIGEST',
              entityId: slot.day,
            },
            job.id,
          );
      }
      if (
        frequency !== 'WEEKLY' ||
        !slot.monday ||
        !(await this.once(tx, tenantId, `weekly/${userId}/${slot.day}`))
      )
        continue;
      await this.jobs.enqueue(tx, {
        tenantId,
        kind: 'DIGESTS',
        key: `weekly/${userId}/${slot.day}`,
        payload: { report: { userId, day: slot.day } },
      });
    }
    if (members.length === 25) await this.next(tx, job, members.at(-1)?.id);
    return members.length;
  }

  private async weeklyReports(
    tx: Prisma.TransactionClient,
    job: JobClaim,
    report: { userId: string; day: string },
    cursor?: string,
  ) {
    const { tenantId } = job;
    const { userId, day } = report;
    const [member, preference] = await Promise.all([
      tx.membership.findFirst({
        where: { tenantId, userId, status: 'ACTIVE', user: { status: 'ACTIVE' } },
      }),
      tx.notificationPreference.findUnique({ where: { tenantId_userId: { tenantId, userId } } }),
    ]);
    if (!member || preference?.digestFrequency !== 'WEEKLY') return 0;
    const projects = await tx.project.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(cursor ? { id: { gt: cursor } } : {}),
        ...(member.role === 'OWNER' || member.role === 'ADMIN'
          ? {}
          : { members: { some: { userId } } }),
      },
      orderBy: { id: 'asc' },
      select: { id: true },
      take: 50,
    });
    for (const { id } of projects) {
      const report = await this.digests.compileWeeklyProjectHealthSummary(tenantId, id, tx);
      await this.notifications.createInTransaction(
        tx,
        {
          tenantId,
          userId,
          type: 'WEEKLY_PROJECT_HEALTH',
          title: report.subject.slice(0, 255),
          body: report.text,
          entityType: 'PROJECT',
          entityId: id,
        },
        job.id,
      );
    }
    const finalProject = projects.at(-1);
    if (projects.length === 50 && finalProject)
      await this.jobs.enqueue(tx, {
        tenantId,
        kind: 'DIGESTS',
        key: `weekly/${userId}/${day}/${finalProject.id}`,
        payload: { report, cursor: finalProject.id },
      });
    return projects.length;
  }
}
