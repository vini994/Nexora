export const ROLE_CODES = ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const PERMISSIONS = [
  'project.read',
  'project.create',
  'project.update',
  'project.delete',
  'task.read',
  'task.create',
  'task.update',
  'task.delete',
  'comment.read',
  'comment.create',
  'comment.update',
  'comment.delete',
  'activity.read',
  'meeting.read',
  'meeting.create',
  'meeting.update',
  'meeting.delete',
  'meeting.process',
  'document.read',
  'document.upload',
  'document.delete',
  'agent.execute',
  'agent.approve',
  'integration.read',
  'integration.manage',
  'ai.query',
  'ai.risk_analysis',
  'ai.manage_budget',
  'audit.read',
  'tenant.read',
  'tenant.manage',
  'membership.read',
  'membership.manage',
] as const;

export type PermissionCode = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  OWNER: PERMISSIONS,
  ADMIN: [
    'project.read',
    'project.create',
    'project.update',
    'project.delete',
    'task.read',
    'task.create',
    'task.update',
    'task.delete',
    'comment.read',
    'comment.create',
    'comment.update',
    'comment.delete',
    'activity.read',
    'meeting.read',
    'meeting.create',
    'meeting.update',
    'meeting.process',
    'meeting.update',
    'meeting.delete',
    'meeting.process',
    'document.read',
    'document.upload',
    'document.delete',
    'agent.execute',
    'agent.approve',
    'integration.read',
    'integration.manage',
    'ai.query',
    'ai.risk_analysis',
    'ai.manage_budget',
    'audit.read',
    'tenant.read',
    'tenant.manage',
    'membership.read',
    'membership.manage',
  ],
  MANAGER: [
    'project.read',
    'project.create',
    'project.update',
    'project.delete',
    'task.read',
    'task.create',
    'task.update',
    'task.delete',
    'comment.read',
    'comment.create',
    'comment.update',
    'comment.delete',
    'activity.read',
    'meeting.read',
    'meeting.create',
    'meeting.update',
    'meeting.process',
    'meeting.update',
    'meeting.delete',
    'meeting.process',
    'document.read',
    'document.upload',
    'document.delete',
    'agent.execute',
    'agent.approve',
    'integration.read',
    'ai.query',
    'ai.risk_analysis',
    'tenant.read',
    'membership.read',
  ],
  MEMBER: [
    'project.read',
    'task.read',
    'task.create',
    'task.update',
    'comment.read',
    'comment.create',
    'comment.update',
    'comment.delete',
    'activity.read',
    'meeting.read',
    'meeting.create',
    'meeting.update',
    'meeting.process',
    'document.read',
    'document.upload',
    'integration.read',
    'agent.execute',
    'ai.query',
    'tenant.read',
    'membership.read',
  ],
  VIEWER: [
    'project.read',
    'task.read',
    'comment.read',
    'activity.read',
    'meeting.read',
    'document.read',
    'tenant.read',
    'membership.read',
  ],
};

export function roleHasPermission(role: RoleCode, permission: PermissionCode): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export interface TenantContext {
  tenantId: string;
  slug: string;
  name: string;
  role: RoleCode;
}

export interface ActorContext {
  sessionId?: string;
  userId: string;
  email: string;
  name: string;
  tenantId?: string;
  role?: RoleCode;
  permissions?: readonly PermissionCode[];
}
