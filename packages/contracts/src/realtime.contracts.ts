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
