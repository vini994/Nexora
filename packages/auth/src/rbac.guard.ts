import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '@nexora/common';
import {
  type PermissionCode,
  ROLE_PERMISSIONS,
  type RoleCode,
  roleHasPermission,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import {
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
  REQUIRED_ROLES_KEY,
  type RequestWithAuthContext,
  TENANT_SCOPED_KEY,
} from './auth.decorators';

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const targets = [context.getHandler(), context.getClass()];
    const tenantScoped = this.reflector.getAllAndOverride<boolean>(TENANT_SCOPED_KEY, targets);
    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[] | undefined>(
      REQUIRED_ROLES_KEY,
      targets,
    );
    const requiredPermissions = this.reflector.getAllAndOverride<PermissionCode[] | undefined>(
      REQUIRED_PERMISSIONS_KEY,
      targets,
    );

    const needsTenantResolution =
      Boolean(tenantScoped) ||
      (requiredRoles !== undefined && requiredRoles.length > 0) ||
      (requiredPermissions !== undefined && requiredPermissions.length > 0);

    if (!needsTenantResolution) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithAuthContext>();
    const actor = request.actor;
    if (!actor) {
      throw new AppException('Authentication required', 'UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
    }

    if (!actor.tenantId) {
      throw new AppException(
        'Active tenant context is required',
        'TENANT_CONTEXT_REQUIRED',
        HttpStatus.FORBIDDEN,
      );
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: actor.tenantId,
          userId: actor.userId,
        },
      },
      include: {
        tenant: {
          select: {
            id: true,
            slug: true,
            name: true,
            status: true,
          },
        },
      },
    });

    if (!membership || membership.status !== 'ACTIVE' || membership.tenant.status !== 'ACTIVE') {
      throw new AppException(
        'Active tenant membership not found',
        'INVALID_TENANT_MEMBERSHIP',
        HttpStatus.FORBIDDEN,
      );
    }

    const role = membership.role;
    const permissions = ROLE_PERMISSIONS[role];

    request.tenant = {
      tenantId: membership.tenant.id,
      slug: membership.tenant.slug,
      name: membership.tenant.name,
      role,
    };

    request.actor = {
      ...actor,
      tenantId: membership.tenant.id,
      role,
      permissions,
    };

    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(role)) {
      throw new AppException(
        'Insufficient role for this operation',
        'FORBIDDEN_ROLE',
        HttpStatus.FORBIDDEN,
      );
    }

    if (requiredPermissions && requiredPermissions.length > 0) {
      const hasAll = requiredPermissions.every((perm) => roleHasPermission(role, perm));
      if (!hasAll) {
        throw new AppException(
          'Insufficient permissions for this operation',
          'FORBIDDEN_PERMISSION',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    return true;
  }
}
