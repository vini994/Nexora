import { expect, test, type Page } from '@playwright/test';

const web = 'http://127.0.0.1:5182';
const service = 'http://127.0.0.1:3000';
const at = '2026-12-12T09:00:00.000Z';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const tenantId = id(40);
const userId = id(41);
const ruleId = id(42);
const messageId = id(43);
const membershipId = id(44);
const providerState = 'test-oauth-state';

async function open(page: Page, path: string, role: 'OWNER' | 'MEMBER' = 'OWNER') {
  const calls: string[] = [];
  let signedIn = false;
  let unread = 24;
  let enabled = true;
  let retention = 30;
  let workspaceName = 'Delivery';
  let profileName = 'Workspace owner';
  let connected = false;
  let memberRole = 'MEMBER';
  const sid = id(45);
  const accessToken =
    'test.' +
    Buffer.from(JSON.stringify({ sid, exp: Math.floor(Date.now() / 1000) + 900 })).toString(
      'base64url',
    ) +
    '.signature';
  const tenant = () => ({ id: tenantId, name: workspaceName, status: 'ACTIVE', slug: 'delivery' });
  const user = () => ({
    id: userId,
    name: profileName,
    email: 'owner@example.test',
    emailVerifiedAt: at,
    updatedAt: profileName,
    avatarUrl: null,
    memberships: [{ id: id(46), status: 'ACTIVE', role, tenant: tenant() }],
  });
  const session = () => ({ accessToken, tenantId, activeTenant: tenant(), user: user() });
  const preferences = {
    emailEnabled: true,
    inAppEnabled: true,
    timeZone: 'UTC',
    digestFrequency: 'DAILY',
    mutedTypes: [],
    updatedAt: at,
  };
  await page.route(service + '/v1/**', async (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const method = req.method();
    const headers = {
      'Access-Control-Allow-Origin': web,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'authorization, x-tenant-id, content-type',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS, DELETE',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    calls.push(method + ' ' + pathname);
    if (pathname === '/v1/auth/refresh')
      return signedIn ? reply(session()) : reply({ error: { code: 'INVALID_SESSION' } }, 401);
    if (pathname === '/v1/auth/login') {
      signedIn = true;
      return reply(session());
    }
    if (pathname === '/v1/users/me') {
      if (method === 'PATCH') profileName = (req.postDataJSON() as { name: string }).name;
      return reply(user());
    }
    if (pathname === '/v1/tenants/current') {
      expect(req.headers().authorization).toBe('Bearer ' + accessToken);
      if (method === 'PATCH') workspaceName = (req.postDataJSON() as { name: string }).name;
      return reply(tenant());
    }
    if (pathname === '/v1/memberships')
      return reply([
        {
          id: membershipId,
          userId: id(47),
          status: 'ACTIVE',
          role: memberRole,
          user: { name: 'Project teammate' },
        },
      ]);
    if (pathname === '/v1/memberships/' + membershipId + '/role') {
      memberRole = (req.postDataJSON() as { role: string }).role;
      return reply({ id: membershipId, role: memberRole });
    }
    if (pathname === '/v1/integrations')
      return reply(
        connected ? [{ id: id(48), provider: 'GITHUB', status: 'CONNECTED', metadata: {} }] : [],
      );
    if (pathname === '/v1/integrations/GITHUB/authorize') {
      expect(searchParams.get('redirectUri')).toBe(web + '/settings/integrations');
      return reply({
        authorizationUrl: 'https://github.com/login/oauth/authorize?state=' + providerState,
        state: providerState,
      });
    }
    if (pathname === '/v1/integrations/GITHUB/callback') {
      expect(req.postDataJSON()).toEqual({
        code: 'provider-code',
        state: providerState,
        redirectUri: web + '/settings/integrations',
      });
      connected = true;
      return reply({ id: id(48), provider: 'GITHUB', status: 'CONNECTED', metadata: {} });
    }
    if (pathname === '/v1/notifications/unread-count') return reply({ count: unread });
    if (pathname === '/v1/notifications')
      return reply({
        items:
          unread || searchParams.get('unreadOnly') !== 'true'
            ? [
                {
                  id: messageId,
                  title: 'Report ready',
                  body: 'Workspace report prepared',
                  type: 'DAILY_DIGEST',
                  createdAt: at,
                  readAt: unread ? null : at,
                },
              ]
            : [],
        nextCursor: null,
      });
    if (pathname === '/v1/notifications/' + messageId + '/read') {
      unread -= 1;
      return reply({ id: messageId, readAt: at });
    }
    if (pathname === '/v1/notifications/preferences') {
      if (method === 'PUT') Object.assign(preferences, req.postDataJSON(), { updatedAt: at + '2' });
      return reply(preferences);
    }
    if (pathname === '/v1/notifications/digests/daily')
      return reply({
        hasContent: true,
        text: 'Two deadlines this week',
        html: '<b>HTML preview marker</b>',
      });
    if (pathname === '/v1/notifications/automation-rules')
      return reply([
        {
          id: ruleId,
          name: 'Notify the project owner',
          trigger: 'TASK_OVERDUE',
          action: 'NOTIFY_OWNER',
          enabled,
        },
      ]);
    if (pathname === '/v1/notifications/automation-rules/' + ruleId) {
      enabled = (req.postDataJSON() as { enabled: boolean }).enabled;
      return reply({ id: ruleId, enabled });
    }
    if (pathname === '/v1/governance/retention') {
      if (method === 'PATCH')
        retention = (req.postDataJSON() as { deletedDocumentRetentionDays: number })
          .deletedDocumentRetentionDays;
      return reply({ deletedDocumentRetentionDays: retention });
    }
    if (pathname === '/v1/governance/export/projects')
      return reply({
        collection: 'projects',
        records: [{ id: id(49), name: 'Project record' }],
        next: null,
      });
    if (pathname === '/v1/billing/subscription')
      return reply({ effectivePlan: 'FREE', plan: 'FREE', status: null, provider: null });
    if (pathname === '/v1/billing/plans')
      return reply([{ plan: 'PRO', features: ['INTEGRATIONS'], projects: 25 }]);
    if (pathname === '/v1/billing/usage')
      return reply({
        period: { start: at, end: at },
        metrics: { projects: { used: '2', limit: 25, overLimit: false } },
      });
    if (pathname === '/v1/billing/invoices') return reply([]);
    if (pathname === '/v1/billing/checkout') {
      expect(req.postDataJSON()).toEqual({ plan: 'PRO' });
      return reply({ id: 'local-session', provider: 'local', url: null });
    }
    if (pathname === '/v1/audit-logs')
      return reply([
        {
          id: id(50),
          action: 'tenant.renamed',
          targetType: 'tenant',
          targetId: tenantId,
          actorUserId: userId,
          createdAt: at,
        },
      ]);
    return reply({});
  });
  await page.goto(web + path);
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('local-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  return calls;
}

test('settings persist profile and workspace changes and use membership IDs', async ({ page }) => {
  const calls = await open(page, '/settings/profile');
  await page.getByLabel('Name', { exact: true }).fill('Updated owner');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved')).toBeVisible();
  await page.getByRole('link', { name: 'Workspace', exact: true }).click();
  await page.getByLabel('Workspace name').fill('New workspace name');
  await page.getByRole('button', { name: 'Save workspace' }).click();
  await expect(page.getByText('Workspace updated')).toBeVisible();
  await page.getByRole('link', { name: 'Members', exact: true }).click();
  await page.getByLabel('Role for Project teammate').selectOption('MANAGER');
  await expect(page.getByText('Member role updated')).toBeVisible();
  expect(calls).toContain('PATCH /v1/memberships/' + membershipId + '/role');
});

test('OAuth callback is single-use and strips the provider code', async ({ page }) => {
  const calls = await open(page, '/settings/integrations');
  await page.route('https://github.com/login/oauth/authorize**', (route) =>
    route.fulfill({
      status: 302,
      headers: {
        location: web + '/settings/integrations?code=provider-code&state=' + providerState,
      },
    }),
  );
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(web + '/settings/integrations');
  await page.goto(web + '/settings/integrations?code=provider-code&state=' + providerState);
  await expect(page.getByText(/different session or workspace/)).toBeVisible();
  expect(calls.filter((call) => call === 'POST /v1/integrations/GITHUB/callback')).toHaveLength(1);
});

test('server unread count, preferences, automation and digest preview', async ({ page }) => {
  await open(page, '/notifications');
  await expect(page.getByRole('button', { name: 'Notifications, 24 unread' })).toBeVisible();
  await page.getByRole('button', { name: 'Mark read', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Notifications, 23 unread' })).toBeVisible();
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByLabel('Time zone (IANA name)').fill('Asia/Kolkata');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByText('Notification preferences saved')).toBeVisible();
  await page.getByRole('link', { name: 'Preview a digest' }).click();
  await expect(page.getByText('Two deadlines this week')).toBeVisible();
  await expect(page.getByText('HTML preview marker')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Enable', exact: true })).toBeVisible();
});

test('owner can export records and test checkout leaves the effective plan unchanged', async ({
  page,
}) => {
  await open(page, '/settings/governance');
  await page.getByLabel('Retention days (blank disables scheduled cleanup)').fill('60');
  await page.getByRole('button', { name: 'Save retention policy' }).click();
  await expect(page.getByText('Retention policy saved')).toBeVisible();
  await page.getByRole('button', { name: 'Prepare export' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toBe('nexora-projects-1.json');
  await page.getByRole('link', { name: 'Billing', exact: true }).click();
  await page.getByRole('button', { name: 'Open test checkout' }).click();
  await expect(page.getByText(/Local billing session created/)).toBeVisible();
  await expect(page.getByText('Free plan', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Audit Log', exact: true }).click();
  await expect(page.getByText('tenant.renamed', { exact: true })).toBeVisible();
});

test('restricted users cannot request billing or governance records through direct routes', async ({
  page,
}) => {
  const calls = await open(page, '/settings/billing', 'MEMBER');
  await expect(page.getByText(/have access/)).toBeVisible();
  await page.goto(web + '/settings/governance');
  await expect(page.getByText(/have access/)).toBeVisible();
  expect(calls.some((call) => /\/v1\/(billing|governance)\//.test(call))).toBe(false);
});
