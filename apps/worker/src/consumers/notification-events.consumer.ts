import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  DOMAIN_TOPICS,
  type EventEnvelope,
  NotificationChannel,
  NotificationType,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import {
  EVENT_BUS_TOKEN,
  type EventBus,
  type EventSubscriptionHandle,
  IdempotencyService,
} from '@nexora/events';
import {
  AutomationRuleEngine,
  EMAIL_PROVIDER_TOKEN,
  type EmailProvider,
} from '@nexora/integrations';
import { StructuredLoggerService } from '@nexora/observability';

export interface NotificationDeliveryPayload {
  notificationId: string;
  tenantId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: string;
  entityId: string;
}

@Injectable()
export class NotificationEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private subscriptionHandles: EventSubscriptionHandle[] = [];
  readonly consumerGroup = 'nexora-worker-notifications';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    @Inject(EMAIL_PROVIDER_TOKEN) private readonly emailProvider: EmailProvider,
    private readonly ruleEngine: AutomationRuleEngine,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    // 1. Subscribe to Notification Delivery Events
    const notifSub = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.NOTIFICATION_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleNotificationEvent(envelope);
      },
    );
    this.subscriptionHandles.push(notifSub);

    // 2. Subscribe to Task Events for declarative automation triggers
    const taskSub = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.TASK_EVENTS,
        groupId: `${this.consumerGroup}-automations-tasks`,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleTaskAutomationEvent(envelope);
      },
    );
    this.subscriptionHandles.push(taskSub);

    // 3. Subscribe to Project Events for risk automation triggers
    const projSub = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.PROJECT_EVENTS,
        groupId: `${this.consumerGroup}-automations-projects`,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleProjectAutomationEvent(envelope);
      },
    );
    this.subscriptionHandles.push(projSub);

    // 4. Subscribe to Agent Events for approval automation triggers
    const agentSub = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.AGENT_EVENTS,
        groupId: `${this.consumerGroup}-automations-agents`,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleAgentAutomationEvent(envelope);
      },
    );
    this.subscriptionHandles.push(agentSub);

    this.logger.log(
      `NotificationEventsConsumer initialized across notification, task, project, and agent topics`,
      NotificationEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    for (const handle of this.subscriptionHandles) {
      await handle.stop();
    }
    this.subscriptionHandles = [];
  }

  /**
   * Processes asynchronous notification delivery (e.g. Email delivery) with idempotency,
   * delivery tracking, retry handling, and failure recording.
   */
  async handleNotificationEvent(envelope: EventEnvelope): Promise<void> {
    const { eventId, eventType, tenantId, payload } = envelope;

    if (eventType !== 'notification.delivery.requested') {
      return;
    }

    const data = payload as NotificationDeliveryPayload;
    const idempotencyKey = `email:delivery:${data.notificationId}:${data.userId}`;

    await this.idempotency.executeIdempotent(eventId, this.consumerGroup, tenantId, async () => {
      // Find recipient user details
      const user = await this.prisma.user.findUnique({
        where: { id: data.userId },
      });

      if (!user || !user.email) {
        this.logger.warn(
          `Recipient user not found or has no email address: ${data.userId}`,
          NotificationEventsConsumer.name,
        );
        return;
      }

      // Check if delivery was already sent (duplicate delivery prevention)
      let delivery = await this.prisma.notificationDelivery.findUnique({
        where: { idempotencyKey },
      });

      if (delivery?.status === 'SENT') {
        this.logger.log(
          `Notification ${data.notificationId} already delivered via email. Skipping duplicate.`,
          NotificationEventsConsumer.name,
        );
        return;
      }

      if (!delivery) {
        delivery = await this.prisma.notificationDelivery.create({
          data: {
            tenantId: data.tenantId,
            notificationId: data.notificationId,
            channel: NotificationChannel.EMAIL,
            recipient: user.email,
            status: 'PENDING',
            attempts: 0,
            idempotencyKey,
          },
        });
      }

      try {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: { attempts: { increment: 1 } },
        });

        // Dispatch email asynchronously
        await this.emailProvider.sendEmail({
          tenantId: data.tenantId,
          to: user.email,
          subject: `[Nexora] ${data.title}`,
          html: `
              <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
                <h2>${data.title}</h2>
                <p>${data.body}</p>
                <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
                <p style="font-size: 12px; color: #64748b;">
                  Entity: <strong>${data.entityType}</strong> (${data.entityId})
                </p>
              </div>
            `,
          text: `${data.title}\n\n${data.body}\n\nEntity: ${data.entityType} (${data.entityId})`,
          idempotencyKey,
        });

        // Record successful delivery
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'SENT',
            sentAt: new Date(),
            error: null,
          },
        });

        this.logger.log(
          `Successfully delivered email notification for ${data.notificationId} to ${user.email}`,
          NotificationEventsConsumer.name,
        );
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown email dispatch error';

        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'FAILED',
            error: errorMessage,
          },
        });

        this.logger.error(
          `Failed to deliver email notification for ${data.notificationId}: ${errorMessage}`,
          error instanceof Error ? error.stack : undefined,
          NotificationEventsConsumer.name,
        );

        // Re-throw so Kafka / subscriber retry policy triggers backoff
        throw error;
      }
    });
  }

  /**
   * Handles task domain events and evaluates declarative automation rules.
   */
  async handleTaskAutomationEvent(envelope: EventEnvelope): Promise<void> {
    const { eventType, tenantId, aggregateId, payload } = envelope;
    const taskPayload = (payload ?? {}) as Record<string, unknown>;

    // 1. Task Overdue evaluation
    if (eventType === 'task.overdue' || taskPayload.isOverdue === true) {
      await this.triggerAutomation({
        tenantId,
        trigger: 'TASK_OVERDUE',
        entityType: 'TASK',
        entityId: aggregateId,
        payload: taskPayload,
        notificationType: NotificationType.TASK_OVERDUE,
      });
    }

    // 2. Task Blocked evaluation
    if (eventType === 'task.blocked' || taskPayload.status === 'BLOCKED') {
      await this.triggerAutomation({
        tenantId,
        trigger: 'TASK_BLOCKED',
        entityType: 'TASK',
        entityId: aggregateId,
        payload: taskPayload,
        notificationType: NotificationType.TASK_BLOCKED,
      });
    }

    // 3. Task Assigned evaluation
    if (eventType === 'task.assigned' || (eventType === 'task.updated' && taskPayload.assigneeId)) {
      await this.triggerAutomation({
        tenantId,
        trigger: 'TASK_ASSIGNED',
        entityType: 'TASK',
        entityId: aggregateId,
        payload: taskPayload,
        notificationType: NotificationType.TASK_ASSIGNED,
      });
    }
  }

  /**
   * Handles project domain events and evaluates risk automation rules.
   */
  async handleProjectAutomationEvent(envelope: EventEnvelope): Promise<void> {
    const { eventType, tenantId, aggregateId, payload } = envelope;
    const projectPayload = (payload ?? {}) as Record<string, unknown>;

    if (
      eventType === 'project.risk.high' ||
      projectPayload.riskLevel === 'HIGH' ||
      projectPayload.riskLevel === 'CRITICAL'
    ) {
      await this.triggerAutomation({
        tenantId,
        trigger: 'PROJECT_RISK_HIGH',
        entityType: 'PROJECT',
        entityId: aggregateId,
        payload: projectPayload,
        notificationType: NotificationType.PROJECT_RISK,
      });
    }
  }

  /**
   * Handles agent domain events (e.g. approval requested).
   */
  async handleAgentAutomationEvent(envelope: EventEnvelope): Promise<void> {
    const { eventType, tenantId, aggregateId, payload } = envelope;
    const agentPayload = (payload ?? {}) as Record<string, unknown>;

    if (eventType === 'agent.approval.requested') {
      await this.triggerAutomation({
        tenantId,
        trigger: 'APPROVAL_REQUESTED',
        entityType: 'AGENT_APPROVAL',
        entityId: aggregateId,
        payload: agentPayload,
        notificationType: NotificationType.APPROVAL_REQUESTED,
      });
    }
  }

  /**
   * Shared helper to evaluate rules and instantiate notifications + delivery pipelines.
   */
  private async triggerAutomation(options: {
    tenantId: string;
    trigger: string;
    entityType: string;
    entityId: string;
    payload: Record<string, unknown>;
    notificationType: NotificationType;
  }): Promise<void> {
    const matches = await this.ruleEngine.evaluateEvent({
      tenantId: options.tenantId,
      trigger: options.trigger,
      entityType: options.entityType,
      entityId: options.entityId,
      payload: options.payload,
    });

    for (const match of matches) {
      for (const userId of match.recipientUserIds) {
        // Check user preferences
        const preference = await this.prisma.notificationPreference.findUnique({
          where: {
            tenantId_userId: {
              tenantId: options.tenantId,
              userId,
            },
          },
        });

        if (preference?.mutedTypes?.includes(options.notificationType)) {
          continue;
        }

        // Deduplication check within 15 minutes window
        const window15m = new Date(Date.now() - 15 * 60 * 1000);
        const existing = await this.prisma.notification.findFirst({
          where: {
            tenantId: options.tenantId,
            userId,
            type: options.notificationType,
            entityType: options.entityType,
            entityId: options.entityId,
            readAt: null,
            createdAt: { gte: window15m },
          },
        });

        if (existing) {
          continue;
        }

        // Create in-app notification if enabled
        const inAppEnabled = preference ? preference.inAppEnabled : true;
        let notification = null;

        if (inAppEnabled) {
          notification = await this.prisma.notification.create({
            data: {
              tenantId: options.tenantId,
              userId,
              type: options.notificationType,
              title: match.title,
              body: match.body,
              entityType: options.entityType,
              entityId: options.entityId,
              readAt: null,
            },
          });
        }

        // If email enabled, deliver asynchronously
        const emailEnabled = preference ? preference.emailEnabled : true;
        if (emailEnabled && notification) {
          const user = await this.prisma.user.findUnique({ where: { id: userId } });
          if (user?.email) {
            const idempotencyKey = `email:delivery:${notification.id}:${userId}`;
            try {
              const delivery = await this.prisma.notificationDelivery.create({
                data: {
                  tenantId: options.tenantId,
                  notificationId: notification.id,
                  channel: NotificationChannel.EMAIL,
                  recipient: user.email,
                  status: 'PENDING',
                  attempts: 1,
                  idempotencyKey,
                },
              });

              await this.emailProvider.sendEmail({
                tenantId: options.tenantId,
                to: user.email,
                subject: `[Nexora] ${match.title}`,
                html: `<p>${match.body}</p>`,
                text: match.body,
                idempotencyKey,
              });

              await this.prisma.notificationDelivery.update({
                where: { id: delivery.id },
                data: { status: 'SENT', sentAt: new Date() },
              });
            } catch (err) {
              this.logger.error(
                `Failed asynchronous automation email delivery to ${user.email}`,
                err instanceof Error ? err.stack : undefined,
                NotificationEventsConsumer.name,
              );
            }
          }
        }
      }
    }
  }
}
