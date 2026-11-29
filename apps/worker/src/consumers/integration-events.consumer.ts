import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DOMAIN_TOPICS, INTEGRATION_EVENT_TYPES, type EventEnvelope } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import {
  EVENT_BUS_TOKEN,
  type EventBus,
  type EventSubscriptionHandle,
  IdempotencyService,
} from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';

function asString(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return val.toString();
  return fallback;
}

@Injectable()
export class IntegrationEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private subscriptionHandle: EventSubscriptionHandle | null = null;
  readonly consumerGroup = 'nexora-worker-integrations';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscriptionHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.INTEGRATION_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleIntegrationEvent(envelope);
      },
    );
    this.logger.log(
      `IntegrationEventsConsumer subscribed to ${DOMAIN_TOPICS.INTEGRATION_EVENTS}`,
      IntegrationEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriptionHandle) {
      await this.subscriptionHandle.stop();
      this.subscriptionHandle = null;
    }
  }

  async handleIntegrationEvent(envelope: EventEnvelope): Promise<void> {
    const { eventId, eventType, tenantId } = envelope;

    const result = await this.idempotency.executeIdempotent(
      eventId,
      this.consumerGroup,
      tenantId,
      async () => {
        const payload = (
          envelope.payload && typeof envelope.payload === 'object' ? envelope.payload : {}
        ) as Record<string, unknown>;

        switch (eventType) {
          case INTEGRATION_EVENT_TYPES.GITHUB_PULL_REQUEST:
            await this.processPullRequest(tenantId, payload);
            break;

          case INTEGRATION_EVENT_TYPES.GITHUB_COMMIT:
            await this.processCommit(tenantId, payload);
            break;

          case INTEGRATION_EVENT_TYPES.GITHUB_DEPLOYMENT:
            await this.processDeployment(tenantId, payload);
            break;

          case INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_UPSERTED:
            await this.processCalendarEvent(tenantId, payload);
            break;

          case INTEGRATION_EVENT_TYPES.INTEGRATION_STATUS_CHANGED:
            await this.processStatusChanged(tenantId, payload);
            break;

          default:
            this.logger.log(
              `Integration event ${eventType} acknowledged for tenant ${tenantId}`,
              IntegrationEventsConsumer.name,
            );
            break;
        }
      },
    );

    if (!result.executed) {
      this.logger.log(
        `Skipped duplicate integration event ${eventId} (${eventType})`,
        IntegrationEventsConsumer.name,
      );
    }
  }

  private async processPullRequest(
    tenantId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const prNumber = asString(payload.number);
    const prAction = asString(payload.action);
    this.logger.log(
      `Processing GitHub PR #${prNumber} (${prAction}) for tenant ${tenantId}`,
      IntegrationEventsConsumer.name,
    );

    // If PR title/body mentions task ID (e.g. TASK-123 or UUID), link to task
    const bodyText = asString(payload.body);
    const taskUuidMatch = bodyText.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );

    if (taskUuidMatch && taskUuidMatch[0]) {
      const taskId = taskUuidMatch[0];
      const task = await this.prisma.task.findFirst({
        where: { id: taskId, tenantId },
      });

      if (task && payload.merged) {
        await this.prisma.task.update({
          where: { id: taskId },
          data: { status: 'DONE' },
        });
        this.logger.log(
          `Auto-closed task ${taskId} from merged GitHub PR #${prNumber}`,
          IntegrationEventsConsumer.name,
        );
      }
    }
  }

  private async processCommit(tenantId: string, payload: Record<string, unknown>): Promise<void> {
    this.logger.log(
      `Processing GitHub commit ${asString(payload.commitId)} on ${asString(payload.repository)} for tenant ${tenantId}`,
      IntegrationEventsConsumer.name,
    );
  }

  private async processDeployment(
    tenantId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.logger.log(
      `Processing GitHub deployment ${asString(payload.deploymentId)} [${asString(payload.environment)}]: ${asString(payload.state)}`,
      IntegrationEventsConsumer.name,
    );
  }

  private async processCalendarEvent(
    tenantId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.logger.log(
      `Processing calendar event ${asString(payload.externalId)}: ${asString(payload.title)} for tenant ${tenantId}`,
      IntegrationEventsConsumer.name,
    );
  }

  private async processStatusChanged(
    tenantId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.logger.log(
      `Integration ${asString(payload.integrationId)} status transitioned to ${asString(payload.status)} for tenant ${tenantId}`,
      IntegrationEventsConsumer.name,
    );
  }
}
