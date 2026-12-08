import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { hashPassword, TokenService, verifyPassword } from '@nexora/auth';
import { AppException } from '@nexora/common';
import type { ActorContext } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { AuditService } from '../audit/audit.service';
import { SessionsService } from './sessions.service';
import type { LoginDto, RegisterDto, SwitchTenantDto } from './auth.dto';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const failedLoginHash = `scrypt:${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
    private readonly auditService: AuditService,
    private readonly sessions: SessionsService,
  ) {}

  async register(dto: RegisterDto) {
    const email = normalizeEmail(dto.email);
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new AppException(
        'Email is already registered',
        'EMAIL_ALREADY_EXISTS',
        HttpStatus.CONFLICT,
      );
    }

    const passwordHash = await hashPassword(dto.password);

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          name: dto.name.trim(),
          status: 'ACTIVE',
        },
        select: {
          id: true,
          email: true,
          name: true,
          avatarUrl: true,
          status: true,
          createdAt: true,
        },
      });

      let activeTenant: { id: string; name: string; slug: string; role: string } | null = null;

      if (dto.tenantName) {
        const baseSlug = dto.tenantSlug ?? slugify(dto.tenantName);
        if (!baseSlug) {
          throw new AppException('Invalid tenant slug', 'VALIDATION_ERROR', HttpStatus.BAD_REQUEST);
        }
        const existingSlug = await tx.tenant.findUnique({ where: { slug: baseSlug } });
        if (existingSlug) {
          throw new AppException(
            'Tenant slug is already taken',
            'TENANT_SLUG_EXISTS',
            HttpStatus.CONFLICT,
          );
        }

        const tenant = await tx.tenant.create({
          data: {
            name: dto.tenantName.trim(),
            slug: baseSlug,
            status: 'ACTIVE',
          },
        });

        await tx.membership.create({
          data: {
            tenantId: tenant.id,
            userId: user.id,
            role: 'OWNER',
            status: 'ACTIVE',
          },
        });

        activeTenant = {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          role: 'OWNER',
        };
      }

      return { user, activeTenant };
    });

    await this.auditService.record({
      action: 'auth.register',
      actorUserId: result.user.id,
      tenantId: result.activeTenant?.id,
      targetType: 'user',
      targetId: result.user.id,
      metadata: { email: result.user.email },
    });

    const session = await this.sessions.issue(result.user, result.activeTenant?.id);
    return {
      ...session,
      user: result.user,
      activeTenant: result.activeTenant,
    };
  }

  async login(dto: LoginDto) {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          where: { status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
          include: { tenant: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      await verifyPassword(dto.password, failedLoginHash);
      throw new AppException('Invalid credentials', 'INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED);
    }

    const passwordValid = await verifyPassword(dto.password, user.passwordHash);
    if (!passwordValid) {
      await this.auditService.record({
        action: 'auth.login_failed',
        actorUserId: user.id,
        targetType: 'user',
        targetId: user.id,
      });
      throw new AppException('Invalid credentials', 'INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED);
    }

    if (user.status !== 'ACTIVE') {
      throw new AppException('User account is not active', 'USER_INACTIVE', HttpStatus.FORBIDDEN);
    }

    let selectedMembership = user.memberships[0] ?? null;
    if (dto.tenantId) {
      selectedMembership = user.memberships.find((m) => m.tenantId === dto.tenantId) ?? null;
      if (!selectedMembership) {
        throw new AppException(
          'Active membership not found for requested tenant',
          'INVALID_TENANT_MEMBERSHIP',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const activeTenant = selectedMembership
      ? {
          id: selectedMembership.tenant.id,
          name: selectedMembership.tenant.name,
          slug: selectedMembership.tenant.slug,
          role: selectedMembership.role,
        }
      : null;

    await this.auditService.record({
      action: 'auth.login',
      actorUserId: user.id,
      tenantId: activeTenant?.id,
      targetType: 'user',
      targetId: user.id,
    });

    const session = await this.sessions.issue(user, activeTenant?.id, user.passwordHash);
    return {
      ...session,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        status: user.status,
      },
      activeTenant,
    };
  }

  async switchTenant(actor: ActorContext, dto: SwitchTenantDto) {
    const membership = await this.prisma.membership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: dto.tenantId,
          userId: actor.userId,
        },
      },
      include: { tenant: true },
    });

    if (!membership || membership.status !== 'ACTIVE' || membership.tenant.status !== 'ACTIVE') {
      await this.auditService.record({
        action: 'auth.switch_tenant_denied',
        actorUserId: actor.userId,
        targetType: 'tenant',
        targetId: dto.tenantId,
      });
      throw new AppException(
        'Active membership not found for requested tenant',
        'INVALID_TENANT_MEMBERSHIP',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.auditService.record({
      action: 'auth.switch_tenant',
      actorUserId: actor.userId,
      tenantId: membership.tenant.id,
      targetType: 'tenant',
      targetId: membership.tenant.id,
    });

    await this.sessions.switchTenant(actor, membership.tenant.id);
    const accessToken = this.tokenService.signAccessToken({
      sessionId: actor.sessionId,
      userId: actor.userId,
      email: actor.email,
      tenantId: membership.tenant.id,
    });

    return {
      accessToken,
      activeTenant: {
        id: membership.tenant.id,
        name: membership.tenant.name,
        slug: membership.tenant.slug,
        role: membership.role,
      },
    };
  }
}
