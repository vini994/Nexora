import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { BillingStatus } from '@nexora/database';
import { z } from 'zod';
import type { BillingEvent, BillingProvider, PaidPlan } from './billing-provider';

const identifier = z.string().min(1).max(128);
const stripeCustomer = identifier.regex(/^cus_[a-zA-Z0-9]+$/);
const sessionSchema = z.object({ id: identifier, url: z.url() });
const list = <T extends z.ZodType>(item: T) =>
  z.object({ data: z.array(item), has_more: z.boolean() });
const subscriptionIdentity = z.looseObject({
  id: identifier,
  customer: stripeCustomer,
  status: z.enum([
    'incomplete',
    'incomplete_expired',
    'trialing',
    'active',
    'past_due',
    'unpaid',
    'paused',
    'canceled',
  ]),
});
const subscriptionSchema = subscriptionIdentity.extend({
  current_period_start: z.number().int().positive(),
  current_period_end: z.number().int().positive(),
  cancel_at_period_end: z.boolean(),
  collection_method: z.literal('charge_automatically'),
  pause_collection: z.object({ behavior: z.string() }).nullish(),
  items: list(
    z.object({ price: z.object({ id: identifier }), quantity: z.number().int().optional() }),
  ),
});
const invoiceSchema = z.object({
  id: identifier,
  customer: stripeCustomer,
  number: z.string().nullable(),
  status: z.string().nullable(),
  currency: z.string(),
  amount_due: z.number().int(),
  amount_paid: z.number().int(),
  created: z.number().int(),
});
const eventSchema = z.object({
  id: identifier,
  type: z.string().max(100),
  livemode: z.literal(false),
  data: z.object({ object: z.object({ customer: stripeCustomer.nullish() }) }),
});

export function verifyStripeEvent(
  raw: Buffer | undefined,
  header: string | undefined,
  secret: string,
  now = Date.now(),
): BillingEvent | null {
  const parts = (header ?? '').split(',');
  const timestamps = parts.filter((value) => /^t=\d+$/.test(value));
  const timestamp = Number(timestamps[0]?.slice(2));
  if (
    !raw ||
    timestamps.length !== 1 ||
    !Number.isSafeInteger(timestamp) ||
    Math.abs(now / 1000 - timestamp) > 300
  )
    throw new BadRequestException('Invalid Stripe signature');

  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest();
  const valid = parts.some(
    (part) =>
      /^v1=[a-f0-9]{64}$/i.test(part) &&
      timingSafeEqual(expected, Buffer.from(part.slice(3), 'hex')),
  );
  if (!valid) throw new BadRequestException('Invalid Stripe signature');
  try {
    const event = eventSchema.parse(JSON.parse(raw.toString('utf8')));
    if (
      !event.type.startsWith('customer.subscription.') &&
      ![
        'invoice.paid',
        'invoice.payment_failed',
        'checkout.session.completed',
        'checkout.session.async_payment_succeeded',
        'checkout.session.async_payment_failed',
      ].includes(event.type)
    )
      return null;
    if (!event.data.object.customer) return null;
    return { id: event.id, type: event.type, customerId: event.data.object.customer };
  } catch {
    throw new BadRequestException('Invalid Stripe event');
  }
}

@Injectable()
export class StripeBillingProvider implements BillingProvider {
  readonly name = 'stripe';

  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {}

  verify(raw?: Buffer, signature?: string) {
    if (!this.env.STRIPE_WEBHOOK_SECRET || this.env.BILLING_PROVIDER !== 'stripe')
      throw new ServiceUnavailableException('Stripe billing is unavailable');
    return verifyStripeEvent(raw, signature, this.env.STRIPE_WEBHOOK_SECRET);
  }

  async createCustomer(tenantId: string) {
    const customer = await this.request(
      '/customers',
      z.object({ id: stripeCustomer }),
      {
        'metadata[nexora_tenant_id]': tenantId,
      },
      `nexora-customer-${tenantId}`,
    );
    return customer.id;
  }

  checkout(customerId: string, plan: PaidPlan, intentId: string, expiresAt: Date) {
    const priceId = this.price(plan);
    const returnUrl = this.env.BILLING_RETURN_URL;
    if (!priceId || !returnUrl)
      throw new ServiceUnavailableException('Stripe checkout is unavailable');
    return this.request(
      '/checkout/sessions',
      sessionSchema,
      {
        mode: 'subscription',
        customer: customerId,
        'line_items[0][price]': priceId,
        'line_items[0][quantity]': '1',
        'payment_method_types[0]': 'card',
        success_url: returnUrl,
        cancel_url: returnUrl,
        expires_at: String(Math.floor(expiresAt.getTime() / 1000)),
      },
      `nexora-checkout-${intentId}`,
    );
  }

  portal(customerId: string) {
    const returnUrl = this.env.BILLING_RETURN_URL;
    if (!returnUrl) throw new ServiceUnavailableException('Stripe portal is unavailable');
    return this.request('/billing_portal/sessions', sessionSchema, {
      customer: customerId,
      return_url: returnUrl,
    });
  }

  async subscription(customerId: string) {
    const query = new URLSearchParams({ customer: customerId, status: 'all', limit: '100' });
    const result = await this.request(
      `/subscriptions?${query.toString()}`,
      list(subscriptionIdentity),
    );
    const subscriptions = result.data.filter(
      (item) => !['canceled', 'incomplete_expired'].includes(item.status),
    );
    if (
      result.has_more ||
      subscriptions.length > 1 ||
      result.data.some((item) => item.customer !== customerId)
    )
      throw new ServiceUnavailableException('Stripe customer subscriptions require reconciliation');
    if (!subscriptions[0]) return null;
    const parsed = subscriptionSchema.safeParse(subscriptions[0]);
    if (!parsed.success) throw new ServiceUnavailableException('Unsupported Stripe subscription');
    const item = parsed.data;
    const price = item.items.data[0]?.price.id;
    const plan =
      price === this.price('PRO')
        ? 'PRO'
        : price === this.price('ENTERPRISE')
          ? 'ENTERPRISE'
          : null;
    if (
      !price ||
      !plan ||
      item.items.has_more ||
      item.items.data.length !== 1 ||
      item.items.data[0]?.quantity !== 1 ||
      item.current_period_end <= item.current_period_start
    )
      throw new ServiceUnavailableException(
        'Stripe subscription has an unsupported price or period',
      );
    return {
      id: item.id,
      customerId,
      plan,
      status: item.pause_collection ? 'PAUSED' : (item.status.toUpperCase() as BillingStatus),
      periodStart: new Date(item.current_period_start * 1000),
      periodEnd: new Date(item.current_period_end * 1000),
      cancelAtPeriodEnd: item.cancel_at_period_end,
    } as const;
  }

  async invoices(customerId: string) {
    const query = new URLSearchParams({ customer: customerId, limit: '25' });
    const invoices = await this.request(`/invoices?${query.toString()}`, list(invoiceSchema));
    if (invoices.data.some((invoice) => invoice.customer !== customerId))
      throw new ServiceUnavailableException('Stripe invoice customer mismatch');
    return invoices.data.map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      status: invoice.status,
      currency: invoice.currency,
      amountDue: invoice.amount_due,
      amountPaid: invoice.amount_paid,
      createdAt: new Date(invoice.created * 1000),
    }));
  }

  private price(plan: PaidPlan) {
    return plan === 'PRO' ? this.env.STRIPE_PRO_PRICE_ID : this.env.STRIPE_ENTERPRISE_PRICE_ID;
  }

  private async request<T extends z.ZodType>(
    path: string,
    schema: T,
    form?: Record<string, string>,
    key?: string,
  ): Promise<z.infer<T>> {
    const secret = this.env.STRIPE_TEST_SECRET_KEY;
    if (!secret?.startsWith('sk_test_') || this.env.NODE_ENV === 'production')
      throw new ServiceUnavailableException('Stripe test credentials are unavailable');
    try {
      const response = await fetch(`https://api.stripe.com/v1${path}`, {
        method: form ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Stripe-Version': '2024-06-20',
          ...(key ? { 'Idempotency-Key': key } : {}),
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        body: form ? new URLSearchParams(form) : undefined,
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error('Stripe request failed');
      return schema.parse(await response.json());
    } catch {
      throw new ServiceUnavailableException('Stripe billing is temporarily unavailable');
    }
  }
}
