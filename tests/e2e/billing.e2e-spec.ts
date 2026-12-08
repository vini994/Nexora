import 'reflect-metadata';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { TokenService } from '@nexora/auth';
import { APP_ENV_TOKEN, defaultBillingPlans, validateEnv } from '@nexora/config';
import { AiMeterService, BackgroundJobsService, PrismaService } from '@nexora/database';
import { STORAGE_SERVICE_TOKEN, type StorageService } from '@nexora/storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';
import { JobsService } from '../../apps/api/src/modules/jobs/jobs.service';

const enabled = ['AI', 'AGENTS', 'INTEGRATIONS', 'DOCUMENTS'];
const secret = `whsec_${randomBytes(32).toString('hex')}`;
const pricePro = 'price_test_fixture_pro';
const priceEnterprise = 'price_test_fixture_enterprise';
const auth = (token: string) => `Bearer ${token}`;

async function setup(provider: 'local' | 'stripe') {
  const env = validateEnv({
    ...process.env,
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'memory',
    JWT_SECRET: randomUUID() + randomUUID(),
    BILLING_PROVIDER: provider,
    STRIPE_TEST_SECRET_KEY: `sk_test_${randomBytes(16).toString('hex')}`,
    STRIPE_WEBHOOK_SECRET: secret,
    STRIPE_PRO_PRICE_ID: pricePro,
    STRIPE_ENTERPRISE_PRICE_ID: priceEnterprise,
    BILLING_RETURN_URL: 'http://localhost:3000/',
    BILLING_GRACE_HOURS: '0',
    BILLING_PLANS: {
      FREE: {
        ...defaultBillingPlans.FREE,
        features: ['AI', 'DOCUMENTS'],
        members: 2,
        projects: 1,
        documentBytes: 16,
        aiTokens: 100,
      },
      PRO: { ...defaultBillingPlans.PRO, features: enabled, agentRuns: 1 },
      ENTERPRISE: { ...defaultBillingPlans.ENTERPRISE, features: enabled },
    },
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_ENV_TOKEN)
    .useValue(env)
    .compile();
  const app = module.createNestApplication();
  configureApiApp(app, env);
  await app.init();
  const api = () => request(app.getHttpServer());
  const db = app.get(PrismaService);
  const tenantIds: string[] = [];

  async function register() {
    const data = (
      await api()
        .post('/v1/auth/register')
        .send({
          name: 'Billing test owner',
          email: `${randomUUID()}@example.test`,
          password: 'StrongPassword123!',
          tenantName: `Billing ${randomUUID()}`,
        })
        .expect(201)
    ).body as {
      accessToken: string;
      activeTenant: { id: string };
      user: { id: string; email: string };
    };
    tenantIds.push(data.activeTenant.id);
    return { token: auth(data.accessToken), tenantId: data.activeTenant.id, user: data.user };
  }

  return {
    api,
    db,
    app,
    register,
    bill: (path: string) => `/v1/billing/${path}`,
    async execute(
      kind: 'BILLING_RECONCILE' | 'BILLING_GRACE_EXPIRE' | 'DOCUMENT_UPLOAD_EXPIRE',
      tenantId: string,
    ) {
      const job = await app.get(BackgroundJobsService).claim([kind]);
      expect(job?.tenantId).toBe(tenantId);
      return app.get(JobsService).execute(job!);
    },
    async close() {
      await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
      await app.close();
    },
  };
}

describe('Phase 18 local billing lifecycle and quota enforcement', () => {
  let suite: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    suite = await setup('local');
  });
  afterAll(async () => {
    await suite?.close();
  });

  it('requires a current administrator and isolates subscription and usage reads', async () => {
    const owner = await suite.register();
    const foreign = await suite.register();
    await suite.db.membership.create({
      data: { tenantId: owner.tenantId, userId: foreign.user.id, role: 'MEMBER', status: 'ACTIVE' },
    });
    const member = auth(
      suite.app.get(TokenService).signAccessToken({
        tenantId: owner.tenantId,
        userId: foreign.user.id,
        email: foreign.user.email,
      }),
    );
    const { api, bill } = suite;
    await api().get(bill('subscription')).expect(401);
    await api()
      .post(bill('checkout'))
      .set('Authorization', member)
      .send({ plan: 'PRO' })
      .expect(403);
    await api().post(bill('portal')).set('Authorization', member).expect(403);
    await api().get(bill('invoices')).set('Authorization', member).expect(403);
    const checkout = (
      await api()
        .post(bill('checkout'))
        .set('Authorization', owner.token)
        .send({ plan: 'PRO' })
        .expect(201)
    ).body;
    await api()
      .post(bill('simulate'))
      .set('Authorization', foreign.token)
      .send({ action: 'ACTIVATE', checkoutId: checkout.id })
      .expect(404);
    await api()
      .post(bill('simulate'))
      .set('Authorization', owner.token)
      .send({ action: 'ACTIVATE', checkoutId: checkout.id })
      .expect(201);
    const subscription = await api()
      .get(bill('subscription'))
      .set('Authorization', foreign.token)
      .expect(200);
    expect(subscription.body.effectivePlan).toBe('FREE');
    const usage = await api().get(bill('usage')).set('Authorization', foreign.token).expect(200);
    expect(usage.body.metrics.members).toEqual({ used: '1', limit: 2, overLimit: false });
  });

  it('activates, upgrades, enters payment grace, renews, and preserves over-limit projects on cancellation', async () => {
    const owner = await suite.register();
    const { api, db, bill } = suite;
    const simulate = (action: string, fields = {}) =>
      api()
        .post(bill('simulate'))
        .set('Authorization', owner.token)
        .send({ action, ...fields })
        .expect(201);
    const project = (name: string) =>
      api().post('/v1/projects').set('Authorization', owner.token).send({ name });
    const requestCheckout = () =>
      api()
        .post(bill('checkout'))
        .set('Authorization', owner.token)
        .send({ plan: 'PRO' })
        .expect(201);
    const [first, duplicate] = await Promise.all([requestCheckout(), requestCheckout()]);
    expect(first.body.id).toBe(duplicate.body.id);
    expect(
      (await api().get(bill('subscription')).set('Authorization', owner.token)).body.effectivePlan,
    ).toBe('FREE');
    await api()
      .post('/v1/agents/runs')
      .set('Authorization', owner.token)
      .send({ prompt: 'Check status' })
      .expect(403);
    expect((await simulate('ACTIVATE', { checkoutId: first.body.id })).body.effectivePlan).toBe(
      'PRO',
    );
    await api().post(bill('portal')).set('Authorization', owner.token).expect(201);
    const run = () =>
      api()
        .post('/v1/agents/runs')
        .set('Authorization', owner.token)
        .send({ prompt: 'Check project status', defer: true });
    const runs = await Promise.all([run(), run()]);
    expect(runs.map(({ status }) => status).sort()).toEqual([201, 403]);
    expect(await db.agentRun.count({ where: { tenantId: owner.tenantId } })).toBe(1);

    await project('Release preparation').expect(201);
    await project('Release verification').expect(201);
    expect((await simulate('CHANGE_PLAN', { plan: 'ENTERPRISE' })).body.effectivePlan).toBe(
      'ENTERPRISE',
    );
    expect((await simulate('CHANGE_PLAN', { plan: 'PRO' })).body.effectivePlan).toBe('PRO');
    const failure = await simulate('PAYMENT_FAILED');
    expect(failure.body).toMatchObject({ status: 'PAST_DUE', effectivePlan: 'FREE' });
    const again = await simulate('PAYMENT_FAILED');
    expect(again.body.graceEndsAt).toBe(failure.body.graceEndsAt);
    await suite.execute('BILLING_GRACE_EXPIRE', owner.tenantId);
    expect((await simulate('PAYMENT_RECOVERED')).body.effectivePlan).toBe('PRO');
    expect((await simulate('RENEW')).body.status).toBe('ACTIVE');
    expect((await simulate('SCHEDULE_CANCEL')).body.cancelAtPeriodEnd).toBe(true);
    expect((await simulate('CANCEL')).body.effectivePlan).toBe('FREE');
    await project('Over-limit write').expect(403);
    expect(await db.project.count({ where: { tenantId: owner.tenantId } })).toBe(2);
    expect(
      await db.outboxEvent.count({
        where: { tenantId: owner.tenantId, eventType: 'billing.payment_failed' },
      }),
    ).toBe(1);
    expect(
      await db.auditLog.count({
        where: { tenantId: owner.tenantId, action: 'billing.grace_expired' },
      }),
    ).toBe(1);
    expect(
      await db.notification.count({ where: { tenantId: owner.tenantId, type: 'BILLING_UPDATE' } }),
    ).toBeGreaterThan(0);
  });

  it('serializes project, member and document admissions against each remaining slot', async () => {
    const owner = await suite.register();
    const first = await suite.register();
    const second = await suite.register();
    const { api, bill } = suite;
    const projects = await Promise.all(
      ['Alpha', 'Beta'].map((name) =>
        api().post('/v1/projects').set('Authorization', owner.token).send({ name }),
      ),
    );
    expect(projects.map((result) => result.status).sort()).toEqual([201, 403]);
    const projectId = projects.find((result) => result.status === 201)!.body.id;
    const members = await Promise.all(
      [first, second].map(({ user }) =>
        api()
          .post('/v1/memberships')
          .set('Authorization', owner.token)
          .send({ email: user.email, role: 'MEMBER' }),
      ),
    );
    expect(members.map((result) => result.status).sort()).toEqual([201, 403]);
    const uploads = await Promise.all(
      ['one.txt', 'two.txt'].map((name) =>
        api()
          .post('/v1/documents/upload-url')
          .set('Authorization', owner.token)
          .send({ name, projectId, sizeBytes: 16, mimeType: 'text/plain' }),
      ),
    );
    expect(uploads.map((result) => result.status).sort()).toEqual([201, 403]);
    const uploaded = uploads.find((result) => result.status === 201)!.body;
    const storage = suite.app.get<StorageService>(STORAGE_SERVICE_TOKEN);
    await storage.putObject(uploaded.storageKey, Buffer.alloc(17), 'text/plain');
    await api()
      .post(`/v1/documents/${uploaded.documentId}/confirm`)
      .set('Authorization', owner.token)
      .expect(400);
    const usage = await api().get(bill('usage')).set('Authorization', owner.token).expect(200);
    expect(usage.body.metrics).toMatchObject({
      projects: { used: '1' },
      members: { used: '2' },
      documentBytes: { used: '16' },
    });
    await suite.db.backgroundJob.updateMany({
      where: { tenantId: owner.tenantId, kind: 'DOCUMENT_UPLOAD_EXPIRE' },
      data: { scheduledAt: new Date(0) },
    });
    await suite.execute('DOCUMENT_UPLOAD_EXPIRE', owner.tenantId);
    expect((await storage.headObject(uploaded.storageKey)).exists).toBe(false);
    expect(
      (await api().get(bill('usage')).set('Authorization', owner.token)).body.metrics.documentBytes
        .used,
    ).toBe('0');
  });

  it('reserves concurrent AI calls before execution and settles once against the original ledger', async () => {
    const { tenantId } = await suite.register();
    const meter = suite.app.get(AiMeterService);
    const operation = { tenantId, provider: 'deterministic-test', model: 'fixture' };
    let unblock!: () => void;
    let started!: () => void;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const blocked = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const invoke = jest.fn(async () => {
      started();
      await blocked;
      return 35;
    });
    const metered = () =>
      meter.run(operation, 60, 10, invoke, (inputTokens) => ({
        ...operation,
        operation: 'QUOTA_TEST',
        inputTokens,
        outputTokens: 5,
        latencyMs: 0,
      }));
    const first = metered();
    try {
      await running;
      await expect(metered()).rejects.toMatchObject({ status: 403 });
    } finally {
      unblock();
    }
    await first;
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(await suite.db.aiQuotaReservation.count({ where: { tenantId } })).toBe(0);
    expect(await suite.db.aiUsageRecord.count({ where: { tenantId } })).toBe(1);
    expect(
      (await suite.db.tenantAiBudget.findUniqueOrThrow({ where: { tenantId } })).currentMonthTokens,
    ).toBe(40n);
    await expect(
      meter.run(
        operation,
        50,
        0,
        () => Promise.reject(new Error('connection lost')),
        () => {
          throw new Error('unexpected settlement');
        },
      ),
    ).rejects.toThrow('connection lost');
    expect(await suite.db.aiQuotaReservation.count({ where: { tenantId } })).toBe(1);
    await expect(metered()).rejects.toMatchObject({ status: 403 });
  });
});

describe('Phase 18 Stripe test-mode boundary', () => {
  let suite: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    suite = await setup('stripe');
  });
  afterAll(async () => {
    await suite?.close();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('verifies raw bytes, deduplicates replay and reconciles against the current customer subscription', async () => {
    const owner = await suite.register();
    const other = await suite.register();
    const { api, db, bill } = suite;
    const customer = `cus_${randomBytes(10).toString('hex')}`;
    const t = Math.floor(Date.now() / 1000);
    const snapshot = {
      id: 'sub_fixture',
      customer,
      status: 'active',
      current_period_start: t - 100,
      current_period_end: t + 10000,
      cancel_at_period_end: false,
      collection_method: 'charge_automatically',
      items: { data: [{ quantity: 1, price: { id: priceEnterprise } }], has_more: false },
    };
    let canonical: typeof snapshot | null = null;
    const provider = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
      if (typeof url !== 'string') throw new Error('Expected Stripe request URL');
      const endpoint = new URL(url);
      expect(endpoint.origin).toBe('https://api.stripe.com');
      expect(options?.headers).toMatchObject({ 'Stripe-Version': '2024-06-20' });
      if (endpoint.pathname === '/v1/customers') return Response.json({ id: customer });
      if (endpoint.pathname === '/v1/checkout/sessions') {
        expect(options?.headers).toHaveProperty('Idempotency-Key');
        return Response.json({ id: 'cs_test_fixture', url: 'https://checkout.stripe.com/test' });
      }
      expect(endpoint.searchParams.get('customer')).toBe(customer);
      if (endpoint.pathname === '/v1/subscriptions')
        return Response.json({ data: canonical ? [canonical] : [], has_more: false });
      if (endpoint.pathname === '/v1/invoices')
        return Response.json({
          data: [
            {
              id: 'in_fixture',
              customer,
              number: 'TEST-1',
              status: 'paid',
              currency: 'usd',
              amount_due: 1000,
              amount_paid: 1000,
              created: t,
            },
          ],
          has_more: false,
        });
      throw new Error('unexpected Stripe endpoint');
    });
    await api()
      .post(bill('checkout'))
      .set('Authorization', owner.token)
      .send({ plan: 'PRO' })
      .expect(201);
    const body = (id: string, type: string, target = customer, created = t) =>
      JSON.stringify(
        {
          id,
          type,
          created,
          livemode: false,
          data: { object: { customer: target, metadata: { nexora_tenant_id: other.tenantId } } },
        },
        null,
        2,
      );
    const sign = (raw: string) =>
      `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;
    const send = (raw: string, signature = sign(raw)) =>
      api()
        .post(bill('webhooks/stripe'))
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', signature)
        .send(raw);
    const current = body('evt_newer_fixture', 'customer.subscription.updated');
    await send(current, sign(current + ' ')).expect(400);
    expect(await db.billingReceipt.count({ where: { tenantId: owner.tenantId } })).toBe(0);
    await send(body('evt_unknown_fixture', 'customer.subscription.updated', 'cus_unknown')).expect(
      200,
    );
    canonical = snapshot;
    await Promise.all([send(current).expect(200), send(current).expect(200)]);
    expect(
      await db.backgroundJob.count({
        where: { tenantId: owner.tenantId, key: 'evt_newer_fixture' },
      }),
    ).toBe(1);
    await suite.execute('BILLING_RECONCILE', owner.tenantId);
    await send(body('evt_older_fixture', 'invoice.payment_failed', customer, t - 700)).expect(200);
    await suite.execute('BILLING_RECONCILE', owner.tenantId);
    expect(
      await db.billingReceipt.count({
        where: { tenantId: owner.tenantId, appliedAt: { not: null } },
      }),
    ).toBe(2);
    expect(await db.billingReceipt.count({ where: { tenantId: other.tenantId } })).toBe(0);
    expect(
      (await api().get(bill('subscription')).set('Authorization', owner.token).expect(200)).body
        .effectivePlan,
    ).toBe('ENTERPRISE');
    expect(
      (await api().get(bill('invoices')).set('Authorization', owner.token).expect(200)).body,
    ).toEqual([expect.objectContaining({ id: 'in_fixture', number: 'TEST-1', amountPaid: 1000 })]);
    expect(
      (await api().get(bill('invoices')).set('Authorization', other.token).expect(200)).body,
    ).toEqual([]);
    provider.mockRejectedValueOnce(new Error('upstream unavailable'));
    await api().get(bill('invoices')).set('Authorization', owner.token).expect(503);
    expect(
      (await api().get(bill('subscription')).set('Authorization', owner.token).expect(200)).body
        .effectivePlan,
    ).toBe('ENTERPRISE');
    canonical = null;
    await send(body('evt_cancel_fixture', 'customer.subscription.deleted')).expect(200);
    await suite.execute('BILLING_RECONCILE', owner.tenantId);
    expect(
      (await api().get(bill('subscription')).set('Authorization', owner.token).expect(200)).body
        .effectivePlan,
    ).toBe('FREE');
  });
});
