import type { BillingPlan, BillingStatus } from '@nexora/database';

export const BILLING_PROVIDER = Symbol('BILLING_PROVIDER');
export type PaidPlan = Exclude<BillingPlan, 'FREE'>;

export interface SubscriptionSnapshot {
  id: string;
  customerId: string;
  plan: PaidPlan;
  status: BillingStatus;
  periodStart: Date;
  periodEnd: Date;
  cancelAtPeriodEnd: boolean;
}

export interface BillingSession {
  id: string;
  url: string | null;
}

export interface InvoiceMetadata {
  id: string;
  number: string | null;
  status: string | null;
  currency: string;
  amountDue: number;
  amountPaid: number;
  createdAt: Date;
}

export interface BillingEvent {
  id: string;
  type: string;
  customerId: string;
}

export interface BillingProvider {
  readonly name: 'local' | 'stripe';
  createCustomer(tenantId: string): Promise<string>;
  checkout(
    customerId: string,
    plan: PaidPlan,
    intentId: string,
    expiresAt: Date,
  ): Promise<BillingSession>;
  portal(customerId: string): Promise<BillingSession>;
  subscription(customerId: string): Promise<SubscriptionSnapshot | null>;
  invoices(customerId: string): Promise<InvoiceMetadata[]>;
}
