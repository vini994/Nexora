import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '@nexora/common';
import { APP_ENV_TOKEN, defaultBillingPlans, type AppEnv } from '@nexora/config';
import { type BillingAccount, type BillingPlan, type Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';

export const BILLING_FEATURES = ['AI', 'AGENTS', 'INTEGRATIONS', 'DOCUMENTS'] as const;
export type BillingFeature = (typeof BILLING_FEATURES)[number];
export type QuotaMetric = keyof (typeof defaultBillingPlans)['FREE'];

export function usageWindow(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return { start: new Date(Date.UTC(year, month, 1)), end: new Date(Date.UTC(year, month + 1, 1)) };
}

export function effectivePlan(account: BillingAccount | null, now = new Date()): BillingPlan {
  if (!account) return 'FREE';
  if (account.status === 'PAST_DUE')
    return account.graceEndsAt && account.graceEndsAt > now
      ? (account.gracePlan ?? 'FREE')
      : 'FREE';
  if (account.status === 'ACTIVE' || account.status === 'TRIALING')
    return account.periodEnd && account.periodEnd > now ? account.plan : 'FREE';
  return 'FREE';
}

@Injectable()
export class EntitlementService {
  constructor(
    private readonly db: PrismaService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  definition(plan: BillingPlan) {
    return (
      this.env.BILLING_PLANS?.[plan] ?? { ...defaultBillingPlans[plan], features: BILLING_FEATURES }
    );
  }

  // Every operation increasing usage, and every subscription transition, takes this lock
  // before reading the account or writing resource rows. Resource rows are the reservation.
  async lock(tx: Prisma.TransactionClient, tenantId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'billing:' + tenantId}, 0))`;
  }

  async requireFeature(
    tenantId: string,
    feature: BillingFeature,
    tx: Prisma.TransactionClient = this.db,
  ) {
    const plan = await this.plan(tx, tenantId);
    if (!this.definition(plan).features.includes(feature))
      throw new AppException(
        'Feature is unavailable on the current plan',
        'FEATURE_NOT_ENTITLED',
        HttpStatus.FORBIDDEN,
      );
  }

  async reserveResource(
    tx: Prisma.TransactionClient,
    tenantId: string,
    metric: QuotaMetric,
    amount = 1n,
    feature?: BillingFeature,
  ) {
    await this.lock(tx, tenantId);
    if (feature) await this.requireFeature(tenantId, feature, tx);
    const now = new Date();
    await this.assertCapacity(tx, tenantId, metric, amount, now);
    return now;
  }

  async assertCapacity(
    tx: Prisma.TransactionClient,
    tenantId: string,
    metric: QuotaMetric,
    amount: bigint,
    now = new Date(),
  ) {
    const plan = await this.plan(tx, tenantId, now);
    const max = this.definition(plan)[metric];
    if (amount > 0n && (await this.used(tx, tenantId, metric, now)) + amount > BigInt(max))
      throw new AppException(
        `Workspace quota exceeded for ${metric}`,
        'WORKSPACE_QUOTA_EXCEEDED',
        HttpStatus.FORBIDDEN,
      );
  }

  async summary(tenantId: string) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const now = new Date();
      const plan = await this.plan(tx, tenantId, now);
      const limits = this.definition(plan);
      const metrics = Object.keys(defaultBillingPlans.FREE) as QuotaMetric[];
      const values = await Promise.all(
        metrics.map(async (metric) => {
          const used = await this.used(tx, tenantId, metric, now);
          return [
            metric,
            {
              used: used.toString(),
              limit: limits[metric],
              overLimit: used > BigInt(limits[metric]),
            },
          ] as const;
        }),
      );
      return { plan, period: usageWindow(now), metrics: Object.fromEntries(values) };
    });
  }

  private async plan(tx: Prisma.TransactionClient, tenantId: string, now?: Date) {
    return effectivePlan(await tx.billingAccount.findUnique({ where: { tenantId } }), now);
  }

  private async used(
    tx: Prisma.TransactionClient,
    tenantId: string,
    metric: QuotaMetric,
    now: Date,
  ): Promise<bigint> {
    const { start } = usageWindow(now);
    switch (metric) {
      case 'members':
        return BigInt(
          await tx.membership.count({ where: { tenantId, status: { not: 'REMOVED' } } }),
        );
      case 'projects':
        return BigInt(await tx.project.count({ where: { tenantId, deletedAt: null } }));
      case 'documentBytes': {
        const data = await tx.document.aggregate({
          where: { tenantId, storageQuotaReleasedAt: null },
          _sum: { sizeBytes: true },
        });
        return data._sum.sizeBytes ?? 0n;
      }
      case 'integrations':
        return BigInt(
          await tx.integration.count({ where: { tenantId, status: { not: 'DISCONNECTED' } } }),
        );
      case 'agentRuns':
        return BigInt(await tx.agentRun.count({ where: { tenantId, createdAt: { gte: start } } }));
      case 'aiTokens': {
        const [ledger, pending] = await Promise.all([
          tx.aiUsageRecord.aggregate({
            where: { tenantId, createdAt: { gte: start } },
            _sum: { totalTokens: true },
          }),
          tx.aiQuotaReservation.aggregate({
            where: { tenantId, createdAt: { gte: start } },
            _sum: { tokens: true },
          }),
        ]);
        return BigInt(ledger._sum.totalTokens ?? 0) + BigInt(pending._sum.tokens ?? 0);
      }
    }
  }
}
