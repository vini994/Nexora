import { createHmac } from 'node:crypto';
import { validateEnv } from '@nexora/config';
import { effectivePlan, usageWindow, type BillingAccount } from '@nexora/database';
import { verifyStripeEvent } from '../../apps/api/src/modules/billing/stripe-billing.provider';

describe('Billing mechanics', () => {
  it('only accepts valid Stripe test events with fresh signatures over the exact payload', () => {
    const timestamp = 1796601600;
    const secret = 'test-generated-signature-fixture';
    const raw = Buffer.from(
      '{"id":"evt_test","type":"invoice.paid","livemode":false,"data":{"object":{"customer":"cus_Fixture"}}}',
    );
    const signature = createHmac('sha256', secret)
      .update(`${timestamp}.`)
      .update(raw)
      .digest('hex');
    const header = `t=${timestamp},v1=${'0'.repeat(64)},v1=${signature}`;
    expect(verifyStripeEvent(raw, header, secret, timestamp * 1000)).toEqual({
      id: 'evt_test',
      type: 'invoice.paid',
      customerId: 'cus_Fixture',
    });
    expect(() => verifyStripeEvent(undefined, header, secret, timestamp * 1000)).toThrow(
      'Invalid Stripe signature',
    );
    expect(() => verifyStripeEvent(raw, header, secret, (timestamp + 301) * 1000)).toThrow(
      'Invalid Stripe signature',
    );
    expect(() =>
      verifyStripeEvent(raw, `t=${timestamp - 1},${header}`, secret, timestamp * 1000),
    ).toThrow('Invalid Stripe signature');
  });

  it('expires grace exactly at its deadline and retains the last paid tier during a failed upgrade', () => {
    const graceEndsAt = new Date('2026-12-01T00:00:00.000Z');
    const account = {
      plan: 'ENTERPRISE',
      status: 'PAST_DUE',
      gracePlan: 'PRO',
      graceEndsAt,
    } as BillingAccount;
    expect(effectivePlan(account, new Date(graceEndsAt.getTime() - 1))).toBe('PRO');
    expect(effectivePlan(account, graceEndsAt)).toBe('FREE');
    expect(
      effectivePlan({ ...account, gracePlan: null }, new Date(graceEndsAt.getTime() - 1)),
    ).toBe('FREE');
    expect(usageWindow(new Date('2027-01-01T05:29:59+05:30')).start.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
  });

  it('rejects local simulation in staging and rejects live Stripe credentials', () => {
    expect(() => validateEnv({ NODE_ENV: 'staging', BILLING_PROVIDER: 'local' })).toThrow(
      'Local billing',
    );
    expect(() =>
      validateEnv({
        NODE_ENV: 'test',
        BILLING_PROVIDER: 'stripe',
        STRIPE_TEST_SECRET_KEY: 'sk_live_invalid_fixture',
        STRIPE_WEBHOOK_SECRET: 'whsec_invalid_fixture',
        STRIPE_PRO_PRICE_ID: 'price_pro',
        STRIPE_ENTERPRISE_PRICE_ID: 'price_enterprise',
        BILLING_RETURN_URL: 'https://example.test/billing',
      }),
    ).toThrow('test credentials');
  });
});
