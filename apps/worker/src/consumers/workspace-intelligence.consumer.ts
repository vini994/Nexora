import { Inject, Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { DOMAIN_TOPICS, type EventEnvelope } from '@nexora/contracts';
import { BackgroundJobsService, PrismaService, type Prisma } from '@nexora/database';
import {
  EVENT_BUS_TOKEN,
  IdempotencyService,
  type EventBus,
  type EventSubscriptionHandle,
} from '@nexora/events';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const topics = [
  DOMAIN_TOPICS.TASK_EVENTS,
  DOMAIN_TOPICS.PROJECT_EVENTS,
  DOMAIN_TOPICS.COMMENT_EVENTS,
  DOMAIN_TOPICS.MEETING_EVENTS,
  DOMAIN_TOPICS.DOCUMENT_EVENTS,
  DOMAIN_TOPICS.INTEGRATION_EVENTS,
  DOMAIN_TOPICS.ACTIVITY_EVENTS,
  'nexora.domain.events',
];

@Injectable()
export class WorkspaceIntelligenceConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly handles: EventSubscriptionHandle[] = [];
  private readonly group = 'workspace-intelligence';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly bus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly jobs: BackgroundJobsService,
    private readonly db: PrismaService,
  ) {}

  async onModuleInit() {
    for (const topic of topics)
      this.handles.push(
        await this.bus.subscribeEnvelope(
          {
            topic,
            groupId: `${this.group}-${topic.replaceAll('.', '-')}`,
            fromBeginning: true,
            maxRetries: 3,
            enableDeadLetter: true,
          },
          async (event) => {
            await this.ingest(event);
          },
        ),
      );
  }

  async onModuleDestroy() {
    await Promise.all(this.handles.map((handle) => handle.stop()));
  }

  async ingest(event: EventEnvelope) {
    if (!uuid.test(event.tenantId) || !uuid.test(event.aggregateId)) return;
    const allowed = [
      'TASK',
      'PROJECT',
      'COMMENT',
      'MEETING',
      'DOCUMENT',
      'INTEGRATION',
      'PROJECT_PLAN',
      'ACTIVITY',
    ];
    if (!allowed.includes(event.aggregateType)) return;
    // Only consume the persisted domain envelope, never a legacy publish with an
    // independent event ID or fields supplied by an unverified producer.
    const stored = await this.db.outboxEvent.findFirst({
      where: {
        eventId: event.eventId,
        tenantId: event.tenantId,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        eventType: event.eventType,
      },
    });
    if (!stored) return;
    const result = await this.idempotency.executeDatabaseEffect(
      event.eventId,
      this.group,
      event.tenantId,
      async (tx) => {
        const tenantId = event.tenantId;
        const id = event.aggregateId;
        const payload = stored.payload as {
          previousDueDate?: string;
          dueDate?: string;
          externalId?: string;
        };
        let projectId: string | null | undefined;
        let signal:
          | { key: string; entityType: string; entityId: string; details: Prisma.InputJsonObject }
          | undefined;
        switch (event.aggregateType) {
          case 'PROJECT':
            projectId = id;
            break;
          case 'TASK': {
            const task = await tx.task.findFirst({
              where: { id, tenantId },
              select: { projectId: true, version: true },
            });
            projectId = task?.projectId;
            if (
              task &&
              (payload.previousDueDate ?? null) !== (payload.dueDate ?? null) &&
              event.version === task.version
            )
              signal = {
                key: `deadline:${id}`,
                entityType: 'TASK',
                entityId: id,
                details: {
                  kind: 'DELAY',
                  confidence: 'HIGH',
                  classification: 'CONFIRMED',
                  from: payload.previousDueDate ?? null,
                  to: payload.dueDate ?? null,
                  version: task.version,
                },
              };
            break;
          }
          case 'COMMENT': {
            const comment = await tx.comment.findFirst({
              where: { id, tenantId },
              select: { entityType: true, entityId: true },
            });
            if (comment)
              projectId = await this.parentProject(
                tx,
                tenantId,
                comment.entityType,
                comment.entityId,
              );
            break;
          }
          case 'ACTIVITY': {
            const activity = await tx.activity.findFirst({ where: { id, tenantId } });
            if (activity)
              projectId = await this.parentProject(
                tx,
                tenantId,
                activity.entityType,
                activity.entityId,
              );
            break;
          }
          case 'PROJECT_PLAN': {
            if (event.eventType !== 'project_plan.applied') return;
            const plan = await tx.projectPlan.findFirst({
              where: { id, tenantId, appliedVersion: { not: null } },
              select: { result: true },
            });
            projectId = (plan?.result as { projectId?: string } | null)?.projectId;
            break;
          }
          case 'INTEGRATION': {
            const integration = await tx.integration.findFirst({
              where: { id, tenantId, status: 'CONNECTED' },
            });
            const binding = integration?.metadata as {
              intelligenceProjectId?: string;
              intelligenceLinkedAt?: string;
            } | null;
            if (
              !binding?.intelligenceProjectId ||
              !binding.intelligenceLinkedAt ||
              stored.occurredAt < new Date(binding.intelligenceLinkedAt)
            )
              return;
            projectId = binding.intelligenceProjectId;
            if (
              integration?.provider === 'GITHUB' &&
              /pull_request|deployment/.test(event.eventType)
            ) {
              signal = {
                key: `github:${event.eventId}`,
                entityType: 'GITHUB',
                entityId: id,
                details: {
                  kind: 'COMMITMENT',
                  classification: 'CONFIRMED',
                  confidence: 'HIGH',
                  eventType: event.eventType,
                },
              };
            }
            if (integration?.provider === 'GOOGLE_CALENDAR' && payload.externalId) {
              const entry = await tx.calendarEvent.findFirst({
                where: { tenantId, integrationId: id, externalId: payload.externalId },
              });
              if (entry)
                signal = {
                  key: `calendar:${entry.id}`,
                  entityType: 'CALENDAR',
                  entityId: entry.id,
                  details: { kind: 'COMMITMENT', classification: 'CONFIRMED', confidence: 'HIGH' },
                };
            }
            break;
          }
          default:
            projectId = await this.parentProject(tx, tenantId, event.aggregateType, id);
        }
        if (!projectId || !uuid.test(projectId)) return;
        const project = await tx.project.findFirst({
          where: { id: projectId, tenantId, deletedAt: null, tenant: { status: 'ACTIVE' } },
        });
        if (!project) return;
        const state = await tx.workspaceIntelligence.upsert({
          where: { projectId },
          create: { projectId, tenantId, revision: 1 },
          update: { revision: { increment: 1 } },
        });
        if (signal) {
          const previous = await tx.workspaceSignal.findUnique({
            where: { projectId_key: { projectId, key: signal.key } },
          });
          if (!previous || previous.occurredAt < stored.occurredAt)
            await tx.workspaceSignal.upsert({
              where: { projectId_key: { projectId, key: signal.key } },
              create: { projectId, tenantId, occurredAt: stored.occurredAt, ...signal },
              update: { occurredAt: stored.occurredAt, details: signal.details },
            });
        }
        const queued = await tx.backgroundJob.findFirst({
          where: {
            tenantId,
            kind: 'WORKSPACE_INTELLIGENCE',
            status: 'PENDING',
            payload: { path: ['projectId'], equals: projectId },
          },
          select: { id: true },
        });
        if (!queued)
          await this.jobs.enqueue(tx, {
            tenantId,
            kind: 'WORKSPACE_INTELLIGENCE',
            key: `${projectId}:${state.revision}`,
            payload: { projectId },
            scheduledAt: new Date(Date.now() + 2000),
          });
      },
    );
    return result.executed;
  }

  private async parentProject(
    tx: Prisma.TransactionClient,
    tenantId: string,
    type: string,
    id: string,
  ) {
    const where = { id, tenantId };
    const select = { projectId: true };
    if (type === 'TASK') return (await tx.task.findFirst({ where, select }))?.projectId;
    if (type === 'MEETING') return (await tx.meeting.findFirst({ where, select }))?.projectId;
    if (type === 'DOCUMENT') return (await tx.document.findFirst({ where, select }))?.projectId;
    if (type === 'PROJECT') return id;
    return null;
  }
}
