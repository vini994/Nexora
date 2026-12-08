import { z } from 'zod';

export const NotificationType = {
  TASK_ASSIGNED: 'TASK_ASSIGNED',
  TASK_DUE_SOON: 'TASK_DUE_SOON',
  DAILY_DIGEST: 'DAILY_DIGEST',
  WEEKLY_PROJECT_HEALTH: 'WEEKLY_PROJECT_HEALTH',
  TASK_OVERDUE: 'TASK_OVERDUE',
  TASK_BLOCKED: 'TASK_BLOCKED',
  MENTION: 'MENTION',
  MEETING_ACTION_ITEM: 'MEETING_ACTION_ITEM',
  APPROVAL_REQUESTED: 'APPROVAL_REQUESTED',
  AGENT_COMPLETED: 'AGENT_COMPLETED',
  INTEGRATION_ERROR: 'INTEGRATION_ERROR',
  PROJECT_RISK: 'PROJECT_RISK',
  BILLING_UPDATE: 'BILLING_UPDATE',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];
export const NotificationTypeEnum = z.enum([
  'TASK_ASSIGNED',
  'TASK_DUE_SOON',
  'DAILY_DIGEST',
  'WEEKLY_PROJECT_HEALTH',
  'TASK_OVERDUE',
  'TASK_BLOCKED',
  'MENTION',
  'MEETING_ACTION_ITEM',
  'APPROVAL_REQUESTED',
  'AGENT_COMPLETED',
  'INTEGRATION_ERROR',
  'PROJECT_RISK',
  'BILLING_UPDATE',
]);

export const NotificationChannel = {
  IN_APP: 'IN_APP',
  EMAIL: 'EMAIL',
} as const;
export type NotificationChannel = (typeof NotificationChannel)[keyof typeof NotificationChannel];
export const NotificationChannelEnum = z.enum(['IN_APP', 'EMAIL']);

export const DigestFrequency = {
  DAILY: 'DAILY',
  WEEKLY: 'WEEKLY',
  NEVER: 'NEVER',
} as const;
export type DigestFrequency = (typeof DigestFrequency)[keyof typeof DigestFrequency];
export const DigestFrequencyEnum = z.enum(['DAILY', 'WEEKLY', 'NEVER']);

export const NotificationDtoSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  type: NotificationTypeEnum,
  title: z.string().min(1).max(255),
  body: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationDto = z.infer<typeof NotificationDtoSchema>;

export const NotificationPreferenceDtoSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  emailEnabled: z.boolean(),
  inAppEnabled: z.boolean(),
  timeZone: z.string().optional(),
  digestFrequency: DigestFrequencyEnum,
  mutedTypes: z.array(NotificationTypeEnum),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type NotificationPreferenceDto = z.infer<typeof NotificationPreferenceDtoSchema>;

export const UpdateNotificationPreferenceSchema = z.object({
  emailEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  timeZone: z.string().max(128).optional(),
  digestFrequency: DigestFrequencyEnum.optional(),
  mutedTypes: z.array(NotificationTypeEnum).optional(),
});
export type UpdateNotificationPreferenceDto = z.infer<typeof UpdateNotificationPreferenceSchema>;

export const AutomationRuleDtoSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string().min(1).max(128),
  trigger: z.string().min(1).max(64),
  conditions: z.record(z.string(), z.unknown()),
  action: z.string().min(1).max(64),
  actionConfig: z.record(z.string(), z.unknown()),
  enabled: z.boolean(),
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AutomationRuleDto = z.infer<typeof AutomationRuleDtoSchema>;

export const CreateAutomationRuleSchema = z.object({
  name: z.string().trim().min(1).max(128),
  trigger: z.enum([
    'TASK_OVERDUE',
    'PROJECT_RISK_HIGH',
    'APPROVAL_REQUESTED',
    'TASK_BLOCKED',
    'TASK_ASSIGNED',
  ]),
  conditions: z.record(z.string(), z.unknown()).optional().default({}),
  action: z.enum(['NOTIFY_OWNER', 'NOTIFY_MANAGER', 'NOTIFY_APPROVER', 'NOTIFY_ASSIGNEE']),
  actionConfig: z.record(z.string(), z.unknown()).optional().default({}),
  enabled: z.boolean().optional().default(true),
});
export type CreateAutomationRuleDto = z.infer<typeof CreateAutomationRuleSchema>;

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  from?: string;
  tenantId?: string;
  idempotencyKey?: string;
}

export interface EmailSendResult {
  messageId: string;
  delivered: boolean;
  timestamp: string;
}
