import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DigestFrequency, DOMAIN_TOPICS } from '@nexora/contracts';
import { OutboxService, PrismaService } from '@nexora/database';
import { KafkaEventBus, createEventEnvelope } from '@nexora/events';
import { StructuredLoggerService } from '@nexora/observability';
import { AutomationRuleEngine } from './automation/automation-rule.engine';
import { DigestService } from './digests/digest.service';
import {
  CreateAutomationRuleRequestDto,
  CreateNotificationInternalDto,
  ListNotificationsQueryDto,
  UpdateNotificationPreferencesDto,
} from './notifications.dto';

@Injectable()
export class NotificationsService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-notifications-service',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly ruleEngine: AutomationRuleEngine,
    private readonly digestService: DigestService,
    private readonly outboxService: OutboxService,
    @Optional() private readonly eventBus?: KafkaEventBus,
  ) {}

  /**
   * Internal method to create a notification, applying:
   * 1. User preferences & muted types suppression
   * 2. Window-based deduplication (preventing duplicate alert spam)
   * 3. Tenant isolation
   * 4. Asynchronous delivery event emission (NEVER sends email synchronously)
   */
  async createNotification(dto: CreateNotificationInternalDto) {
    // 1. Fetch user notification preferences
    const preference = await this.prisma.notificationPreference.findUnique({
      where: {
        tenantId_userId: {
          tenantId: dto.tenantId,
          userId: dto.userId,
        },
      },
    });

    // 2. Check if this notification type is muted
    if (preference?.mutedTypes?.includes(dto.type)) {
      this.logger.log(
        `Notification suppressed by user preferences (muted type: ${dto.type}) for user ${dto.userId}`,
        NotificationsService.name,
      );
      return null;
    }

    // 3. Deduplication check: suppress identical unread notification within a 15-minute window
    const deduplicationWindow = new Date(Date.now() - 15 * 60 * 1000);
    const existing = await this.prisma.notification.findFirst({
      where: {
        tenantId: dto.tenantId,
        userId: dto.userId,
        type: dto.type,
        entityType: dto.entityType,
        entityId: dto.entityId,
        readAt: null,
        createdAt: { gte: deduplicationWindow },
      },
    });

    if (existing) {
      this.logger.log(
        `Duplicate notification suppressed within 15m window (id: ${existing.id})`,
        NotificationsService.name,
      );
      return existing;
    }

    // 4. In-App notification creation (if not explicitly disabled by preference)
    const inAppEnabled = preference ? preference.inAppEnabled : true;
    let notification = null;

    if (inAppEnabled) {
      notification = await this.prisma.notification.create({
        data: {
          tenantId: dto.tenantId,
          userId: dto.userId,
          type: dto.type,
          title: dto.title,
          body: dto.body,
          entityType: dto.entityType,
          entityId: dto.entityId,
          readAt: null,
        },
      });
    }

    // 5. Asynchronous Email Dispatch preparation:
    // If email is enabled for this user and not explicitly suppressed in DTO,
    // dispatch an asynchronous domain event to NOTIFICATION_EVENTS.
    const emailEnabled = preference ? preference.emailEnabled : true;
    const shouldDispatchEmail = emailEnabled && dto.sendEmail !== false;

    if (shouldDispatchEmail && notification) {
      const envelope = createEventEnvelope({
        eventType: 'notification.delivery.requested',
        tenantId: dto.tenantId,
        aggregateType: 'NOTIFICATION',
        aggregateId: notification.id,
        payload: {
          notificationId: notification.id,
          tenantId: dto.tenantId,
          userId: dto.userId,
          type: dto.type,
          title: dto.title,
          body: dto.body,
          entityType: dto.entityType,
          entityId: dto.entityId,
        },
      });

      // Write to outbox table and emit to event bus asynchronously
      await this.outboxService.create(this.prisma, {
        eventId: envelope.eventId,
        tenantId: envelope.tenantId,
        eventType: envelope.eventType,
        version: envelope.version,
        aggregateType: envelope.aggregateType,
        aggregateId: envelope.aggregateId,
        payload: envelope.payload,
        correlationId: envelope.correlationId,
        causationId: envelope.causationId,
      });

      if (this.eventBus) {
        await this.eventBus.publishEnvelope(DOMAIN_TOPICS.NOTIFICATION_EVENTS, envelope);
      }
    }

    return notification;
  }

  /**
   * Retrieves notifications for a specific user with pagination and unread filtering.
   */
  async listForUser(tenantId: string, userId: string, query: ListNotificationsQueryDto) {
    const whereClause: {
      tenantId: string;
      userId: string;
      readAt?: null;
    } = {
      tenantId,
      userId,
    };

    if (query.unreadOnly) {
      whereClause.readAt = null;
    }

    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: query.limit ?? 50,
        skip: query.offset ?? 0,
      }),
      this.prisma.notification.count({ where: whereClause }),
    ]);

    return {
      items,
      total,
      limit: query.limit ?? 50,
      offset: query.offset ?? 0,
    };
  }

  /**
   * Returns unread notifications count for badge indicators.
   */
  async getUnreadCount(tenantId: string, userId: string) {
    const count = await this.prisma.notification.count({
      where: {
        tenantId,
        userId,
        readAt: null,
      },
    });

    return { count };
  }

  /**
   * Marks a single notification as read, enforcing strict tenant and user ownership.
   */
  async markAsRead(tenantId: string, userId: string, notificationId: string) {
    const notification = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        tenantId,
        userId,
      },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found or access denied');
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: new Date() },
    });
  }

  /**
   * Marks all unread notifications as read for a user.
   */
  async markAllAsRead(tenantId: string, userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: {
        tenantId,
        userId,
        readAt: null,
      },
      data: { readAt: new Date() },
    });

    return { updatedCount: result.count };
  }

  /**
   * Retrieves or creates default notification preferences for the user.
   */
  async getPreferences(tenantId: string, userId: string) {
    let preference = await this.prisma.notificationPreference.findUnique({
      where: {
        tenantId_userId: {
          tenantId,
          userId,
        },
      },
    });

    if (!preference) {
      preference = await this.prisma.notificationPreference.create({
        data: {
          tenantId,
          userId,
          emailEnabled: true,
          inAppEnabled: true,
          digestFrequency: DigestFrequency.DAILY,
          mutedTypes: [],
        },
      });
    }

    return preference;
  }

  /**
   * Updates user notification preferences.
   */
  async updatePreferences(tenantId: string, userId: string, dto: UpdateNotificationPreferencesDto) {
    return this.prisma.notificationPreference.upsert({
      where: {
        tenantId_userId: {
          tenantId,
          userId,
        },
      },
      create: {
        tenantId,
        userId,
        emailEnabled: dto.emailEnabled ?? true,
        inAppEnabled: dto.inAppEnabled ?? true,
        digestFrequency: dto.digestFrequency ?? DigestFrequency.DAILY,
        mutedTypes: dto.mutedTypes ?? [],
      },
      update: {
        ...(dto.emailEnabled !== undefined ? { emailEnabled: dto.emailEnabled } : {}),
        ...(dto.inAppEnabled !== undefined ? { inAppEnabled: dto.inAppEnabled } : {}),
        ...(dto.digestFrequency !== undefined ? { digestFrequency: dto.digestFrequency } : {}),
        ...(dto.mutedTypes !== undefined ? { mutedTypes: dto.mutedTypes } : {}),
      },
    });
  }

  /**
   * Creates a declarative automation rule, strictly validating conditions.
   */
  async createAutomationRule(
    tenantId: string,
    userId: string,
    dto: CreateAutomationRuleRequestDto,
  ) {
    if (dto.conditions) {
      this.ruleEngine.validateConditions(dto.conditions);
    }

    return this.prisma.automationRule.create({
      data: {
        tenantId,
        name: dto.name,
        trigger: dto.trigger,
        conditions: (dto.conditions ?? {}) as unknown as Prisma.InputJsonValue,
        action: dto.action,
        actionConfig: (dto.actionConfig ?? {}) as unknown as Prisma.InputJsonValue,
        enabled: dto.enabled ?? true,
        createdBy: userId,
      },
    });
  }

  /**
   * Lists automation rules configured for a tenant.
   */
  async listAutomationRules(tenantId: string) {
    return this.prisma.automationRule.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Deletes an automation rule by id within tenant scope.
   */
  async deleteAutomationRule(tenantId: string, ruleId: string) {
    const rule = await this.prisma.automationRule.findFirst({
      where: { id: ruleId, tenantId },
    });

    if (!rule) {
      throw new NotFoundException('Automation rule not found or access denied');
    }

    return this.prisma.automationRule.delete({
      where: { id: ruleId },
    });
  }

  /**
   * Generates a daily digest briefing on demand.
   */
  async getDailyDigest(tenantId: string, userId: string) {
    return this.digestService.compileDailyDigest(tenantId, userId);
  }

  /**
   * Generates a weekly project health summary on demand.
   */
  async getWeeklyProjectHealth(tenantId: string, projectId: string) {
    return this.digestService.compileWeeklyProjectHealthSummary(tenantId, projectId);
  }
}
