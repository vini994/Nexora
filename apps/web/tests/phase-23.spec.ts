import { expect, test, type Page } from '@playwright/test';
import type { Operations } from '@nexora/api-client';

const live = 'http://127.0.0.1:5182';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const first = id(1),
  second = id(2),
  sid = id(3);
const future = '2099-12-31T12:00:00.000Z';
const prior = '2026-01-01T12:00:00.000Z';

async function setup(page: Page) {
  const calls: string[] = [];
  let active: string | null = null;
  let signedIn = false;
  let verified = false;
  let expired = false;
  const exp = Math.floor(Date.now() / 1000) + 300;
  const memberships: Operations['UsersController_getMe']['output']['memberships'] = [];

  function add(tenantId: string, name: string, role: 'OWNER' | 'MEMBER') {
    memberships.push({
      id: name,
      status: 'ACTIVE',
      role,
      tenant: { id: tenantId, name, slug: name.toLowerCase(), status: 'ACTIVE' },
    });
  }
  function token() {
    return (
      'test.' +
      Buffer.from(JSON.stringify({ sid, tenantId: active, exp })).toString('base64url') +
      '.sig'
    );
  }
  function profile(): Operations['UsersController_getMe']['output'] {
    return {
      id: id(4),
      email: 'member@example.test',
      name: 'Ada Builder',
      avatarUrl: null,
      status: 'ACTIVE',
      emailVerifiedAt: verified ? prior : null,
      createdAt: prior,
      updatedAt: prior,
      memberships,
    };
  }
  await page.route('http://127.0.0.1:3000/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const headers = {
      'Access-Control-Allow-Origin': live,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type, authorization',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    };
    const noContent = () => route.fulfill({ status: 204, headers });
    const json = (value: unknown, status = 200) => route.fulfill({ status, headers, json: value });
    if (req.method() === 'OPTIONS') return await noContent();
    calls.push(path);
    if (path === '/v1/auth/refresh') {
      if (!signedIn || expired)
        return await json({ error: { code: 'INVALID_SESSION', message: 'Session expired' } }, 401);
      return await json({
        tenantId: active,
        sessionId: sid,
        sessionExpiresAt: future,
        accessToken: token(),
      });
    }
    if (path === '/v1/auth/register' || path === '/v1/auth/login') {
      signedIn = true;
      return await json({
        user: profile(),
        activeTenant: null,
        sessionId: sid,
        sessionExpiresAt: future,
        accessToken: token(),
      });
    }
    if (path === '/v1/auth/password-reset/request') return await json({ accepted: true }, 202);
    if (path === '/v1/auth/password-reset/complete') return await noContent();
    expect(req.headers()['authorization']).toBe('Bearer ' + token());
    switch (path) {
      case '/v1/users/me':
        return await json(profile());
      case '/v1/memberships':
        return await json(
          memberships
            .filter((entry) => entry.tenant.id === active)
            .map((entry) => ({
              ...entry,
              user: profile(),
              userId: id(4),
              tenantId: entry.tenant.id,
              createdAt: prior,
              updatedAt: prior,
            })),
        );
      case '/v1/tenants':
        add(first, 'First Workspace', 'OWNER');
        return await json({ tenant: { id: first }, accessToken: 'legacy-tenant-token' }, 201);
      case '/v1/auth/invitations/accept':
        add(second, 'Invited Workspace', 'MEMBER');
        return await json({ tenantId: second }, 201);
      case '/v1/auth/email-verification/request':
      case '/v1/auth/invitations':
        return await noContent();
      case '/v1/auth/email-verification/complete':
        verified = true;
        return await noContent();
      case '/v1/auth/switch-tenant': {
        const body = req.postDataJSON() as { tenantId: string };
        const entry = memberships.find((m) => m.tenant.id === body.tenantId);
        expect(entry).toBeDefined();
        active = body.tenantId;
        return await json({ accessToken: token(), activeTenant: entry?.tenant });
      }
      case '/v1/dashboards/tenant': {
        const suffix = active === first ? 'First' : 'Invited';
        const health = { severity: 'HIGH', score: 73, analyzedAt: prior } as const;
        return await json({
          generatedAt: prior,
          projects: {
            items: [
              {
                id: id(11),
                name: suffix + ' project',
                slug: 'project',
                status: 'ACTIVE',
                updatedAt: prior,
                version: 1,
                health,
                tasks: { done: 4, total: 9, cancelled: 0, blocked: 1, overdue: 2 },
              },
            ],
            nextCursor: null,
          },
          taskCounts: { done: 4, total: 9, cancelled: 0, blocked: 1, overdue: 2 },
          highRisk: [{ id: id(11), name: suffix + ' project', health }],
          overdue: [],
          meetings: [
            {
              id: id(6),
              title: suffix + ' kickoff',
              projectId: id(11),
              status: 'SCHEDULED',
              scheduledAt: future,
              durationSeconds: null,
            },
          ],
          activity: [
            {
              id: id(9),
              entityId: id(11),
              entityType: 'PROJECT',
              actorType: 'USER',
              actorId: id(4),
              action: 'project.updated',
              createdAt: prior,
            },
          ],
          pendingApprovalCount: active === first ? 3 : null,
        } satisfies Operations['DashboardController_tenant']['output']);
      }
      case '/v1/dashboards/work':
        return await json({
          generatedAt: prior,
          tasks: { items: [], nextCursor: null },
          meetings: [],
          notifications: [],
          mentions: [
            {
              id: id(7),
              title: 'You were mentioned',
              body: 'Review',
              entityType: 'PROJECT',
              entityId: id(11),
              createdAt: prior,
              projectId: id(11),
              type: 'MENTION',
            },
          ],
          deadlines: [
            {
              id: id(8),
              projectId: id(11),
              title: 'Review deadline',
              status: 'TODO',
              priority: 'LOW',
              version: 1,
              dueAt: prior,
              assigneeId: id(4),
              parentTaskId: null,
              isMilestone: false,
            },
          ],
        } satisfies Operations['DashboardController_work']['output']);
      default:
        return await json({ items: [], nextCursor: null });
    }
  });
  return {
    calls,
    expire: () => {
      expired = true;
    },
  };
}
async function credentials(page: Page) {
  await page.getByLabel('Email address').fill('member@example.test');
  await page.getByLabel('Password', { exact: true }).fill('example-password-123');
}

test('registration, verification, workspace creation, invitation and scoped dashboard refresh', async ({
  page,
}) => {
  const flow = await setup(page);
  await page.goto(live + '/register');
  await page.getByLabel('Full name').fill('Ada Builder');
  await credentials(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(live + '/onboarding');
  await page.getByRole('link', { name: 'Verify email' }).click();
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  await page.getByLabel('One-time code').fill('test-verify-code');
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByText('Your email is verified.')).toBeVisible();
  await page.getByRole('link', { name: 'Continue' }).click();
  await page.getByLabel('Workspace name').fill('First Workspace');
  await page.getByRole('button', { name: 'Create and open workspace' }).click();
  await expect(page.getByText('First project', { exact: true })).toBeVisible();
  await expect(page.getByText('First kickoff')).toBeVisible();
  await expect(page.getByText('project.updated')).toBeVisible();
  await expect(page.getByText('Of 9 accessible tasks')).toBeVisible();
  await expect(page.getByText('73', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'My Tasks' }).click();
  await expect(page.getByText('Unread mentions')).toBeVisible();
  await expect(page.getByText('Review deadline')).toBeVisible();
  await expect(page.getByText('You were mentioned')).toBeVisible();
  await page.goto(live + '/settings/members');
  await page.locator('#invite-email').fill('invitee@example.test');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText('Invitation sent.')).toBeVisible();
  await page.goto(live + '/onboarding');
  await page.getByRole('button', { name: 'Use an invitation' }).click();
  await page.getByLabel('One-time code').fill('test-invite-code');
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page.getByText('Invited project', { exact: true })).toBeVisible();
  await expect(page.getByText('First project', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /Invited Workspace/ }).click();
  await page.getByRole('button', { name: /First Workspace/ }).click();
  await expect(page.getByText('First project', { exact: true })).toBeVisible();
  await expect(page.getByText('Invited project', { exact: true })).toHaveCount(0);
  flow.expire();
  await page.reload();
  await expect(page).toHaveURL(live + '/login');
  await expect(page.getByText('First project', { exact: true })).toHaveCount(0);
});

test('password recovery submits a code and returns to sign in', async ({ page }) => {
  const flow = await setup(page);
  await page.goto(live + '/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email address').fill('member@example.test');
  await page.getByRole('button', { name: 'Send recovery code' }).click();
  await expect(page.getByText('If an account exists')).toBeVisible();
  await page.getByRole('button', { name: 'Enter a recovery code' }).click();
  await page.getByLabel('One-time code').fill('test-reset-code');
  await page.getByLabel('New password').fill('a-new-password-123');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText('Password updated.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to sign in' }).click();
  await expect(page).toHaveURL(live + '/login');
  expect(flow.calls).toContain('/v1/auth/password-reset/complete');
});
