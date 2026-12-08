import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { AppException } from '@nexora/common';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { EntitlementService, PrismaService } from '@nexora/database';
import { AuditService } from '../audit/audit.service';
import { normalizeEmail } from '../auth/auth.service';
import type { AddMemberDto, UpdateMemberRoleDto } from './memberships.dto';

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  async listForTenant(tenantId: string) {
    return this.prisma.membership.findMany({
      where: {
        tenantId,
        status: { not: 'REMOVED' },
      },
      select: {
        id: true,
        tenantId: true,
        userId: true,
        role: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            avatarUrl: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addMember(actor: ActorContext, tenant: TenantContext, dto: AddMemberDto) {
    if (dto.role === 'OWNER' && tenant.role !== 'OWNER') {
      throw new AppException(
        'Only an OWNER can assign the OWNER role',
        'FORBIDDEN_ROLE_ASSIGNMENT',
        HttpStatus.FORBIDDEN,
      );
    }

    const email = normalizeEmail(dto.email);
    const targetUser = await this.prisma.user.findUnique({ where: { email } });
    if (!targetUser) {
      throw new AppException('User not found for email', 'USER_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (!['test', 'development'].includes(this.env.NODE_ENV) && !targetUser.emailVerifiedAt)
      throw new AppException(
        'Use an invitation for an unverified address',
        'EMAIL_NOT_VERIFIED',
        HttpStatus.FORBIDDEN,
      );
    const membership = await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenant.tenantId);
      const existing = await tx.membership.findUnique({
        where: {
          tenantId_userId: {
            tenantId: tenant.tenantId,
            userId: targetUser.id,
          },
        },
      });

      if (existing && existing.status !== 'REMOVED') {
        throw new AppException(
          'User already has a membership in this tenant',
          'MEMBERSHIP_ALREADY_EXISTS',
          HttpStatus.CONFLICT,
        );
      }

      await this.entitlements.reserveResource(tx, tenant.tenantId, 'members');
      return existing
        ? await tx.membership.update({
            where: { id: existing.id },
            data: { role: dto.role, status: 'ACTIVE' },
          })
        : await tx.membership.create({
            data: {
              tenantId: tenant.tenantId,
              userId: targetUser.id,
              role: dto.role,
              status: 'ACTIVE',
            },
          });
    });

    await this.auditService.record({
      action: 'membership.created',
      actorUserId: actor.userId,
      tenantId: tenant.tenantId,
      targetType: 'membership',
      targetId: membership.id,
      metadata: { targetUserId: targetUser.id, role: dto.role },
    });

    return membership;
  }

  async updateRole(
    actor: ActorContext,
    tenant: TenantContext,
    membershipId: string,
    dto: UpdateMemberRoleDto,
  ) {
    const { target, updated, previousRole } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenant.tenantId}::uuid FOR UPDATE`;
      const target = await tx.membership.findUnique({
        where: { id: membershipId },
      });

      if (!target) {
        throw new AppException(
          'Membership not found',
          'MEMBERSHIP_NOT_FOUND',
          HttpStatus.NOT_FOUND,
        );
      }

      if (target.tenantId !== tenant.tenantId) {
        throw new AppException(
          'Cross-tenant membership access is forbidden',
          'CROSS_TENANT_ACCESS_DENIED',
          HttpStatus.FORBIDDEN,
        );
      }

      if (target.userId === actor.userId) {
        throw new AppException(
          'Users cannot modify their own role',
          'SELF_ROLE_CHANGE_FORBIDDEN',
          HttpStatus.FORBIDDEN,
        );
      }

      if ((dto.role === 'OWNER' || target.role === 'OWNER') && tenant.role !== 'OWNER') {
        throw new AppException(
          'Only an OWNER can modify or assign the OWNER role',
          'FORBIDDEN_ROLE_ASSIGNMENT',
          HttpStatus.FORBIDDEN,
        );
      }

      if (target.role === 'OWNER' && dto.role !== 'OWNER') {
        const ownerCount = await tx.membership.count({
          where: { tenantId: tenant.tenantId, role: 'OWNER', status: 'ACTIVE' },
        });
        if (ownerCount <= 1) {
          throw new AppException(
            'Cannot demote the last active OWNER of the tenant',
            'LAST_OWNER_PROTECTED',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      const previousRole = target.role;
      const updated = await tx.membership.update({
        where: { id: target.id },
        data: { role: dto.role },
      });

      return { target, updated, previousRole };
    });

    await this.auditService.record({
      action: 'membership.role_changed',
      actorUserId: actor.userId,
      tenantId: tenant.tenantId,
      targetType: 'membership',
      targetId: updated.id,
      metadata: {
        targetUserId: target.userId,
        previousRole,
        newRole: dto.role,
      },
    });

    return updated;
  }

  async removeMember(actor: ActorContext, tenant: TenantContext, membershipId: string) {
    const { target, updated } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenant.tenantId}::uuid FOR UPDATE`;
      const target = await tx.membership.findUnique({
        where: { id: membershipId },
      });

      if (!target) {
        throw new AppException(
          'Membership not found',
          'MEMBERSHIP_NOT_FOUND',
          HttpStatus.NOT_FOUND,
        );
      }

      if (target.tenantId !== tenant.tenantId) {
        throw new AppException(
          'Cross-tenant membership access is forbidden',
          'CROSS_TENANT_ACCESS_DENIED',
          HttpStatus.FORBIDDEN,
        );
      }

      if (target.role === 'OWNER') {
        if (tenant.role !== 'OWNER') {
          throw new AppException(
            'Only an OWNER can remove an OWNER',
            'FORBIDDEN_ROLE_ASSIGNMENT',
            HttpStatus.FORBIDDEN,
          );
        }
        const ownerCount = await tx.membership.count({
          where: { tenantId: tenant.tenantId, role: 'OWNER', status: 'ACTIVE' },
        });
        if (ownerCount <= 1) {
          throw new AppException(
            'Cannot remove the last active OWNER of the tenant',
            'LAST_OWNER_PROTECTED',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      const updated = await tx.membership.update({
        where: { id: target.id },
        data: { status: 'REMOVED' },
      });

      await tx.projectMember.deleteMany({
        where: { userId: target.userId, project: { tenantId: tenant.tenantId } },
      });
      return { target, updated };
    });

    await this.auditService.record({
      action: 'membership.removed',
      actorUserId: actor.userId,
      tenantId: tenant.tenantId,
      targetType: 'membership',
      targetId: updated.id,
      metadata: { targetUserId: target.userId },
    });

    return { removed: true, id: updated.id };
  }
}
