import { Injectable } from '@nestjs/common';
import { PrismaService } from '@nexora/database';
import type { BillingProvider } from './billing-provider';

@Injectable()
export class LocalBillingProvider implements BillingProvider {
  readonly name = 'local';

  constructor(private readonly db: PrismaService) {}

  async createCustomer(tenantId: string) {
    return `local_${tenantId}`;
  }

  async checkout(_customerId: string, _plan: string, intentId: string) {
    return { id: intentId, url: null };
  }

  async portal(customerId: string) {
    return { id: customerId, url: null };
  }

  async subscription(customerId: string) {
    const account = await this.db.billingAccount.findUnique({
      where: { provider_customerId: { provider: this.name, customerId } },
    });
    if (
      !account?.subscriptionId ||
      !account.periodStart ||
      !account.periodEnd ||
      account.plan === 'FREE' ||
      account.status === 'CANCELED'
    )
      return null;
    return {
      id: account.subscriptionId,
      customerId,
      plan: account.plan,
      status: account.status,
      periodStart: account.periodStart,
      periodEnd: account.periodEnd,
      cancelAtPeriodEnd: account.cancelAtPeriodEnd,
    };
  }

  async invoices() {
    return [];
  }
}
