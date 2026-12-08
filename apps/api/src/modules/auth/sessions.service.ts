import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { TokenService } from '@nexora/auth';
import type { ActorContext } from '@nexora/contracts';
import { PrismaService, type Prisma } from '@nexora/database';
import { AuditService } from '../audit/audit.service';

export const refreshLifetime = 30 * 86400 * 1000;
export const secretToken = () => randomBytes(32).toString('base64url');
export const tokenDigest = (value: string) => createHash('sha256').update(value).digest('hex');
export const validSecret = (value: string | undefined): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

@Injectable()
export class SessionsService {
  constructor(
    private readonly db: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  async issue(
    user: { id: string; email: string },
    tenantId?: string,
    authenticatedPasswordHash?: string,
  ) {
    const refresh = secretToken();
    const expiresAt = new Date(Date.now() + refreshLifetime);
    const session = await this.db.$transaction(async (tx) => {
      await this.lockUser(tx, user.id);
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (
        current.status !== 'ACTIVE' ||
        (authenticatedPasswordHash && current.passwordHash !== authenticatedPasswordHash)
      )
        throw new UnauthorizedException('Authentication changed');
      return tx.authSession.create({
        data: {
          userId: user.id,
          tenantId,
          expiresAt,
          tokens: { create: { digest: tokenDigest(refresh) } },
        },
      });
    });
    return {
      refresh,
      expiresAt,
      sessionId: session.id,
      tenantId: session.tenantId,
      accessToken: this.tokens.signAccessToken({
        userId: user.id,
        email: user.email,
        tenantId,
        sessionId: session.id,
      }),
    };
  }

  async rotate(raw: string | undefined) {
    if (!validSecret(raw)) throw new UnauthorizedException('Invalid refresh credential');
    const next = secretToken();
    const digest = tokenDigest(raw);
    const result = await this.db.$transaction(async (tx) => {
      const initial = await tx.refreshCredential.findUnique({
        where: { digest },
        select: { session: { select: { userId: true } } },
      });
      if (!initial) return null;
      await this.lockUser(tx, initial.session.userId);
      const entry = await tx.refreshCredential.findUnique({
        where: { digest },
        include: { session: { include: { user: true } } },
      });
      const session = entry?.session;
      const now = new Date();
      if (!entry || !session || session.revokedAt || session.expiresAt <= now) return null;
      if (entry.consumedAt) {
        await tx.authSession.update({ where: { id: session.id }, data: { revokedAt: now } });
        await this.audit.record(
          {
            action: 'auth.refresh_reuse',
            tenantId: session.tenantId ?? undefined,
            actorUserId: session.userId,
            targetType: 'session',
            targetId: session.id,
          },
          tx,
        );
        return null;
      }
      const membership = session.tenantId
        ? await tx.membership.findFirst({
            where: {
              tenantId: session.tenantId,
              userId: session.userId,
              status: 'ACTIVE',
              tenant: { status: 'ACTIVE' },
            },
          })
        : null;
      if (session.user.status !== 'ACTIVE' || (session.tenantId && !membership)) {
        await tx.authSession.update({ where: { id: session.id }, data: { revokedAt: now } });
        return null;
      }
      await tx.refreshCredential.update({ where: { digest }, data: { consumedAt: now } });
      await tx.authSession.update({
        where: { id: session.id },
        data: {
          usedAt: now,
          tokens: { create: { digest: tokenDigest(next) } },
        },
      });
      return session;
    });
    if (!result) throw new UnauthorizedException('Invalid refresh credential');
    return {
      refresh: next,
      expiresAt: result.expiresAt,
      sessionId: result.id,
      tenantId: result.tenantId,
      accessToken: this.tokens.signAccessToken({
        userId: result.userId,
        email: result.user.email,
        tenantId: result.tenantId ?? undefined,
        sessionId: result.id,
      }),
    };
  }

  list(actor: ActorContext) {
    return this.db.authSession.findMany({
      where: { userId: actor.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, tenantId: true, createdAt: true, expiresAt: true, usedAt: true },
      orderBy: { usedAt: 'desc' },
      take: 100,
    });
  }

  async revoke(actor: ActorContext, id: string) {
    await this.db.$transaction(async (tx) => {
      await this.lockUser(tx, actor.userId);
      const result = await tx.authSession.updateMany({
        where: { id, userId: actor.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count)
        await this.audit.record(
          {
            action: 'auth.session_revoked',
            actorUserId: actor.userId,
            targetType: 'session',
            targetId: id,
          },
          tx,
        );
    });
  }

  async switchTenant(actor: ActorContext, tenantId: string) {
    if (!actor.sessionId) return;
    await this.db.$transaction(async (tx) => {
      await this.lockUser(tx, actor.userId);
      const result = await tx.authSession.updateMany({
        where: {
          id: actor.sessionId,
          userId: actor.userId,
          tenantId: actor.tenantId ?? null,
          expiresAt: { gt: new Date() },
          revokedAt: null,
          user: {
            memberships: { some: { tenantId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } } },
          },
        },
        data: { tenantId },
      });
      if (!result.count) throw new UnauthorizedException('Session changed');
    });
  }

  async lockUser(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId}::uuid FOR UPDATE`;
  }
}
