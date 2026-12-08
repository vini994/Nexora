import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import {
  BackgroundJobsService,
  EntitlementService,
  OutboxService,
  PrismaService,
  effectivePlan,
  type BillingAccount,
  type JobClaim,
  type Prisma,
} from '@nexora/database';
import { PermanentError } from '@nexora/events';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  BILLING_PROVIDER,
  type BillingEvent,
  type BillingProvider,
  type PaidPlan,
  type SubscriptionSnapshot,
} from './billing-provider';
import type { SimulateBillingDto } from './billing.dto';

const hour = 3600000;

@Injectable()
export class BillingService {
  constructor(
    private readonly db: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly jobs: BackgroundJobsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationsService,
    @Inject(BILLING_PROVIDER) private readonly provider: BillingProvider | null,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  plans() {
    return (['FREE', 'PRO', 'ENTERPRISE'] as const).map((plan) => ({
      plan,
      ...this.entitlements.definition(plan),
    }));
  }

  async subscription(tenantId: string) {
    const account = await this.db.billingAccount.findUnique({ where: { tenantId } });
    return {
      provider: account?.provider ?? null,
      plan: account?.plan ?? 'FREE',
      effectivePlan: effectivePlan(account),
      status: account?.status ?? null,
      periodStart: account?.periodStart ?? null,
      periodEnd: account?.periodEnd ?? null,
      cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
      graceEndsAt: account?.graceEndsAt ?? null,
    };
  }

  usage(tenantId: string) {
    return this.entitlements.summary(tenantId);
  }

  async invoices(tenantId: string) {
    const account = await this.db.billingAccount.findUnique({ where: { tenantId } });
    if (!account?.customerId) return [];
    return this.requireProvider(account).invoices(account.customerId);
  }

  async portal(tenantId: string, actorUserId: string) {
    const account = await this.db.billingAccount.findUnique({ where: { tenantId } });
    if (!account?.customerId) throw new NotFoundException('Billing customer unavailable');
    const provider = this.requireProvider(account);
    const session = await provider.portal(account.customerId);
    await this.audit.record({
      action: 'billing.portal_created',
      tenantId,
      actorUserId,
      targetType: 'billing',
    });
    return { ...session, provider: provider.name };
  }

  async checkout(tenantId: string, actorUserId: string, plan: PaidPlan) {
    const provider = this.requireProvider();
    const intent = await this.db.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      const account = await tx.billingAccount.upsert({
        where: { tenantId },
        create: { tenantId, provider: provider.name },
        update: {},
      });
      this.requireProvider(account);
      if (account.subscriptionId && account.status !== 'CANCELED')
        throw new ConflictException('Manage the existing subscription through the billing portal');
      if (!account.customerId && account.checkoutKey && provider.name === 'stripe') {
        const firstIntent = await tx.auditLog.findFirst({
          where: { tenantId, action: 'billing.checkout_requested' },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true },
        });
        if (!firstIntent || Date.now() - firstIntent.createdAt.getTime() >= 20 * hour)
          throw new ServiceUnavailableException(
            'Stripe customer provisioning requires reconciliation',
          );
      }
      if (
        account.checkoutKey &&
        account.checkoutExpiresAt &&
        account.checkoutExpiresAt > new Date()
      ) {
        if (account.checkoutPlan !== plan)
          throw new ConflictException('An open checkout already exists');
        return {
          key: account.checkoutKey,
          expiresAt: account.checkoutExpiresAt,
          customerId: account.customerId,
        };
      }
      const key = randomUUID();
      const expiresAt = new Date(Math.floor((Date.now() + 2 * hour) / 1000) * 1000);
      await tx.billingAccount.update({
        where: { tenantId },
        data: { checkoutKey: key, checkoutPlan: plan, checkoutExpiresAt: expiresAt },
      });
      await this.audit.record(
        {
          action: 'billing.checkout_requested',
          tenantId,
          actorUserId,
          targetType: 'billing',
          metadata: { plan },
        },
        tx,
      );
      return { key, expiresAt, customerId: account.customerId };
    });
    const customerId = intent.customerId ?? (await provider.createCustomer(tenantId));
    await this.db.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      const account = await tx.billingAccount.findUniqueOrThrow({ where: { tenantId } });
      if (
        account.checkoutKey !== intent.key ||
        (account.customerId && account.customerId !== customerId)
      )
        throw new ConflictException('Checkout state changed');
      if (!account.customerId)
        await tx.billingAccount.update({ where: { tenantId }, data: { customerId } });
    });
    // Handles missed events before opening a new checkout. Repeated requests use the same provider idempotency key.
    if (provider.name === 'stripe' && (await provider.subscription(customerId)))
      throw new ConflictException('Manage the existing subscription through the billing portal');
    const session = await provider.checkout(customerId, plan, intent.key, intent.expiresAt);
    return { ...session, provider: provider.name };
  }

  async receive(event: BillingEvent | null) {
    if (!event) return;
    await this.db.$transaction(async (tx) => {
      const account = await tx.billingAccount.findUnique({
        where: { provider_customerId: { provider: 'stripe', customerId: event.customerId } },
      });
      if (!account) return;
      const receipt = await tx.billingReceipt.createMany({
        data: {
          provider: 'stripe',
          eventId: event.id,
          tenantId: account.tenantId,
          eventType: event.type,
        },
        skipDuplicates: true,
      });
      if (receipt.count)
        await this.jobs.enqueue(tx, {
          tenantId: account.tenantId,
          kind: 'BILLING_RECONCILE',
          key: event.id,
          payload: { eventId: event.id },
          timeoutMs: 20000,
        });
    });
  }

  async reconcile(job: JobClaim) {
    const tenantId = job.tenantId;
    const { eventId, localPeriodEnd } = job.payload as {
      eventId?: string;
      localPeriodEnd?: string;
    };
    if (localPeriodEnd)
      return this.jobs.complete(job, async (tx) => {
        await this.entitlements.lock(tx, tenantId);
        const account = await tx.billingAccount.findUnique({ where: { tenantId } });
        if (
          account?.provider !== 'local' ||
          !account.cancelAtPeriodEnd ||
          !account.periodEnd ||
          account.periodEnd.toISOString() !== localPeriodEnd ||
          account.periodEnd > new Date()
        )
          return { changed: false };
        await this.apply(tx, account, null);
        return { changed: true };
      });
    const before = await this.db.billingAccount.findUnique({ where: { tenantId } });
    if (before?.provider !== 'stripe' || !before.customerId)
      throw new PermanentError('Stripe billing account unavailable');
    const provider = this.requireProvider(before);
    if (eventId) {
      const event = await this.db.billingReceipt.findFirst({
        where: { provider: 'stripe', eventId, tenantId },
      });
      if (!event) throw new PermanentError('Billing receipt unavailable');
      if (event.appliedAt) return this.jobs.complete(job, async () => ({ duplicate: true }));
    }
    const snapshot = await provider.subscription(before.customerId);
    return this.jobs.complete(job, async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      const account = await tx.billingAccount.findUniqueOrThrow({ where: { tenantId } });
      if (account.customerId !== before.customerId || account.revision !== before.revision)
        throw new Error('Billing state changed during reconciliation');
      await this.apply(tx, account, snapshot);
      if (eventId)
        await tx.billingReceipt.updateMany({
          where: { provider: 'stripe', eventId, tenantId },
          data: { appliedAt: new Date() },
        });
      return { reconciled: true };
    });
  }

  async expireGrace(job: JobClaim) {
    return this.jobs.complete(job, async (tx) => {
      await this.entitlements.lock(tx, job.tenantId);
      const account = await tx.billingAccount.findUnique({ where: { tenantId: job.tenantId } });
      if (
        !account ||
        account.status !== 'PAST_DUE' ||
        !account.graceEndsAt ||
        account.graceNotifiedAt ||
        account.graceEndsAt.toISOString() !== job.key ||
        account.graceEndsAt > new Date()
      )
        return { changed: false };
      await tx.billingAccount.update({
        where: { tenantId: job.tenantId },
        data: { graceNotifiedAt: new Date() },
      });
      await this.changed(
        tx,
        account.tenantId,
        'billing.grace_expired',
        'The payment grace period ended. Free plan limits now apply.',
      );
      return { changed: true };
    });
  }

  async simulate(tenantId: string, actorUserId: string, input: SimulateBillingDto) {
    if (this.provider?.name !== 'local') throw new NotFoundException();
    await this.db.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      const account = await tx.billingAccount.findUnique({ where: { tenantId } });
      if (!account?.customerId || account.provider !== 'local')
        throw new NotFoundException('Local billing account unavailable');
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 24 * hour);
      if (input.action === 'ACTIVATE') {
        if (
          !input.checkoutId ||
          account.checkoutKey !== input.checkoutId ||
          !account.checkoutPlan ||
          account.checkoutPlan === 'FREE' ||
          !account.checkoutExpiresAt ||
          account.checkoutExpiresAt <= now
        )
          throw new ConflictException('Local checkout is missing or expired');
        await this.apply(
          tx,
          account,
          {
            id: `local_sub_${input.checkoutId}`,
            customerId: account.customerId,
            plan: account.checkoutPlan,
            status: 'ACTIVE',
            periodStart: now,
            periodEnd: end,
            cancelAtPeriodEnd: false,
          },
          actorUserId,
        );
        return;
      }

      if (
        !account.subscriptionId ||
        account.plan === 'FREE' ||
        account.status === 'CANCELED' ||
        !account.periodStart ||
        !account.periodEnd
      )
        throw new ConflictException('No local subscription');
      if (input.action === 'CANCEL') {
        await this.apply(tx, account, null, actorUserId);
        return;
      }
      if (input.action === 'CHANGE_PLAN' && !input.plan)
        throw new ConflictException('A target plan is required');
      if (input.action === 'RENEW' && account.cancelAtPeriodEnd)
        throw new ConflictException('Cancellation is scheduled');
      await this.apply(
        tx,
        account,
        {
          id: account.subscriptionId,
          customerId: account.customerId,
          plan: input.action === 'CHANGE_PLAN' && input.plan ? input.plan : account.plan,
          status:
            input.action === 'PAYMENT_FAILED'
              ? 'PAST_DUE'
              : ['PAYMENT_RECOVERED', 'RENEW'].includes(input.action)
                ? 'ACTIVE'
                : account.status,
          periodStart: input.action === 'RENEW' ? now : account.periodStart,
          periodEnd: input.action === 'RENEW' ? end : account.periodEnd,
          cancelAtPeriodEnd: input.action === 'SCHEDULE_CANCEL' || account.cancelAtPeriodEnd,
        },
        actorUserId,
      );
    });
    return this.subscription(tenantId);
  }

  private async apply(
    tx: Prisma.TransactionClient,
    account: BillingAccount,
    snapshot: SubscriptionSnapshot | null,
    actorUserId?: string,
  ) {
    if (snapshot && snapshot.customerId !== account.customerId)
      throw new PermanentError('Billing customer mismatch');
    const status = snapshot?.status ?? 'CANCELED';
    const subscriptionId = snapshot?.id ?? account.subscriptionId;
    const existingGrace = subscriptionId === account.subscriptionId ? account.graceEndsAt : null;
    const plan = snapshot?.plan ?? 'FREE';
    const graceEndsAt =
      status === 'PAST_DUE'
        ? (existingGrace ?? new Date(Date.now() + this.env.BILLING_GRACE_HOURS * hour))
        : status === 'UNPAID' || status === 'PAUSED'
          ? existingGrace
          : null;
    const gracePlan = graceEndsAt
      ? existingGrace
        ? account.gracePlan
        : subscriptionId === account.subscriptionId &&
            (account.status === 'ACTIVE' || account.status === 'TRIALING')
          ? account.plan
          : 'FREE'
      : null;
    const cancelAtPeriodEnd = snapshot?.cancelAtPeriodEnd ?? false;
    const periodStart = snapshot?.periodStart ?? account.periodStart;
    const periodEnd = snapshot?.periodEnd ?? account.periodEnd;
    const sameState =
      account.plan === plan &&
      account.status === status &&
      account.subscriptionId === subscriptionId &&
      account.cancelAtPeriodEnd === cancelAtPeriodEnd;
    if (
      sameState &&
      account.periodStart?.getTime() === periodStart?.getTime() &&
      account.periodEnd?.getTime() === periodEnd?.getTime()
    )
      return;
    const sameGrace = account.graceEndsAt?.getTime() === graceEndsAt?.getTime();
    await tx.billingAccount.update({
      where: { tenantId: account.tenantId },
      data: {
        subscriptionId,
        plan,
        status,
        periodStart,
        periodEnd,
        cancelAtPeriodEnd,
        graceEndsAt,
        gracePlan,
        ...(sameGrace ? {} : { graceNotifiedAt: null }),
        ...(snapshot ? { checkoutKey: null, checkoutPlan: null, checkoutExpiresAt: null } : {}),
        revision: { increment: 1 },
      },
    });
    if (status === 'PAST_DUE' && graceEndsAt)
      await this.jobs.enqueue(tx, {
        tenantId: account.tenantId,
        kind: 'BILLING_GRACE_EXPIRE',
        key: graceEndsAt.toISOString(),
        scheduledAt: graceEndsAt,
        payload: {},
      });
    if (account.provider === 'local' && cancelAtPeriodEnd && periodEnd) {
      const localPeriodEnd = periodEnd.toISOString();
      await this.jobs.enqueue(tx, {
        tenantId: account.tenantId,
        kind: 'BILLING_RECONCILE',
        key: `local:${localPeriodEnd}`,
        scheduledAt: periodEnd,
        payload: { localPeriodEnd },
      });
    }
    if (!sameState) {
      const event =
        status === 'PAST_DUE' && account.status !== status
          ? 'billing.payment_failed'
          : 'billing.subscription_changed';
      await this.changed(
        tx,
        account.tenantId,
        event,
        event === 'billing.payment_failed'
          ? 'A subscription payment failed. Review billing to restore payment.'
          : `Subscription updated to ${plan} (${status}).`,
        {
          plan,
          previousPlan: account.plan,
          status,
          previousStatus: account.status,
          cancelAtPeriodEnd,
        },
        actorUserId,
      );
    } else {
      await this.audit.record(
        {
          action: 'billing.period_updated',
          tenantId: account.tenantId,
          actorUserId,
          targetType: 'billing',
          metadata: {
            periodStart: periodStart?.toISOString(),
            periodEnd: periodEnd?.toISOString(),
          },
        },
        tx,
      );
    }
  }

  private async changed(
    tx: Prisma.TransactionClient,
    tenantId: string,
    eventType: string,
    body: string,
    metadata: Prisma.InputJsonObject = {},
    actorUserId?: string,
  ) {
    const event = await this.outbox.create(tx, {
      aggregateType: 'BILLING',
      aggregateId: tenantId,
      tenantId,
      eventType,
      version: 1,
      payload: metadata,
    });
    await this.audit.record(
      { action: eventType, tenantId, actorUserId, targetType: 'billing', metadata },
      tx,
    );
    const recipients = await tx.membership.findMany({
      where: {
        tenantId,
        status: 'ACTIVE',
        role: { in: ['OWNER', 'ADMIN'] },
        user: { status: 'ACTIVE' },
      },
      select: { userId: true },
      orderBy: { userId: 'asc' },
    });
    for (const { userId } of recipients)
      await this.notifications.createInTransaction(
        tx,
        {
          tenantId,
          userId,
          type: 'BILLING_UPDATE',
          title: 'Workspace billing',
          body,
          entityType: 'BILLING',
          entityId: event.eventId,
          sendEmail: false,
        },
        event.eventId,
      );
  }

  private requireProvider(account?: BillingAccount) {
    if (!this.provider || (account && this.provider.name !== account.provider))
      throw new ServiceUnavailableException('Workspace billing provider is unavailable');
    return this.provider;
  }
}
