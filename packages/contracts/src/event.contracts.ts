import { z } from 'zod';

export const EventMetadataSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.string().min(1),
  eventVersion: z.number().int().positive().default(1),
  occurredAt: z.string().datetime(),
  producer: z.string().min(1),
  tenantId: z.string().min(1).optional(),
  correlationId: z.string().min(1).optional(),
  causationId: z.string().min(1).optional(),
});
export type EventMetadata = z.infer<typeof EventMetadataSchema>;

export interface DomainEventEnvelope<TPayload = unknown> {
  metadata: EventMetadata;
  payload: TPayload;
}

// Phase 5 Canonical Event Envelope
export const EventEnvelopeSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.string().min(1),
  version: z.number().int().positive().default(1),
  tenantId: z.string().min(1),
  aggregateType: z.string().min(1),
  aggregateId: z.string().min(1),
  occurredAt: z.string().datetime(),
  correlationId: z.string().min(1).optional(),
  causationId: z.string().min(1).optional(),
  payload: z.unknown(),
});

export interface EventEnvelope<TPayload = unknown> {
  eventId: string;
  eventType: string;
  version: number;
  tenantId: string;
  aggregateType: string;
  aggregateId: string;
  occurredAt: string;
  correlationId?: string;
  causationId?: string;
  payload: TPayload;
}

// Domain-Oriented Topics
export const DOMAIN_TOPICS = {
  PROJECT_EVENTS: 'project-events',
  TASK_EVENTS: 'task-events',
  COMMENT_EVENTS: 'comment-events',
  MEETING_EVENTS: 'meeting-events',
  DOCUMENT_EVENTS: 'document-events',
  INTEGRATION_EVENTS: 'integration-events',
  AGENT_EVENTS: 'agent-events',
  NOTIFICATION_EVENTS: 'notification-events',
  BILLING_EVENTS: 'billing-events',
  GOVERNANCE_EVENTS: 'governance-events',
  ACTIVITY_EVENTS: 'activity-events',
} as const;

export type DomainTopic = (typeof DOMAIN_TOPICS)[keyof typeof DOMAIN_TOPICS];

export function getDomainTopicForAggregate(aggregateType: string): string {
  switch (aggregateType.toUpperCase()) {
    case 'PROJECT':
      return DOMAIN_TOPICS.PROJECT_EVENTS;
    case 'TASK':
      return DOMAIN_TOPICS.TASK_EVENTS;
    case 'COMMENT':
      return DOMAIN_TOPICS.COMMENT_EVENTS;
    case 'MEETING':
      return DOMAIN_TOPICS.MEETING_EVENTS;
    case 'DOCUMENT':
      return DOMAIN_TOPICS.DOCUMENT_EVENTS;
    case 'INTEGRATION':
      return DOMAIN_TOPICS.INTEGRATION_EVENTS;
    case 'AGENT':
      return DOMAIN_TOPICS.AGENT_EVENTS;
    case 'NOTIFICATION':
      return DOMAIN_TOPICS.NOTIFICATION_EVENTS;
    case 'JOB':
      return 'nexora.jobs-dlq';
    case 'GOVERNANCE':
      return DOMAIN_TOPICS.GOVERNANCE_EVENTS;
    case 'BILLING':
      return DOMAIN_TOPICS.BILLING_EVENTS;
    case 'ACTIVITY':
      return DOMAIN_TOPICS.ACTIVITY_EVENTS;
    default:
      return 'nexora.domain.events';
  }
}

export function getDeadLetterTopic(topic: string): string {
  return `${topic}-dlq`;
}

export const INTERNAL_PING_EVENT_TYPE = 'nexora.internal.ping.v1';
export const INTERNAL_PING_TOPIC = 'nexora.internal.ping';

export const InternalPingPayloadSchema = z.object({
  pingId: z.string().min(1),
  source: z.string().min(1),
  sentAt: z.string().datetime(),
});
export type InternalPingPayload = z.infer<typeof InternalPingPayloadSchema>;

// Domain Event Types & Channels for Phase 4
export const DOMAIN_EVENT_TOPIC = 'nexora.domain.events';

export const TASK_CREATED_EVENT = 'task.created';
export const TASK_UPDATED_EVENT = 'task.updated';
export const COMMENT_CREATED_EVENT = 'comment.created';
export const ACTIVITY_CREATED_EVENT = 'activity.created';

export interface TaskCreatedPayload {
  taskId: string;
  projectId: string;
  tenantId: string;
  title: string;
  status: string;
  createdBy: string;
}

export interface TaskUpdatedPayload {
  taskId: string;
  projectId: string;
  tenantId: string;
  title: string;
  status: string;
  previousStatus?: string;
  priority: string;
  version: number;
  updatedBy: string;
}

export interface CommentCreatedPayload {
  commentId: string;
  tenantId: string;
  entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
  entityId: string;
  authorId: string;
  content: string;
  projectId?: string;
}

export interface ActivityCreatedPayload {
  activityId: string;
  tenantId: string;
  actorType: 'USER' | 'AGENT' | 'SYSTEM' | 'INTEGRATION';
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown> | null;
  projectId?: string;
}
