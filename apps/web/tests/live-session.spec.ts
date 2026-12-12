import { expect, test } from '@playwright/test';
import type { Operations } from '@nexora/api-client';

const live = 'http://127.0.0.1:5182';
const service = 'http://127.0.0.1:3000';
const tenant = '00000000-0000-4000-8000-000000000001';
const user = '00000000-0000-4000-8000-000000000002';
const sid = '00000000-0000-4000-8000-000000000003';
const at = '2026-12-10T10:00:00.000Z';
const profile = {
  id: user,
  email: 'test@example.org',
  name: 'Live Tester',
  avatarUrl: null,
  status: 'ACTIVE',
  emailVerifiedAt: null,
  createdAt: at,
  updatedAt: at,
  memberships: [
    {
      id: 'member-1',
      role: 'VIEWER',
      status: 'ACTIVE',
      tenant: { id: tenant, name: 'Live Workspace', slug: 'live', status: 'ACTIVE' },
    },
  ],
} satisfies Operations['UsersController_getMe']['output'];

test('live mode uses typed responses, protects deep links and revokes the current session', async ({
  page,
}) => {
  const calls: string[] = [];
  const bearer = `test.${Buffer.from(JSON.stringify({ sid, exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url')}.signature`;
  let signedIn = false;
  await page.route(`${service}/v1/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      'Access-Control-Allow-Origin': live,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type, authorization',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    };
    if (request.method() === 'OPTIONS') return await route.fulfill({ status: 204, headers });
    calls.push(`${request.method()} ${path}`);
    const reply = (json: unknown, status = 200) => route.fulfill({ headers, status, json });
    if (path === '/v1/auth/refresh') {
      return signedIn
        ? await reply({
            tenantId: tenant,
            sessionId: sid,
            accessToken: bearer,
            sessionExpiresAt: at,
          })
        : await reply({ error: { message: 'Please sign in', code: 'INVALID_SESSION' } }, 401);
    }
    if (path === '/v1/auth/login') {
      signedIn = true;
      return await reply({
        user: profile,
        activeTenant: { id: tenant },
        accessToken: bearer,
        sessionId: sid,
        sessionExpiresAt: at,
      });
    }
    expect(request.headers()['authorization']).toBe(`Bearer ${bearer}`);
    if (path === '/v1/users/me') return await reply(profile);
    if (path === `/v1/auth/sessions/${sid}` && request.method() === 'DELETE') {
      signedIn = false;
      return await route.fulfill({ status: 204, headers });
    }
    if (path.startsWith('/v1/projects/') || path.startsWith('/v1/dashboards/projects/')) {
      return await reply({ error: { message: 'Unavailable project', code: 'NOT_FOUND' } }, 404);
    }
    return await reply([]);
  });

  const restricted = '/projects/00000000-0000-4000-8000-000000000004';
  await page.goto(live + restricted);
  await expect(page).toHaveURL(live + '/login');
  await expect(page.getByText('Demo:', { exact: false })).toHaveCount(0);
  await page.getByLabel('Email address').fill('test@example.org');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(live + restricted);
  await expect(page.getByText('You don’t have access')).toBeVisible();
  await expect(page.getByText('Studio North')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create project' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(live + '/login');
  expect(calls).toContain(`DELETE /v1/auth/sessions/${sid}`);
});
