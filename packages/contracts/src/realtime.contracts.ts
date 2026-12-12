export type CommentEntityTypeDto = 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
export type ActivityActorTypeDto = 'USER' | 'AGENT' | 'SYSTEM' | 'INTEGRATION';

export interface CommentResponse {
  id: string;
  tenantId: string;
  authorId: string;
  entityType: CommentEntityTypeDto;
  entityId: string;
  content: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  author?: {
    id: string;
    name: string;
    avatarUrl?: string | null;
  };
}

export interface ActivityResponse {
  id: string;
  tenantId: string;
  actorType: ActivityActorTypeDto;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface UserPresence {
  userId: string;
  tenantId: string;
  userName?: string;
  status: 'ONLINE' | 'AWAY' | 'OFFLINE';
  lastSeenAt: string;
  activeResource?: {
    type: string;
    id: string;
  };
}
import { z } from 'zod';

export const WORKSPACE_EVENT_NAME = 'workspace.event';
export const WORKSPACE_PROTOCOL_VERSION = 1;
export const WorkspaceEventTypes = [
  'task.created',
  'task.updated',
  'comment.created',
  'comment.updated',
  'comment.deleted',
  'comment.reaction_changed',
  'activity.created',
  'presence.update',
  'notification.created',
] as const;

/** Invalidation event. Clients fetch authorized data from REST. Redis delivery is best-effort. */
export const WorkspaceEventSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  type: z.enum(WorkspaceEventTypes),
  tenantId: z.uuid(),
  projectId: z.uuid().nullable(),
  resourceId: z.string().min(1).nullable(),
  resourceVersion: z.number().int().positive().nullable(),
});

export type WorkspaceEvent = z.infer<typeof WorkspaceEventSchema>;
export interface WorkspaceSocketIdentity {
  tenantId: string;
  userId: string;
  protocolVersion: 1;
  resyncRequired: true;
}
export interface WorkspaceSocketResync {
  protocolVersion: 1;
  reason: 'BROKER_RECONNECTED';
}
export interface WorkspaceSocketAuth {
  token: string;
  tenantId: string;
}
