import { HttpStatus, Injectable } from '@nestjs/common';
import { TokenService } from '@nexora/auth';
import { AppException } from '@nexora/common';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { AuditService } from '../audit/audit.service';
import type { CreateTenantDto } from './tenants.dto';

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
    private readonly auditService: AuditService,
  ) {}

  async createTenant(actor: ActorContext, dto: CreateTenantDto) {
    const slug = dto.slug ?? slugify(dto.name);
    if (!slug) {
      throw new AppException('Invalid tenant slug', 'VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
    }

    const existing = await this.prisma.tenant.findUnique({ where: { slug } });
    if (existing) {
      throw new AppException(
        'Tenant slug is already taken',
        'TENANT_SLUG_EXISTS',
        HttpStatus.CONFLICT,
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: dto.name.trim(),
          slug,
          status: 'ACTIVE',
        },
      });

      const membership = await tx.membership.create({
        data: {
          tenantId: tenant.id,
          userId: actor.userId,
          role: 'OWNER',
          status: 'ACTIVE',
        },
      });

      return { tenant, membership };
    });

    await this.auditService.record({
      action: 'tenant.created',
      actorUserId: actor.userId,
      tenantId: created.tenant.id,
      targetType: 'tenant',
      targetId: created.tenant.id,
      metadata: { slug: created.tenant.slug },
    });

    const accessToken = this.tokenService.signAccessToken({
      userId: actor.userId,
      email: actor.email,
      tenantId: created.tenant.id,
    });

    return {
      tenant: created.tenant,
      membership: created.membership,
      accessToken,
    };
  }

  async rename(actor: ActorContext, tenant: TenantContext, input: string) {
    const name = input.trim();
    if (name.length < 2)
      throw new AppException(
        'Enter a workspace name of at least two characters',
        'VALIDATION_ERROR',
        HttpStatus.BAD_REQUEST,
      );
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.tenant.updateMany({
        where: { id: tenant.tenantId, status: 'ACTIVE' },
        data: { name },
      });
      if (!updated.count)
        throw new AppException('Workspace unavailable', 'TENANT_NOT_FOUND', HttpStatus.NOT_FOUND);
      await this.auditService.record(
        {
          action: 'tenant.renamed',
          actorUserId: actor.userId,
          tenantId: tenant.tenantId,
          targetType: 'tenant',
          targetId: tenant.tenantId,
          metadata: { name },
        },
        tx,
      );
      return { name };
    });
  }

  async getTenant(activeTenant: TenantContext, requestedTenantId?: string) {
    if (requestedTenantId && requestedTenantId !== activeTenant.tenantId) {
      throw new AppException(
        'Cross-tenant access is forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: activeTenant.tenantId },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!tenant) {
      throw new AppException('Tenant not found', 'TENANT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    return tenant;
  }
}
