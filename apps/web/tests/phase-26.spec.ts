import { expect, test, type Page } from '@playwright/test';

const origin = 'http://127.0.0.1:5182';
const server = 'http://127.0.0.1:3000';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tenantId = uuid(21),
  userId = uuid(22),
  projectId = uuid(23),
  taskId = uuid(24);
const runId = uuid(25),
  approvalId = uuid(26),
  insightId = uuid(27);
const at = '2026-12-12T09:00:00.000Z';

async function open(page: Page, path: string) {
  let signedIn = false;
  let status = 'QUEUED';
  let approved = false;
  let reviewed = false;
  let expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  let turn = 0;
  let submitted = false;
  const calls: string[] = [];
  const sid = uuid(29);
  const accessToken = `test.${Buffer.from(JSON.stringify({ sid, exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url')}.signature`;
  const tenant = { id: tenantId, name: 'Delivery', slug: 'delivery', status: 'ACTIVE' };
  const user = {
    id: userId,
    email: 'phase26@example.test',
    name: 'Delivery owner',
    status: 'ACTIVE',
    memberships: [{ id: uuid(30), status: 'ACTIVE', role: 'OWNER', tenant }],
  };
  const session = {
    accessToken,
    tenantId,
    activeTenant: tenant,
    sessionId: sid,
    sessionExpiresAt: expiresAt,
  };
  const project = {
    id: projectId,
    name: 'Release delivery',
    status: 'ACTIVE',
    version: 1,
    slug: 'release',
  };
  const run = () => ({
    id: runId,
    prompt: 'Update the release task',
    status,
    title: 'Release run',
    projectId,
    createdAt: at,
    updatedAt: at,
    currentStep: 0,
    totalSteps: 1,
    totalTokens: 35,
    error: null,
    actions: [],
  });
  const approval = () => ({
    id: approvalId,
    agentRunId: runId,
    projectId,
    toolName: 'update_task',
    input: { taskId, priority: 'HIGH' },
    inputHash: 'stored-input-hash',
    riskLevel: 'HIGH',
    status: approved ? 'APPROVED' : 'PENDING',
    executionMode: 'DEFERRED',
    expiresAt,
    createdAt: at,
  });
  await page.route(server + '/v1/**', async (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const method = req.method();
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'authorization, x-tenant-id, content-type',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS, DELETE',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (json: unknown, status = 200) => route.fulfill({ headers, status, json });
    calls.push(`${method} ${pathname}`);
    if (pathname === '/v1/auth/refresh')
      return signedIn ? reply(session) : reply({ error: { code: 'INVALID_SESSION' } }, 401);
    if (pathname === '/v1/auth/login') {
      signedIn = true;
      return reply({ ...session, user });
    }
    if (pathname === '/v1/users/me') return reply(user);
    if (pathname === '/v1/ai/rag') {
      turn++;
      expect(req.postDataJSON()).toMatchObject({
        previousQuestions: turn === 1 ? [] : ['What is delayed?'],
      });
      return reply(
        {
          answer: turn === 1 ? 'The release task is blocked.' : 'The release task needs review.',
          citations: [
            {
              entityId: taskId,
              entityType: 'task',
              projectId,
              title: 'Release task',
              snippet: 'Waiting on dependency.',
            },
          ],
        },
        201,
      );
    }
    if (pathname === '/v1/agents/runs') {
      if (method === 'POST') {
        expect(req.postDataJSON()).toMatchObject({
          defer: true,
          prompt: 'Update the release task',
        });
        submitted = true;
        return reply(run(), 201);
      }
      return reply({ runs: submitted ? [run()] : [], nextCursor: null });
    }
    if (pathname === `/v1/agents/runs/${runId}`) return reply(run());
    if (pathname === '/v1/agents/approvals')
      return reply({
        approvals: searchParams.get('status') === approval().status ? [approval()] : [],
        nextCursor: null,
      });
    if (pathname === `/v1/agents/approvals/${approvalId}`) return reply(approval());
    if (pathname === `/v1/agents/approvals/${approvalId}/approve`) {
      approved = true;
      status = 'EXECUTING';
      return reply(approval(), 201);
    }
    if (pathname.endsWith('/cancel')) {
      status = 'CANCELLED';
      return reply(run(), 201);
    }
    if (pathname === '/v1/audit-logs' || pathname === `/v1/projects/${projectId}/members`)
      return reply([]);
    if (pathname === `/v1/projects/${projectId}`) return reply(project);
    if (pathname === `/v1/dashboards/projects/${projectId}`)
      return reply({
        project,
        healthHistory: [{ severity: 'HIGH', score: 78, analyzedAt: at }],
        graph: { nodes: { items: [] }, edges: { items: [] } },
      });
    if (pathname === `/v1/ai/risk-analysis/${projectId}`)
      return reply({ analyzedAt: at, risks: [] });
    if (pathname === `/v1/projects/${projectId}/intelligence`)
      return reply({
        projectId,
        revision: 2,
        stale: false,
        snapshot: {
          signals: [
            {
              kind: 'BLOCKER',
              classification: 'INFERRED',
              text: 'Waiting on authentication',
              taskId,
            },
          ],
        },
        insights: [
          {
            id: insightId,
            kind: 'DEPENDENCY_BOTTLENECK',
            status: reviewed ? 'ACKNOWLEDGED' : 'OPEN',
            recommendations: [
              { type: 'MITIGATION_PLAN', taskId, steps: ['Review downstream tasks'] },
            ],
            details: { taskId },
          },
        ],
      });
    if (pathname.endsWith(`/impact/${taskId}`))
      return reply({
        stale: false,
        impact: {
          affected: [uuid(31)],
          criticalPath: [uuid(31)],
          milestones: [],
          criticalHours: 8,
          delayHours: 2,
          confidence: 'MEDIUM',
          assumptions: [],
        },
      });
    if (pathname.endsWith(`/insights/${insightId}`) && method === 'PATCH') {
      expect(req.postDataJSON()).toMatchObject({ status: 'ACKNOWLEDGED' });
      reviewed = true;
      return reply({ status: 'ACKNOWLEDGED' });
    }
    return reply({ items: [], nextCursor: null });
  });
  await page.goto(origin + path);
  await page.getByLabel('Email address').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('local-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(origin + path);
  return {
    calls,
    expire: () => {
      expiresAt = at;
    },
  };
}

test('keeps Copilot context when the drawer closes and navigates to authorized evidence', async ({
  page,
}) => {
  await open(page, '/agents');
  const chat = () => page.getByRole('button', { name: 'AI Copilot', exact: true }).click();
  await chat();
  await page.getByLabel('Your message').fill('What is delayed?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('The release task is blocked.')).toBeVisible();
  await page.keyboard.press('Escape');
  await chat();
  await expect(page.getByText('The release task is blocked.')).toBeVisible();
  await page.getByLabel('Your message').fill('What should I do next?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('The release task needs review.')).toBeVisible();
  await page
    .getByRole('button', { name: /Release task/ })
    .last()
    .click();
  await expect(page).toHaveURL(`${origin}/projects/${projectId}/board?task=${taskId}`);
});

test('queues an agent and reviews exact approval parameters before authorizing', async ({
  page,
}) => {
  const { calls } = await open(page, '/agents');
  await page.getByLabel('Agent prompt').fill('Update the release task');
  await page.getByRole('button', { name: 'Run agent', exact: true }).click();
  await page.getByRole('button', { name: 'Step trace' }).click();
  await expect(page.getByRole('dialog').getByText('Queued', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Approval inbox' }).click();
  await page.getByRole('button', { name: 'Review request' }).click();
  const dialog = page.getByRole('dialog', { name: 'Review approval' });
  await expect(dialog.getByText(taskId, { exact: false })).toBeVisible();
  await expect(dialog.getByText(/Expires/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm approve' }).click();
  await expect(page.getByRole('dialog', { name: 'Review approval' })).toHaveCount(0);
  expect(calls).toContain(`POST /v1/agents/approvals/${approvalId}/approve`);
  expect(calls).not.toContain(`POST /v1/agents/approvals/${approvalId}/execute`);
});

test('reports downstream impact and persists insight acknowledgement', async ({ page }) => {
  await open(page, `/projects/${projectId}/risks`);
  await expect(page.getByText('Risk score 78')).toBeVisible();
  await page.getByRole('button', { name: 'View downstream impact' }).click();
  await expect(page.getByText(/Estimated delay 2 hours/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Review insight' }).click();
  await page.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(page.getByText('Acknowledged', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Draft mitigation with Copilot' }).click();
  await expect(page.getByLabel('Your message')).toHaveValue(/suggest mitigation options/);
});

test('blocks an approval that expires after opening the review', async ({ page }) => {
  const { calls, expire } = await open(page, `/agents?view=approvals&approval=${approvalId}`);
  const dialog = page.getByRole('dialog', { name: 'Review approval' });
  const approve = dialog.getByRole('button', { name: 'Confirm approve' });
  await expect(approve).toBeVisible();
  expire();
  await approve.click();
  await expect(
    dialog.getByText('This approval changed or expired. Review the latest request.'),
  ).toBeVisible();
  expect(calls).not.toContain(`POST /v1/agents/approvals/${approvalId}/approve`);
});
