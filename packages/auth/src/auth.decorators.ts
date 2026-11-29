import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { ActorContext, PermissionCode, RoleCode, TenantContext } from '@nexora/contracts';

export const IS_PUBLIC_KEY = 'isPublic';
export const TENANT_SCOPED_KEY = 'tenantScoped';
export const REQUIRED_ROLES_KEY = 'requiredRoles';
export const REQUIRED_PERMISSIONS_KEY = 'requiredPermissions';

export const Public = (): ReturnType<typeof SetMetadata> => SetMetadata(IS_PUBLIC_KEY, true);

export const TenantScoped = (): ReturnType<typeof SetMetadata> =>
  SetMetadata(TENANT_SCOPED_KEY, true);

export const RequireRoles = (...roles: RoleCode[]): ReturnType<typeof SetMetadata> =>
  SetMetadata(REQUIRED_ROLES_KEY, roles);

export const RequirePermissions = (
  ...permissions: PermissionCode[]
): ReturnType<typeof SetMetadata> => SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export interface RequestWithAuthContext {
  actor?: ActorContext;
  tenant?: TenantContext;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ActorContext | undefined => {
    const request = ctx.switchToHttp().getRequest<RequestWithAuthContext>();
    return request.actor;
  },
);

export const CurrentActor = CurrentUser;

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext | undefined => {
    const request = ctx.switchToHttp().getRequest<RequestWithAuthContext>();
    return request.tenant;
  },
);
