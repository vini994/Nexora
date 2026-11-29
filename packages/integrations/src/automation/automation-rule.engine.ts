import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

export interface AutomationTriggerEvent {
  tenantId: string;
  trigger: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}

export interface MatchedAutomationAction {
  ruleId: string;
  ruleName: string;
  action: string;
  actionConfig: Record<string, unknown>;
  recipientUserIds: string[];
  title: string;
  body: string;
  entityType: string;
  entityId: string;
}

@Injectable()
export class AutomationRuleEngine {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-automation-rule-engine',
    level: 'info',
  });

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Evaluates active rules for a given trigger event and resolves target recipients.
   * Employs purely declarative condition matching (zero arbitrary code execution).
   */
  async evaluateEvent(event: AutomationTriggerEvent): Promise<MatchedAutomationAction[]> {
    const rules = await this.prisma.automationRule.findMany({
      where: {
        tenantId: event.tenantId,
        trigger: event.trigger,
        enabled: true,
      },
    });

    const matches: MatchedAutomationAction[] = [];

    for (const rule of rules) {
      const conditions = (rule.conditions ?? {}) as Record<string, unknown>;
      const isMatch = this.matchesDeclarativeConditions(conditions, event.payload);

      if (isMatch) {
        const recipients = await this.resolveRecipients(rule.action, event);

        if (recipients.length > 0) {
          const { title, body } = this.generateNotificationContent(rule.name, event);

          matches.push({
            ruleId: rule.id,
            ruleName: rule.name,
            action: rule.action,
            actionConfig: (rule.actionConfig ?? {}) as Record<string, unknown>,
            recipientUserIds: recipients,
            title,
            body,
            entityType: event.entityType,
            entityId: event.entityId,
          });
        }
      }
    }

    return matches;
  }

  /**
   * Validates rule condition schema to ensure safe, declarative matching without code execution.
   */
  validateConditions(conditions: Record<string, unknown>): void {
    if (!conditions || typeof conditions !== 'object') {
      return;
    }

    // Check prototype manipulation
    const proto: unknown = Object.getPrototypeOf(conditions);
    if (proto !== Object.prototype && proto !== null) {
      throw new BadRequestException(
        'Security violation: Malicious prototype manipulation in conditions',
      );
    }

    const checkRecursively = (obj: unknown) => {
      if (!obj || typeof obj !== 'object') return;

      if (
        Object.prototype.hasOwnProperty.call(obj, '__proto__') ||
        Object.prototype.hasOwnProperty.call(obj, 'constructor') ||
        Object.prototype.hasOwnProperty.call(obj, 'prototype')
      ) {
        throw new BadRequestException(
          'Security violation: Malicious pattern in automation rule conditions',
        );
      }

      for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          throw new BadRequestException(
            'Security violation: Malicious pattern in automation rule conditions',
          );
        }
        checkRecursively(val);
      }
    };
    checkRecursively(conditions);

    const serialized = JSON.stringify(conditions);
    const forbiddenPatterns = [
      /__proto__/i,
      /constructor/i,
      /prototype/i,
      /function/i,
      /eval/i,
      /=>/,
      /script/i,
    ];

    for (const pattern of forbiddenPatterns) {
      if (pattern.test(serialized)) {
        throw new BadRequestException(
          'Security violation: Malicious pattern in automation rule conditions',
        );
      }
    }
  }

  /**
   * Deterministically evaluates condition tree against event payload without eval or script execution.
   */
  private matchesDeclarativeConditions(
    conditions: Record<string, unknown>,
    payload: Record<string, unknown>,
  ): boolean {
    if (!conditions || Object.keys(conditions).length === 0) {
      return true;
    }

    for (const [key, expectedValue] of Object.entries(conditions)) {
      const actualValue = payload[key];

      if (typeof expectedValue === 'object' && expectedValue !== null) {
        const operatorObj = expectedValue as Record<string, unknown>;
        if ('$eq' in operatorObj && actualValue !== operatorObj.$eq) {
          return false;
        }
        if ('$neq' in operatorObj && actualValue === operatorObj.$neq) {
          return false;
        }
        if ('$in' in operatorObj && Array.isArray(operatorObj.$in)) {
          if (!operatorObj.$in.includes(actualValue)) {
            return false;
          }
        }
        if ('$gt' in operatorObj && Number(actualValue) <= Number(operatorObj.$gt)) {
          return false;
        }
        if ('$gte' in operatorObj && Number(actualValue) < Number(operatorObj.$gte)) {
          return false;
        }
        if ('$lt' in operatorObj && Number(actualValue) >= Number(operatorObj.$lt)) {
          return false;
        }
        if ('$lte' in operatorObj && Number(actualValue) > Number(operatorObj.$lte)) {
          return false;
        }
      } else {
        // Direct equality
        if (actualValue !== expectedValue) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * Resolves notification recipients based on declarative action code.
   */
  private async resolveRecipients(
    action: string,
    event: AutomationTriggerEvent,
  ): Promise<string[]> {
    const recipients = new Set<string>();

    switch (action) {
      case 'NOTIFY_OWNER': {
        if (event.entityType === 'TASK') {
          const task = await this.prisma.task.findUnique({
            where: { id: event.entityId },
            include: { project: true },
          });
          if (task?.project?.ownerId) {
            recipients.add(task.project.ownerId);
          }
          if (task?.createdBy) {
            recipients.add(task.createdBy);
          }
        } else if (event.entityType === 'PROJECT') {
          const project = await this.prisma.project.findUnique({
            where: { id: event.entityId },
          });
          if (project?.ownerId) {
            recipients.add(project.ownerId);
          }
        }
        break;
      }

      case 'NOTIFY_ASSIGNEE': {
        if (event.entityType === 'TASK') {
          const task = await this.prisma.task.findUnique({
            where: { id: event.entityId },
          });
          if (task?.assigneeId) {
            recipients.add(task.assigneeId);
          }
        }
        break;
      }

      case 'NOTIFY_MANAGER': {
        if (event.entityType === 'PROJECT') {
          const project = await this.prisma.project.findUnique({
            where: { id: event.entityId },
          });
          if (project?.ownerId) {
            recipients.add(project.ownerId);
          }
        }
        const managers = await this.prisma.membership.findMany({
          where: {
            tenantId: event.tenantId,
            role: { in: ['OWNER', 'ADMIN', 'MANAGER'] },
          },
          select: { userId: true },
        });
        for (const m of managers) {
          recipients.add(m.userId);
        }
        break;
      }

      case 'NOTIFY_APPROVER': {
        if (event.entityType === 'AGENT_APPROVAL' || event.entityType === 'AGENT') {
          const approvers = await this.prisma.membership.findMany({
            where: {
              tenantId: event.tenantId,
              role: { in: ['OWNER', 'ADMIN', 'MANAGER'] },
            },
            select: { userId: true },
          });
          for (const a of approvers) {
            recipients.add(a.userId);
          }
        }
        break;
      }

      default:
        this.logger.warn(
          `Unknown automation action: ${action} for tenant ${event.tenantId}`,
          AutomationRuleEngine.name,
        );
        break;
    }

    return Array.from(recipients);
  }

  /**
   * Generates human-readable notification subject and message body.
   */
  private generateNotificationContent(
    ruleName: string,
    event: AutomationTriggerEvent,
  ): { title: string; body: string } {
    const title = `[Automation] ${ruleName}`;
    const body = `Automated rule "${ruleName}" was triggered for ${event.entityType} ${event.entityId}.`;
    return { title, body };
  }
}
