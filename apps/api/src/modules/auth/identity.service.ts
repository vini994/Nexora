import { setTimeout as delay } from 'node:timers/promises';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hashPassword } from '@nexora/auth';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import {
  EntitlementService,
  PrismaService,
  type IdentityChallengeKind,
  type Prisma,
} from '@nexora/database';
import { EmailProviderRegistry } from '@nexora/integrations';
import { AuditService } from '../audit/audit.service';
import { normalizeEmail } from './auth.service';
import type { InviteMemberDto } from './auth.dto';
import { SessionsService, secretToken, tokenDigest } from './sessions.service';

@Injectable()
export class IdentityService {
  constructor(
    private readonly db: PrismaService,
    private readonly sessions: SessionsService,
    private readonly entitlements: EntitlementService,
    private readonly audit: AuditService,
    private readonly mail: EmailProviderRegistry,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  async requestReset(address: string) {
    const started = Date.now();
    try {
      const email = normalizeEmail(address);
      const user = await this.db.user.findUnique({
        where: { email },
        select: { id: true, status: true },
      });
      if (user?.status === 'ACTIVE') {
        await this.issue('RESET_PASSWORD', email).catch(async () => {
          await this.audit.record({
            action: 'auth.recovery_delivery_failed',
            actorUserId: user.id,
            targetType: 'user',
          });
        });
      }
    } finally {
      if (!['test', 'development'].includes(this.env.NODE_ENV))
        await delay(Math.max(0, 5500 - (Date.now() - started)));
    }
  }

  async requestVerification(actor: ActorContext) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (!user.emailVerifiedAt) await this.issue('VERIFY_EMAIL', user.email);
  }

  async sendInvitation(actor: ActorContext, tenant: TenantContext, input: InviteMemberDto) {
    await this.issue('INVITE', normalizeEmail(input.email), {
      issuedBy: actor.userId,
      tenantId: tenant.tenantId,
      role: input.role,
    });
    await this.audit.record({
      action: 'membership.invited',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'membership',
    });
  }

  async completeReset(token: string, password: string) {
    const digest = tokenDigest(token);
    const entry = await this.db.identityChallenge.findFirst({
      where: { digest, kind: 'RESET_PASSWORD', consumedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!entry) throw this.invalid();
    const user = await this.db.user.findUnique({
      where: { email: entry.email },
      select: { id: true },
    });
    if (!user) throw this.invalid();
    const passwordHash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      await this.sessions.lockUser(tx, user.id);
      await this.claim(tx, digest, 'RESET_PASSWORD', entry.email);
      const updated = await tx.user.updateMany({
        where: { id: user.id, email: entry.email, status: 'ACTIVE' },
        data: { passwordHash },
      });
      if (!updated.count) throw this.invalid();
      const now = new Date();
      await tx.authSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.identityChallenge.updateMany({
        where: {
          email: entry.email,
          kind: 'RESET_PASSWORD',
          consumedAt: null,
          createdAt: { lte: now },
        },
        data: { consumedAt: now },
      });
      await this.audit.record(
        {
          action: 'auth.password_reset',
          actorUserId: user.id,
          targetType: 'user',
          targetId: user.id,
        },
        tx,
      );
    });
  }

  async verifyEmail(actor: ActorContext, token: string) {
    await this.db.$transaction(async (tx) => {
      await this.sessions.lockUser(tx, actor.userId);
      await this.claim(tx, tokenDigest(token), 'VERIFY_EMAIL', actor.email);
      const updated = await tx.user.updateMany({
        where: { id: actor.userId, email: actor.email, status: 'ACTIVE' },
        data: { emailVerifiedAt: new Date() },
      });
      if (!updated.count) throw this.invalid();
      await this.audit.record(
        {
          action: 'auth.email_verified',
          actorUserId: actor.userId,
          targetType: 'user',
          targetId: actor.userId,
        },
        tx,
      );
    });
  }

  async accept(actor: ActorContext, token: string) {
    return this.db.$transaction(async (tx) => {
      const invite = await this.claim(tx, tokenDigest(token), 'INVITE', actor.email);
      if (
        !invite.tenantId ||
        !invite.issuedBy ||
        !invite.role ||
        ['OWNER', 'ADMIN'].includes(invite.role)
      )
        throw this.invalid();
      const tenantId = invite.tenantId;
      await this.entitlements.lock(tx, tenantId);
      // Hold the issuing membership while revalidating invitation authority.
      const issuers = await tx.$queryRaw<{ valid: boolean }[]>`SELECT true AS valid FROM memberships
        WHERE tenant_id=${tenantId}::uuid AND user_id=${invite.issuedBy}::uuid
        AND status='ACTIVE' AND role IN ('OWNER','ADMIN') FOR UPDATE`;
      const active = await tx.tenant.findFirst({
        where: { id: tenantId, status: 'ACTIVE' },
        select: { id: true },
      });
      const issuer = await tx.user.findUnique({
        where: { id: invite.issuedBy },
        select: { status: true },
      });
      if (!active || !issuers[0]?.valid || issuer?.status !== 'ACTIVE') throw this.invalid();
      const member = await tx.membership.findUnique({
        where: { tenantId_userId: { tenantId, userId: actor.userId } },
      });
      if (member?.status === 'SUSPENDED') throw this.invalid();
      if (member?.status === 'ACTIVE') throw new ConflictException('Membership already active');
      if (!member || member.status === 'REMOVED')
        await this.entitlements.assertCapacity(tx, tenantId, 'members', 1n);
      await tx.membership.upsert({
        where: { tenantId_userId: { tenantId, userId: actor.userId } },
        create: { tenantId, userId: actor.userId, role: invite.role, status: 'ACTIVE' },
        update: { role: invite.role, status: 'ACTIVE' },
      });
      await tx.user.updateMany({
        where: { id: actor.userId, email: actor.email, status: 'ACTIVE', emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
      await this.audit.record(
        { action: 'membership.invitation_accepted', tenantId, actorUserId: actor.userId },
        tx,
      );
      return { tenantId };
    });
  }

  private async claim(
    tx: Prisma.TransactionClient,
    digest: string,
    kind: IdentityChallengeKind,
    email: string,
  ) {
    const entries = await tx.identityChallenge.updateManyAndReturn({
      where: { digest, kind, email, consumedAt: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    const record = entries[0];
    if (!record) throw this.invalid();
    return record;
  }

  private invalid() {
    return new BadRequestException('Invalid or expired credential');
  }

  private async issue(
    kind: IdentityChallengeKind,
    email: string,
    invitation?: { tenantId: string; issuedBy: string; role: InviteMemberDto['role'] },
  ) {
    const token = secretToken();
    const digest = tokenDigest(token);
    const expiresAt = new Date(
      Date.now() + (kind === 'RESET_PASSWORD' ? 20 * 60000 : 24 * 3600000),
    );
    const subject =
      kind === 'RESET_PASSWORD'
        ? 'Reset your NEXORA password'
        : kind === 'VERIFY_EMAIL'
          ? 'Verify your NEXORA email'
          : 'NEXORA workspace invitation';
    const body = `Your one-time code: ${token}\nExpires: ${expiresAt.toISOString()}.`;
    const created = await this.db.$transaction(async (tx) => {
      const scope = `identity:${kind}:${invitation?.tenantId ?? ''}:${email}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope},0))`;
      const recent = await tx.identityChallenge.count({
        where: {
          kind,
          email,
          tenantId: invitation?.tenantId ?? null,
          createdAt: { gte: new Date(Date.now() - 3600000) },
        },
      });
      if (recent >= 3) return false;
      await tx.identityChallenge.create({
        data: { digest, kind, email, expiresAt, ...invitation },
      });
      return true;
    });
    if (!created) return;
    try {
      if (this.env.NODE_ENV === 'test' || this.env.NODE_ENV === 'development') {
        if (!this.env.IDENTITY_EMAIL_API_KEY) {
          await this.mail.getProvider('memory').sendEmail({
            to: email,
            subject,
            text: body,
            html: '<p>' + body + '</p>',
            tenantId: invitation?.tenantId,
          });
          return;
        }
      }
      if (!this.env.IDENTITY_EMAIL_API_KEY || !this.env.IDENTITY_EMAIL_FROM)
        throw new Error('Identity mail transport unavailable');
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `Bearer ${this.env.IDENTITY_EMAIL_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': digest,
        },
        body: JSON.stringify({
          from: this.env.IDENTITY_EMAIL_FROM,
          to: [email],
          subject,
          text: body,
        }),
      });
      if (!response.ok) throw new Error('Identity mail delivery rejected');
      await response.body?.cancel();
    } catch {
      // A timeout may follow acceptance by the provider. The code remains valid until expiry.
      throw new ServiceUnavailableException('Identity email delivery unavailable');
    }
  }
}
